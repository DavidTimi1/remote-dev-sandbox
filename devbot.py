"""
RemoteAI IDE — Telegram Bot & Shared Execution Engine.
Uses shared SQLite WAL state (backend.store), hardened security (backend.security),
pluggable agent harnesses (harnesses), and situational zero-noise presentation (backend.presenter).
"""
import os
import sys
import re
import time
import asyncio
import urllib.parse
from typing import Optional

from telegram import (
    Update,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    WebAppInfo,
)
from telegram.ext import (
    ApplicationBuilder,
    CommandHandler,
    MessageHandler,
    CallbackQueryHandler,
    filters,
    ContextTypes,
)

from backend.security import (
    DEVBOT_AUTH_TOKEN,
    get_secret_env,
    mask_secrets,
    check_shell_safety,
    verify_telegram_init_data,
    verify_auth_token,
    resolve_safe_path,
)
from backend.store import (
    store,
    repo_lock,
    logger,
    LOG_FILE,
    DEFAULT_REPO,
    DEFAULT_MODEL,
)
from backend.presenter import (
    build_presentation_plan,
    format_telegram_response,
    format_usage_report,
    PresentationPlan,
)
from backend.preview import capture_preview_screenshot
from harnesses import get_harness, list_harnesses

# ----------------- Configuration -----------------
TELEGRAM_BOT_TOKEN = get_secret_env("TELEGRAM_BOT_TOKEN")
ALLOWED_USER_ID = int(os.environ.get("ALLOWED_USER_ID", "0") or "0")
WEB_APP_URL = os.environ.get("WEB_APP_URL", "").strip()
LOCAL_PREVIEW_BASE = os.environ.get("LOCAL_PREVIEW_BASE", "http://127.0.0.1:8080")

# Track last suggested verify cmd per session for one-tap `/verify`
_last_verify_cmds: dict[str, str] = {}


def is_authorized(update: Update) -> bool:
    if ALLOWED_USER_ID == 0:
        return True
    user = update.effective_user
    auth = user is not None and user.id == ALLOWED_USER_ID
    if not auth and user:
        logger.warning(f"Unauthorized Telegram access attempt by user ID: {user.id}")
    return auth


def strip_ansi(text: str) -> str:
    """Remove ANSI terminal control characters."""
    return re.sub(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])", "", text)


# ----------------- Compatibility Helpers (backed by shared SQLite store) -----------------
def get_active_session_name() -> str:
    return store.get_active_session_name()


def set_active_session_name(name: str) -> str:
    return store.set_active_session(name)


def get_session(name: Optional[str] = None) -> dict:
    return store.get_session(name)


def get_all_sessions() -> dict:
    return store.get_all_sessions()


def create_session(name: str, repo: str, model: str = DEFAULT_MODEL) -> dict:
    return store.create_session(name, repo, model)


def update_session_model(name: Optional[str], model: str) -> dict:
    return store.update_session_model(name, model)


# ----------------- Git Engine & Rollback Engine -----------------
async def run_git_cmd(args: list[str], cwd: str) -> tuple[int, str]:
    try:
        proc = await asyncio.create_subprocess_exec(
            "git",
            *args,
            cwd=cwd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
        out = (stdout + stderr).decode("utf-8", errors="replace").strip()
        return proc.returncode or 0, out
    except Exception as e:
        return -1, str(e)


async def get_git_info(repo_path: str) -> dict:
    code, branch = await run_git_cmd(["rev-parse", "--abbrev-ref", "HEAD"], repo_path)
    code_sha, sha = await run_git_cmd(["rev-parse", "--short", "HEAD"], repo_path)
    code_msg, msg = await run_git_cmd(["log", "-1", "--pretty=%s"], repo_path)
    return {
        "branch": branch if code == 0 else "unknown",
        "sha": sha if code_sha == 0 else "",
        "message": msg if code_msg == 0 else "",
    }


# Default to working-tree diff (+untracked); only diff base_sha..HEAD after Aider auto-commits
async def get_git_diff_numstat(
    repo_path: str,
    base_sha: Optional[str] = None,
    scope: str = "working",
) -> dict:
    """
    Return structured changed files (+added/-deleted) and unified diff patch.
    - scope="working" (default for IDE Source Control / Git Diff): live uncommitted
      changes against HEAD + untracked files.
    - scope="commit" (or explicit base_sha): diff between base_sha and HEAD
      (used after Aider auto-commits).
    """
    use_commit_diff = scope == "commit" or bool(base_sha)
    if use_commit_diff:
        ref = base_sha or "HEAD~1"
        code, out = await run_git_cmd(["diff", "--numstat", ref, "HEAD"], repo_path)
        code_patch, patch = await run_git_cmd(["diff", "-U3", ref, "HEAD"], repo_path)
        if code != 0 or not out:
            code, out = await run_git_cmd(["diff", "--numstat", "HEAD"], repo_path)
        if code_patch != 0 or not patch:
            _, patch = await run_git_cmd(["diff", "-U3", "HEAD"], repo_path)
    else:
        code, out = await run_git_cmd(["diff", "--numstat", "HEAD"], repo_path)
        _, patch = await run_git_cmd(["diff", "-U3", "HEAD"], repo_path)
        if code != 0:
            # Repo may have no commits yet
            _, out = await run_git_cmd(["diff", "--numstat"], repo_path)
            _, patch = await run_git_cmd(["diff", "-U3"], repo_path)

    files = []
    seen_paths: set[str] = set()
    total_added = 0
    total_deleted = 0

    if out:
        for line in out.splitlines():
            parts = line.strip().split("\t")
            if len(parts) >= 3:
                added_str, deleted_str, path = parts[0], parts[1], parts[2]
                if "__pycache__" in path or path.endswith(".pyc") or path.startswith(".git"):
                    continue
                added = int(added_str) if added_str.isdigit() else 0
                deleted = int(deleted_str) if deleted_str.isdigit() else 0
                total_added += added
                total_deleted += deleted
                seen_paths.add(path)
                files.append({"file": path, "added": added, "deleted": deleted, "status": "M"})

    # Include untracked new files in working-tree scope
    if not use_commit_diff:
        u_code, u_out = await run_git_cmd(
            ["ls-files", "--others", "--exclude-standard"], repo_path
        )
        if u_code == 0 and u_out:
            untracked_patches = []
            for rel_path in u_out.splitlines():
                rel_path = rel_path.strip()
                if not rel_path or rel_path in seen_paths:
                    continue
                if "__pycache__" in rel_path or rel_path.endswith(".pyc"):
                    continue
                abs_p = os.path.join(repo_path, rel_path)
                line_count = 0
                preview_lines = []
                try:
                    with open(abs_p, "r", encoding="utf-8", errors="replace") as f:
                        file_lines = f.readlines()
                    line_count = len(file_lines)
                    preview_lines = file_lines[:40]
                except OSError:
                    pass
                total_added += line_count
                files.append(
                    {"file": rel_path, "added": line_count, "deleted": 0, "status": "U"}
                )
                if preview_lines:
                    body = "".join(f"+{ln}" for ln in preview_lines)
                    untracked_patches.append(
                        f"diff --git a/{rel_path} b/{rel_path}\nnew file\n--- /dev/null\n+++ b/{rel_path}\n@@ -0,0 +1,{line_count} @@\n{body}"
                    )
            if untracked_patches:
                patch = (patch + "\n" if patch else "") + "\n".join(untracked_patches)

    return {
        "scope": "commit" if use_commit_diff else "working",
        "files": files,
        "total_added": total_added,
        "total_deleted": total_deleted,
        "patch": patch[:12000] if patch else "",
    }


async def rollback_last_change(session_name: Optional[str] = None) -> dict:
    session = store.get_session(session_name)
    repo = session["repo"]
    info = await get_git_info(repo)

    async with repo_lock(repo):
        code, out = await run_git_cmd(["reset", "--hard", "HEAD~1"], repo)
        if code != 0:
            code, out = await run_git_cmd(["checkout", "--", "."], repo)

    new_info = await get_git_info(repo)
    success = code == 0

    store.log_audit(
        "rollback",
        session["name"],
        {
            "reverted_sha": info.get("sha"),
            "reverted_msg": info.get("message"),
            "now_at_sha": new_info.get("sha"),
            "success": success,
        },
        level="INFO" if success else "ERROR",
        error=None if success else out,
    )

    return {
        "status": "success" if success else "error",
        "output": out,
        "reverted_sha": info.get("sha"),
        "reverted_msg": info.get("message"),
        "current_sha": new_info.get("sha"),
        "branch": new_info.get("branch"),
    }


# ----------------- Shell & Pluggable Harness Execution -----------------
# Keep ANSI codes for web terminal; strip only when formatting for Telegram Markdown
async def execute_shell_cmd(
    cmd: str,
    session_name: Optional[str] = None,
    timeout: float = 120.0,
    preserve_ansi: bool = False,
    surface: str = "telegram",
) -> dict:
    session = store.get_session(session_name)
    cur_repo = session["repo"]

    blocked_reason = check_shell_safety(cmd)
    if blocked_reason:
        store.log_audit("shell_blocked", session["name"], {"cmd": cmd[:120]}, level="WARNING", surface=surface)
        return {
            "status": "blocked",
            "code": -1,
            "output": f"🛡️ {blocked_reason}",
            "session": session["name"],
            "repo": cur_repo,
        }

    try:
        proc = await asyncio.create_subprocess_shell(
            cmd,
            cwd=cur_repo,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        decoded = (stdout + stderr).decode("utf-8", errors="replace")
        if not preserve_ansi:
            decoded = strip_ansi(decoded)
        output = mask_secrets(decoded).strip()

        store.log_audit(
            "shell_cmd",
            session["name"],
            {"cmd": cmd[:120], "code": proc.returncode},
            level="INFO" if proc.returncode == 0 else "WARNING",
            surface=surface,
        )
        return {
            "status": "success" if proc.returncode == 0 else "error",
            "code": proc.returncode,
            "output": output or "Done (no output).",
            "session": session["name"],
            "repo": cur_repo,
        }
    except asyncio.TimeoutError:
        store.log_audit("shell_cmd", session["name"], {"cmd": cmd[:120]}, level="ERROR", error="Timeout", surface=surface)
        return {
            "status": "timeout",
            "code": -1,
            "output": f"⏱️ Shell command timed out after {int(timeout)}s.",
            "session": session["name"],
            "repo": cur_repo,
        }
    except Exception as e:
        store.log_audit("shell_cmd", session["name"], {"cmd": cmd[:120]}, level="ERROR", error=str(e), surface=surface)
        return {
            "status": "exception",
            "code": -1,
            "output": f"❌ Shell execution error: {mask_secrets(str(e))}",
            "session": session["name"],
            "repo": cur_repo,
        }


async def execute_harnessed_aider(
    session_name: str,
    prompt: str,
    surface: str = "telegram",
    on_chunk=None,
) -> dict:
    """
    Run the configured AI harness under a cross-process repo lock, capture git diffs,
    build a situational PresentationPlan, and record real usage into SQLite.
    """
    session = store.get_session(session_name)
    repo = session["repo"]
    model = session["model"]
    harness_name = session.get("harness", "aider")
    harness = get_harness(harness_name)

    start_time = time.monotonic()

    async with repo_lock(repo):
        pre_code, pre_sha = await run_git_cmd(["rev-parse", "HEAD"], repo)
        pre_sha = pre_sha if pre_code == 0 else ""

        result = await harness.run(
            prompt=prompt,
            repo_path=repo,
            model=model,
            timeout=300.0,
            on_chunk=on_chunk,
        )

        duration = time.monotonic() - start_time

        if result.status != "success":
            err_output = result.stderr.strip() or result.raw_output.strip() or f"Exit code {result.exit_code}"
            store.record_prompt_run(
                session_name=session["name"],
                surface=surface,
                harness=harness.name,
                model=model,
                prompt=prompt,
                status=result.status,
                duration_ms=int(duration * 1000),
                input_tokens=result.input_tokens,
                output_tokens=result.output_tokens,
                cost_usd=result.cost_usd,
                raw_output=err_output,
            )
            store.log_audit(
                "agent_prompt",
                session["name"],
                {"prompt": prompt[:100], "harness": harness.name, "code": result.exit_code},
                level="ERROR",
                error=err_output[:500],
                surface=surface,
            )
            return {
                "status": "error",
                "output": f"⚠️ Execution Error ({harness.name}):\n{err_output}",
                "duration": duration,
                "session": session["name"],
            }

        git_info = await get_git_info(repo)
        diff_info = await get_git_diff_numstat(repo, base_sha=pre_sha or "HEAD~1")

    plan = await build_presentation_plan(prompt, result.raw_output, diff_info, repo)
    formatted_msg = format_telegram_response(plan, diff_info, git_info)

    if plan.suggested_verify_cmd:
        _last_verify_cmds[session["name"]] = plan.suggested_verify_cmd

    store.record_prompt_run(
        session_name=session["name"],
        surface=surface,
        harness=harness.name,
        model=model,
        prompt=prompt,
        status="success",
        intent_type=plan.mode,
        duration_ms=int(duration * 1000),
        input_tokens=result.input_tokens,
        output_tokens=result.output_tokens,
        cost_usd=result.cost_usd,
        files_changed=diff_info.get("files", []),
        total_added=diff_info.get("total_added", 0),
        total_deleted=diff_info.get("total_deleted", 0),
        commit_sha=git_info.get("sha", ""),
        summary_text="\n".join(plan.summary_lines),
        raw_output=result.raw_output,
    )

    store.log_audit(
        "agent_prompt",
        session["name"],
        {
            "prompt": prompt[:100],
            "harness": harness.name,
            "mode": plan.mode,
            "duration": round(duration, 2),
            "files_changed": len(diff_info.get("files", [])),
            "commit": git_info.get("sha"),
        },
        surface=surface,
    )

    return {
        "status": "success",
        "antigravity_msg": formatted_msg,
        "raw_output": result.raw_output,
        "duration": duration,
        "git_info": git_info,
        "diff_info": diff_info,
        "session": session["name"],
        "presentation": {
            "mode": plan.mode,
            "primary_file": plan.primary_file,
            "suggested_verify_cmd": plan.suggested_verify_cmd,
            "suggest_visual_preview": plan.suggest_visual_preview,
            "show_git_actions": plan.show_git_actions,
        },
        "bullets": plan.summary_lines,
    }


def read_log_file(subcmd: str = "tail") -> str:
    if not os.path.exists(LOG_FILE):
        return "No errors recorded. Log file is clean."
    if subcmd == "clear":
        with open(LOG_FILE, "w", encoding="utf-8") as f:
            f.write("")
        return "Error logs cleared."
    with open(LOG_FILE, "r", encoding="utf-8", errors="replace") as f:
        lines = f.readlines()
    if not lines:
        return "Log file is empty."
    if subcmd == "all":
        return "".join(lines)
    return "".join(lines[-30:])


# ----------------- Situational Telegram Keyboards -----------------
def make_situational_keyboard(
    session_name: str,
    presentation: Optional[dict] = None,
) -> Optional[InlineKeyboardMarkup]:
    """Build context-aware inline keyboard tailored to the exact presentation mode."""
    pres = presentation or {}
    show_git = pres.get("show_git_actions", True)
    primary_file = pres.get("primary_file", "")
    suggest_preview = pres.get("suggest_visual_preview", False)
    verify_cmd = pres.get("suggested_verify_cmd")

    buttons = []
    row1 = []

    if WEB_APP_URL:
        params = {"session": session_name}
        if primary_file:
            params["file"] = primary_file
        target_url = f"{WEB_APP_URL}?{urllib.parse.urlencode(params)}"
        label = f"📂 Open {os.path.basename(primary_file)}" if primary_file else "📂 Open IDE"
        row1.append(InlineKeyboardButton(label, web_app=WebAppInfo(url=target_url)))

    if show_git:
        row1.append(InlineKeyboardButton("🌿 Diff", callback_data=f"diff:{session_name}"))

    if row1:
        buttons.append(row1)

    row2 = []
    if verify_cmd:
        row2.append(InlineKeyboardButton("🧪 Verify", callback_data=f"verify:{session_name}"))
    if suggest_preview:
        row2.append(InlineKeyboardButton("📸 Preview", callback_data=f"preview:{session_name}"))
    if show_git:
        row2.append(InlineKeyboardButton("↩️ Revert", callback_data=f"revert:{session_name}"))
    if row2:
        buttons.append(row2)

    return InlineKeyboardMarkup(buttons) if buttons else None


# ----------------- Telegram Command Handlers -----------------
async def start_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    cur = store.get_session()
    msg = (
        "⚡ **RemoteAI IDE Active**\n\n"
        f"🎯 Session: `{cur['name']}`\n"
        f"📁 Repo: `{cur['repo']}`\n"
        f"🧠 Model: `{cur['model']}` | Harness: `{cur.get('harness', 'aider')}`\n\n"
        "**Commands:**\n"
        "• `/sh <cmd>` — Run shell command\n"
        "• `/diff [file]` — Inspect recent git diff\n"
        "• `/verify [cmd]` — Run verification tests/build\n"
        "• `/preview [route]` — Snap UI visual preview screenshot\n"
        "• `/usage [full|N]` — On-demand usage & prompt breakdown\n"
        "• `/revert` — Rollback last commit\n"
        "• `/sessions`, `/switch <name>`, `/new <name> [path]`\n"
        "• `/harness [name]` — View or switch AI harness\n"
        "• `/raw` — Raw output of last run | `/logs`\n\n"
        "Send any message directly to code or ask questions."
    )
    keyboard = make_situational_keyboard(cur["name"], {"show_git_actions": False}) if WEB_APP_URL else None
    await update.message.reply_text(msg, parse_mode="Markdown", reply_markup=keyboard)


async def run_shell(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    cmd = " ".join(context.args)
    if not cmd:
        await update.message.reply_text("Usage: `/sh <command>`", parse_mode="Markdown")
        return
    active = store.get_active_session_name()
    status_msg = await update.message.reply_text(f"⚙️ `{cmd}`", parse_mode="Markdown")
    res = await execute_shell_cmd(cmd, session_name=active, preserve_ansi=False, surface="telegram")
    output = res["output"]
    trimmed = output[-3800:] if len(output) > 3800 else output
    await status_msg.edit_text(f"```\n{trimmed or 'Done (no output).'}\n```", parse_mode="Markdown")


async def diff_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    cur = store.get_session()
    target_file = context.args[0] if context.args else None
    if target_file:
        _, patch = await run_git_cmd(["diff", "-U3", "HEAD~1", "HEAD", "--", target_file], cur["repo"])
        if not patch:
            _, patch = await run_git_cmd(["diff", "-U3", "--", target_file], cur["repo"])
    else:
        diff_data = await get_git_diff_numstat(cur["repo"])
        patch = diff_data.get("patch", "")

    if not patch:
        await update.message.reply_text("🌿 Working directory is clean. No diff recorded.")
        return
    await update.message.reply_text(f"```diff\n{patch[:3800]}\n```", parse_mode="Markdown")


async def usage_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    mode = "brief"
    limit = 10
    if context.args:
        arg = context.args[0].lower()
        if arg == "full":
            mode = "full"
            if len(context.args) > 1 and context.args[1].isdigit():
                limit = min(int(context.args[1]), 25)
        elif arg.isdigit():
            mode = "full"
            limit = min(int(arg), 25)
    data = store.get_usage_summary(limit=limit)
    await update.message.reply_text(format_usage_report(data, mode=mode), parse_mode="Markdown")


async def verify_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    active = store.get_active_session_name()
    cmd = " ".join(context.args).strip() or _last_verify_cmds.get(active)
    if not cmd:
        await update.message.reply_text(
            "No recent verify command inferred. Run `/verify <cmd>` (e.g. `/verify pytest`).",
            parse_mode="Markdown",
        )
        return
    status_msg = await update.message.reply_text(f"🧪 Verifying: `{cmd}`...", parse_mode="Markdown")
    res = await execute_shell_cmd(cmd, session_name=active, preserve_ansi=False, surface="telegram")
    if res["status"] == "success":
        await status_msg.edit_text(f"✅ **Verification Passed**\n`{cmd}`", parse_mode="Markdown")
    else:
        out = res["output"][-2800:]
        await status_msg.edit_text(
            f"❌ **Verification Failed** (`{cmd}`)\n```\n{out}\n```",
            parse_mode="Markdown",
        )


async def preview_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    target = context.args[0] if context.args else "/desktop"
    url = target if target.startswith("http") else f"{LOCAL_PREVIEW_BASE.rstrip('/')}/{target.lstrip('/')}"
    status_msg = await update.message.reply_text(f"📸 Capturing preview of `{url}`...", parse_mode="Markdown")
    res = await capture_preview_screenshot(url)
    if not res.get("ok"):
        await status_msg.edit_text(f"⚠️ {res.get('error')}")
        return
    try:
        with open(res["path"], "rb") as photo:
            await update.message.reply_photo(photo=photo, caption=f"📸 Preview: `{url}`", parse_mode="Markdown")
        await status_msg.delete()
    except Exception as e:
        await status_msg.edit_text(f"⚠️ Failed sending preview: {e}")


async def raw_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    last = store.get_last_run(store.get_active_session_name())
    if not last or not last.get("raw_output"):
        await update.message.reply_text("No raw output recorded yet.")
        return
    await update.message.reply_text(f"```\n{last['raw_output'][-3800:]}\n```", parse_mode="Markdown")


async def harness_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    active = store.get_active_session_name()
    if not context.args:
        cur = store.get_session(active)
        items = "\n".join(
            f"{'👉 ' if h['name'] == cur.get('harness') else '• '}`{h['name']}` — {h['description']}"
            for h in list_harnesses()
        )
        await update.message.reply_text(f"🔧 **Available Harnesses:**\n{items}", parse_mode="Markdown")
        return
    chosen = context.args[0].lower()
    store.update_session_harness(active, chosen)
    await update.message.reply_text(f"🔧 Session `{active}` harness set to `{chosen}`.", parse_mode="Markdown")


async def revert_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    active = store.get_active_session_name()
    status_msg = await update.message.reply_text(f"⏳ Reverting last change in `{active}`...", parse_mode="Markdown")
    res = await rollback_last_change(active)
    if res["status"] == "success":
        await status_msg.edit_text(
            f"↩️ **Rollback Complete**\n"
            f"Reverted: `{res.get('reverted_sha')}` — _{res.get('reverted_msg')}_\n"
            f"HEAD: `{res.get('current_sha')}` (`{res.get('branch')}`)",
            parse_mode="Markdown",
        )
    else:
        await status_msg.edit_text(f"❌ Revert failed: `{res.get('output')}`", parse_mode="Markdown")


async def list_sessions(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    all_s = store.get_all_sessions()
    text = "📋 **Configured Sessions:**\n"
    for name, data in all_s["sessions"].items():
        marker = "👉 " if name == all_s["active"] else "• "
        text += f"{marker}`{name}` | `{data['repo']}` (`{data['model'].split('/')[-1]}`, `{data['harness']}`)\n"
    await update.message.reply_text(text, parse_mode="Markdown")


async def switch_session(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    if not context.args:
        await update.message.reply_text("Usage: `/switch <session_name>`", parse_mode="Markdown")
        return
    target = store.set_active_session(context.args[0])
    await update.message.reply_text(f"🎯 Switched to session `{target}`.", parse_mode="Markdown")


async def new_session(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    if not context.args:
        await update.message.reply_text("Usage: `/new <name> [path]`", parse_mode="Markdown")
        return
    name = context.args[0]
    repo = context.args[1] if len(context.args) > 1 else DEFAULT_REPO
    try:
        created = store.create_session(name, repo)
        await update.message.reply_text(
            f"✅ Session `{created['name']}` initialized at `{created['repo']}`.",
            parse_mode="Markdown",
        )
    except ValueError as ve:
        await update.message.reply_text(f"❌ {str(ve)}")


async def logs_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    subcmd = context.args[0].lower() if context.args else "tail"
    if subcmd == "all" and os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 0:
        with open(LOG_FILE, "rb") as f:
            await update.message.reply_document(document=f, filename="bot.log", caption="📄 Full Error/Audit Log")
        return
    log_output = read_log_file(subcmd)
    trimmed = log_output[-3800:] if len(log_output) > 3800 else log_output
    await update.message.reply_text(f"📋 **Logs ({subcmd}):**\n```\n{trimmed}\n```", parse_mode="Markdown")


async def handle_prompt(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    prompt = update.message.text
    active = store.get_active_session_name()
    status_msg = await update.message.reply_text(f"⏳ Working in `{active}`...", parse_mode="Markdown")

    harnessed = await execute_harnessed_aider(active, prompt, surface="telegram")

    if harnessed.get("status") == "success":
        reply_text = harnessed["antigravity_msg"]
        keyboard = make_situational_keyboard(active, harnessed.get("presentation"))
        await status_msg.edit_text(reply_text, parse_mode="Markdown", reply_markup=keyboard)
    else:
        err = harnessed.get("output", "Execution failed.")
        await status_msg.edit_text(f"```\n{err[:3800]}\n```", parse_mode="Markdown")


async def callback_handler(update: Update, context: ContextTypes.DEFAULT_TYPE):
    query = update.callback_query
    if not is_authorized(update):
        await query.answer("Unauthorized", show_alert=True)
        return
    await query.answer()
    data = query.data or ""
    action, _, session_name = data.partition(":")
    session_name = session_name or store.get_active_session_name()
    session = store.get_session(session_name)

    if action == "diff":
        diff_info = await get_git_diff_numstat(session["repo"])
        patch = diff_info.get("patch", "")
        if not patch:
            await query.message.reply_text("🌿 No diff recorded for this session.")
        else:
            await query.message.reply_text(f"```diff\n{patch[:3800]}\n```", parse_mode="Markdown")

    elif action == "verify":
        cmd = _last_verify_cmds.get(session_name)
        if not cmd:
            await query.message.reply_text("No verify command available. Use `/verify <cmd>`.", parse_mode="Markdown")
            return
        res = await execute_shell_cmd(cmd, session_name=session_name, preserve_ansi=False, surface="telegram")
        if res["status"] == "success":
            await query.message.reply_text(f"✅ Verification passed (`{cmd}`)", parse_mode="Markdown")
        else:
            await query.message.reply_text(
                f"❌ Verification failed (`{cmd}`)\n```\n{res['output'][-2500:]}\n```",
                parse_mode="Markdown",
            )

    elif action == "preview":
        url = f"{LOCAL_PREVIEW_BASE.rstrip('/')}/desktop"
        res = await capture_preview_screenshot(url)
        if not res.get("ok"):
            await query.message.reply_text(f"⚠️ {res.get('error')}")
            return
        with open(res["path"], "rb") as photo:
            await query.message.reply_photo(photo=photo, caption=f"📸 Visual Preview (`{url}`)", parse_mode="Markdown")

    elif action == "revert":
        res = await rollback_last_change(session_name)
        if res["status"] == "success":
            await query.edit_message_reply_markup(reply_markup=None)
            await query.message.reply_text(
                f"↩️ **Changes Reverted**\n"
                f"Reverted: `{res.get('reverted_sha')}` | HEAD: `{res.get('current_sha')}`",
                parse_mode="Markdown",
            )
        else:
            await query.message.reply_text(f"❌ Revert error: {res.get('output')}")


# ----------------- Main Entrypoint -----------------
if __name__ == "__main__":
    if not TELEGRAM_BOT_TOKEN:
        sys.exit("Error: TELEGRAM_BOT_TOKEN is not set.")

    application = ApplicationBuilder().token(TELEGRAM_BOT_TOKEN).build()
    application.add_handler(CommandHandler("start", start_command))
    application.add_handler(CommandHandler("sh", run_shell))
    application.add_handler(CommandHandler("diff", diff_command))
    application.add_handler(CommandHandler("usage", usage_command))
    application.add_handler(CommandHandler("tokens", usage_command))
    application.add_handler(CommandHandler("verify", verify_command))
    application.add_handler(CommandHandler("preview", preview_command))
    application.add_handler(CommandHandler("raw", raw_command))
    application.add_handler(CommandHandler("harness", harness_command))
    application.add_handler(CommandHandler("revert", revert_command))
    application.add_handler(CommandHandler("sessions", list_sessions))
    application.add_handler(CommandHandler("switch", switch_session))
    application.add_handler(CommandHandler("new", new_session))
    application.add_handler(CommandHandler("logs", logs_command))
    application.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_prompt))
    application.add_handler(CallbackQueryHandler(callback_handler))

    print(f"RemoteAI DevBot Initialized (Auth Token: {DEVBOT_AUTH_TOKEN[:6]}...)")
    application.run_polling()
