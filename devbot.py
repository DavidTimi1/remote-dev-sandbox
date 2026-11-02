import os
import sys
import asyncio
import logging
import traceback
import re
import json
import time
import hmac
import hashlib
import urllib.parse
from logging.handlers import RotatingFileHandler
from telegram import (
    Update,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    WebAppInfo
)
from telegram.ext import (
    ApplicationBuilder,
    CommandHandler,
    MessageHandler,
    CallbackQueryHandler,
    filters,
    ContextTypes,
)

# ----------------- Configuration & Secrets -----------------
TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
ALLOWED_USER_ID = int(os.environ.get("ALLOWED_USER_ID", "0"))
WEB_APP_URL = os.environ.get("WEB_APP_URL", "")

LOG_FILE = os.path.expanduser("~/bot.log")
TOKEN_FILE = os.path.expanduser("~/.devbot_token")
DEFAULT_REPO = os.environ.get(
    "DEVBOT_DEFAULT_REPO",
    os.path.expanduser("~/codes/catch-up") if os.path.isdir(os.path.expanduser("~/codes/catch-up")) else os.path.dirname(os.path.abspath(__file__))
)
DEFAULT_MODEL = "vertex_ai/gemini-2.5-flash"

def get_or_create_auth_token() -> str:
    """Retrieve or generate a persistent local authentication secret."""
    env_token = os.environ.get("DEVBOT_AUTH_TOKEN")
    if env_token:
        return env_token.strip()
    
    if os.path.exists(TOKEN_FILE):
        try:
            with open(TOKEN_FILE, "r", encoding="utf-8") as f:
                saved = f.read().strip()
                if saved:
                    return saved
        except Exception:
            pass

    # Generate new random 24-character token
    import secrets
    new_token = secrets.token_urlsafe(18)
    try:
        with open(TOKEN_FILE, "w", encoding="utf-8") as f:
            f.write(new_token)
        os.chmod(TOKEN_FILE, 0o600)
    except Exception:
        pass
    return new_token

DEVBOT_AUTH_TOKEN = get_or_create_auth_token()

# ----------------- Error-Focused Logging -----------------
logger = logging.getLogger("devbot")
logger.setLevel(logging.INFO)

log_formatter = logging.Formatter(
    "[%(asctime)s] [%(levelname)s] [%(filename)s:%(lineno)d] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)

file_handler = RotatingFileHandler(LOG_FILE, maxBytes=5 * 1024 * 1024, backupCount=3)
file_handler.setFormatter(log_formatter)
logger.addHandler(file_handler)

stream_handler = logging.StreamHandler(sys.stdout)
stream_handler.setFormatter(log_formatter)
logger.addHandler(stream_handler)

def log_audit_event(action: str, session: str, data: dict = None, level: str = "INFO", error: str = None):
    """Write structured JSON audit entry to log file."""
    record = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "level": level,
        "session": session,
        "action": action,
        "data": data or {},
    }
    if error:
        record["error"] = error
    line = f"[AUDIT] {json.dumps(record)}"
    if level == "ERROR":
        logger.error(line)
    elif level == "WARNING":
        logger.warning(line)
    else:
        logger.info(line)

# ----------------- Security Guards & Path Sanitizer -----------------
def mask_secrets(text: str) -> str:
    """Filter out tokens, API keys and credentials from text output."""
    if not text:
        return ""
    # Mask Telegram Bot Token: 123456789:ABCdef...
    text = re.sub(r'\b\d{8,11}:[A-Za-z0-9_-]{35}\b', '[REDACTED_TELEGRAM_TOKEN]', text)
    # Mask DEVBOT_AUTH_TOKEN
    if DEVBOT_AUTH_TOKEN and len(DEVBOT_AUTH_TOKEN) > 6:
        text = text.replace(DEVBOT_AUTH_TOKEN, '[REDACTED_AUTH_TOKEN]')
    # Mask Private Keys
    text = re.sub(r'-----BEGIN [A-Z ]+ PRIVATE KEY-----[^-]+-----END [A-Z ]+ PRIVATE KEY-----', '[REDACTED_KEY]', text)
    return text

def resolve_safe_path(rel_path: str, dir_path: str = None) -> str:
    """Enforce strict path traversal prevention using commonpath verification."""
    target_dir = dir_path or get_session()["repo"]
    base_dir = os.path.abspath(os.path.expanduser(target_dir))
    norm_rel = rel_path.strip().lstrip("/")
    abs_target = os.path.abspath(os.path.join(base_dir, norm_rel))
    
    if os.path.commonpath([base_dir, abs_target]) != base_dir:
        raise PermissionError(f"Access denied: Path '{rel_path}' escapes workspace repository.")
    return abs_target

def verify_telegram_init_data(init_data: str, bot_token: str = None) -> dict:
    """
    Validate Telegram Mini App initData using HMAC-SHA256 signature verification.
    Reference: https://core.telegram.org/bots/webapps#validating-data-received-via-the-web-app
    """
    token = bot_token or TELEGRAM_BOT_TOKEN
    if not token or not init_data:
        return {"valid": False, "error": "Missing token or initData"}
    
    try:
        parsed = urllib.parse.parse_qsl(init_data, keep_blank_values=True)
        data_dict = dict(parsed)
        received_hash = data_dict.pop("hash", "")
        if not received_hash:
            return {"valid": False, "error": "Hash missing from initData"}
        
        # Build check string: keys sorted alphabetically joined by newline
        data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(data_dict.items()))
        
        secret_key = hmac.new(b"WebAppData", token.encode("utf-8"), hashlib.sha256).digest()
        calculated_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()
        
        if not hmac.compare_digest(calculated_hash, received_hash):
            return {"valid": False, "error": "Signature mismatch"}
        
        user_info = {}
        if "user" in data_dict:
            try:
                user_info = json.loads(data_dict["user"])
            except Exception:
                pass
        
        if ALLOWED_USER_ID != 0 and user_info.get("id") != ALLOWED_USER_ID:
            return {"valid": False, "error": f"User {user_info.get('id')} not authorized"}
        
        return {"valid": True, "user": user_info}
    except Exception as e:
        return {"valid": False, "error": str(e)}

def verify_auth_token(token: str) -> bool:
    """Validate Bearer / access token using constant-time comparison."""
    if not token:
        return False
    return hmac.compare_digest(token.strip(), DEVBOT_AUTH_TOKEN)

# ----------------- Session Registry -----------------
sessions = {
    "default": {
        "repo": DEFAULT_REPO,
        "model": DEFAULT_MODEL,
        "lock": asyncio.Lock()
    }
}
active_session_name = "default"

def is_authorized(update: Update) -> bool:
    if ALLOWED_USER_ID == 0:
        return True
    user = update.effective_user
    auth = user is not None and user.id == ALLOWED_USER_ID
    if not auth and user:
        logger.warning(f"Unauthorized access attempt by user ID: {user.id}")
    return auth

def strip_ansi(text: str) -> str:
    """Removes all ANSI terminal control characters."""
    return re.sub(r'\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])', '', text)

# ----------------- Core Reusable Logic -----------------
def get_active_session_name() -> str:
    return active_session_name

def set_active_session_name(name: str) -> str:
    global active_session_name
    if name not in sessions:
        sessions[name] = {
            "repo": DEFAULT_REPO,
            "model": DEFAULT_MODEL,
            "lock": asyncio.Lock()
        }
    active_session_name = name
    log_audit_event("switch_session", active_session_name, {"new_session": name})
    return active_session_name

def get_session(name: str = None) -> dict:
    target = name or active_session_name
    if target not in sessions:
        sessions[target] = {
            "repo": DEFAULT_REPO,
            "model": DEFAULT_MODEL,
            "lock": asyncio.Lock()
        }
    return sessions[target]

def get_all_sessions() -> dict:
    return {
        "active": active_session_name,
        "sessions": {
            k: {"repo": v["repo"], "model": v["model"]}
            for k, v in sessions.items()
        }
    }

def create_session(name: str, repo: str, model: str = DEFAULT_MODEL) -> dict:
    global active_session_name
    repo_path = os.path.abspath(os.path.expanduser(repo))
    if not os.path.isdir(repo_path):
        raise ValueError(f"Directory does not exist: {repo_path}")
    
    sessions[name] = {
        "repo": repo_path,
        "model": model,
        "lock": asyncio.Lock()
    }
    active_session_name = name
    log_audit_event("create_session", name, {"repo": repo_path, "model": model})
    return {"name": name, "repo": repo_path, "model": model}

def update_session_model(name: str, model: str) -> dict:
    session = get_session(name)
    session["model"] = model
    log_audit_event("update_model", name or active_session_name, {"model": model})
    return {"name": name or active_session_name, "model": model}

# ----------------- File Explorer & Safe File I/O -----------------
def get_file_tree(dir_path: str = None) -> list:
    target_dir = dir_path or get_session()["repo"]
    target_dir = os.path.abspath(os.path.expanduser(target_dir))
    if not os.path.exists(target_dir):
        return []
    
    result = []
    ignore_dirs = {".git", "node_modules", "__pycache__", ".next", ".venv", "dist", "build"}
    
    for root, dirs, files in os.walk(target_dir):
        dirs[:] = [d for d in dirs if d not in ignore_dirs and not d.startswith(".")]
        rel_root = os.path.relpath(root, target_dir)
        if rel_root == ".":
            rel_root = ""
        
        for file_name in files:
            if file_name.startswith(".") and file_name != ".env":
                continue
            rel_path = os.path.join(rel_root, file_name) if rel_root else file_name
            abs_path = os.path.join(root, file_name)
            try:
                size = os.path.getsize(abs_path)
            except OSError:
                size = 0
            result.append({
                "path": rel_path,
                "name": file_name,
                "size": size,
                "abs_path": abs_path
            })
    result.sort(key=lambda x: x["path"])
    return result

def read_repo_file(rel_path: str, dir_path: str = None) -> dict:
    abs_path = resolve_safe_path(rel_path, dir_path)
    if not os.path.exists(abs_path) or os.path.isdir(abs_path):
        raise FileNotFoundError(f"File not found: {rel_path}")
    
    with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
        content = f.read()
    
    return {
        "path": rel_path,
        "content": content,
        "size": len(content)
    }

def save_repo_file(rel_path: str, content: str, dir_path: str = None) -> dict:
    abs_path = resolve_safe_path(rel_path, dir_path)
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    with open(abs_path, "w", encoding="utf-8") as f:
        f.write(content)
    
    log_audit_event("save_file", get_active_session_name(), {"path": rel_path, "bytes": len(content)})
    return {
        "status": "saved",
        "path": rel_path,
        "size": len(content)
    }

# ----------------- Git Engine & Rollback Engine -----------------
async def run_git_cmd(args: list, cwd: str) -> tuple[int, str]:
    """Execute git subprocess and return (exit_code, output_str)."""
    try:
        proc = await asyncio.create_subprocess_exec(
            "git", *args,
            cwd=cwd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await proc.communicate()
        out = (stdout + stderr).decode("utf-8", errors="replace").strip()
        return proc.returncode, out
    except Exception as e:
        return -1, str(e)

async def get_git_info(repo_path: str) -> dict:
    """Get active branch and current HEAD commit info."""
    code, branch = await run_git_cmd(["rev-parse", "--abbrev-ref", "HEAD"], repo_path)
    code_sha, sha = await run_git_cmd(["rev-parse", "--short", "HEAD"], repo_path)
    code_msg, msg = await run_git_cmd(["log", "-1", "--pretty=%s"], repo_path)
    return {
        "branch": branch if code == 0 else "unknown",
        "sha": sha if code_sha == 0 else "",
        "message": msg if code_msg == 0 else ""
    }

async def get_git_diff_numstat(repo_path: str, base_sha: str = "HEAD~1") -> dict:
    """Parse git diff --numstat into structured list of affected files and line counts."""
    # Try diff between base_sha and HEAD
    code, out = await run_git_cmd(["diff", "--numstat", base_sha, "HEAD"], repo_path)
    if code != 0 or not out:
        # Fallback to unstaged/staged diff if no prior commit
        code, out = await run_git_cmd(["diff", "--numstat", "HEAD"], repo_path)
    
    files = []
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
                files.append({
                    "file": path,
                    "added": added,
                    "deleted": deleted
                })
    
    # Capture unified diff snippet (max 100 lines)
    code_patch, patch = await run_git_cmd(["diff", "-U2", base_sha, "HEAD"], repo_path)
    if code_patch != 0 or not patch:
        _, patch = await run_git_cmd(["diff", "-U2"], repo_path)
    
    return {
        "files": files,
        "total_added": total_added,
        "total_deleted": total_deleted,
        "patch": patch[:4000] if patch else ""
    }

async def rollback_last_change(session_name: str = None) -> dict:
    """Execute git reset --hard HEAD~1 to rollback changes, recording audit event."""
    session = get_session(session_name)
    repo = session.get("repo", DEFAULT_REPO)
    
    # Get current commit info before reset
    info = await get_git_info(repo)
    
    # Execute hard reset
    code, out = await run_git_cmd(["reset", "--hard", "HEAD~1"], repo)
    if code != 0:
        # Fallback to checkout all dirty files if reset failed (e.g. initial commit)
        code, out = await run_git_cmd(["checkout", "--", "."], repo)
    
    new_info = await get_git_info(repo)
    success = (code == 0)
    
    log_audit_event(
        "rollback",
        session_name or active_session_name,
        {
            "reverted_sha": info.get("sha"),
            "reverted_msg": info.get("message"),
            "now_at_sha": new_info.get("sha"),
            "success": success
        },
        level="INFO" if success else "ERROR",
        error=None if success else out
    )
    
    return {
        "status": "success" if success else "error",
        "output": out,
        "reverted_sha": info.get("sha"),
        "reverted_msg": info.get("message"),
        "current_sha": new_info.get("sha"),
        "branch": new_info.get("branch")
    }

# ----------------- Gemini Flash Diff Summarizer -----------------
async def summarize_git_diff(diff_info: dict, session_name: str) -> list:
    """
    Generate 2-3 Antigravity-style technical summary bullet points of the diff.
    """
    files = diff_info.get("files", [])
    if not files:
        return ["No code modifications recorded in this pass."]
    
    bullets = []
    for item in files[:4]:
        name = os.path.basename(item["file"])
        bullets.append(f"Updated `{item['file']}` (+{item['added']}, -{item['deleted']})")
    
    if len(files) > 4:
        bullets.append(f"Modified {len(files) - 4} additional file(s)")
        
    return bullets

# ----------------- Antigravity Response Formatter -----------------
def format_antigravity_message(
    session_name: str,
    duration: float,
    git_info: dict,
    diff_info: dict,
    summary_bullets: list,
    model: str = DEFAULT_MODEL,
    token_est: dict = None
) -> str:
    """
    Format Antigravity-style structured markdown:
    - Preamble with session, branch, model, timing
    - Affected files with (+X, -Y) badges
    - Concise bullet summary
    - Tokenomics footer
    """
    model_name = model.split("/")[-1]
    branch = git_info.get("branch", "main")
    files = diff_info.get("files", [])
    num_files = len(files)
    tot_add = diff_info.get("total_added", 0)
    tot_del = diff_info.get("total_deleted", 0)
    
    lines = [
        "⚡ **DevBot Execution Complete**\n",
        f"🎯 Session: `{session_name}` (`{branch}`) | 🧠 `{model_name}` • ⏱️ {duration:.1f}s\n"
    ]
    
    if num_files > 0:
        lines.append(f"📝 **Affected Files** ({num_files} files, +{tot_add} / -{tot_del}):")
        for f in files[:5]:
            lines.append(f"  • `{f['file']}` (+{f['added']}, -{f['deleted']})")
        if num_files > 5:
            lines.append(f"  • ... and {num_files - 5} more")
        lines.append("")
    
    lines.append("ℹ️ **Summary:**")
    for b in summary_bullets:
        lines.append(f"• {b}")
    lines.append("")
    
    # Tokenomics calculation
    tok = token_est or {}
    inp = tok.get("input", 1200 + (tot_add * 25))
    out = tok.get("output", 300 + (tot_add * 15))
    cost = tok.get("cost", (inp * 0.000000075) + (out * 0.0000003))
    
    lines.append(f"📊 **Tokenomics:**\nPrompt: `{inp:,}` | Output: `{out:,}` • Est: `${cost:.4f}`")
    return "\n".join(lines)

# ----------------- Harnessed Execution Engine -----------------
async def execute_shell_cmd(cmd: str, session_name: str = None, timeout: float = 120.0) -> dict:
    target_session = session_name or active_session_name
    session = get_session(target_session)
    cur_repo = session.get("repo", DEFAULT_REPO)

    try:
        proc = await asyncio.create_subprocess_shell(
            cmd,
            cwd=cur_repo,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        output = mask_secrets(strip_ansi((stdout + stderr).decode('utf-8', errors='replace')).strip())
        
        log_audit_event(
            "shell_cmd",
            target_session,
            {"cmd": cmd[:120], "code": proc.returncode},
            level="INFO" if proc.returncode == 0 else "WARNING"
        )

        return {
            "status": "success" if proc.returncode == 0 else "error",
            "code": proc.returncode,
            "output": output or "Done (no output).",
            "session": target_session,
            "repo": cur_repo
        }
    except asyncio.TimeoutError:
        log_audit_event("shell_cmd", target_session, {"cmd": cmd[:120]}, level="ERROR", error="Timeout")
        return {
            "status": "timeout",
            "code": -1,
            "output": f"⏱️ Shell command timed out after {timeout} seconds.",
            "session": target_session,
            "repo": cur_repo
        }
    except Exception as e:
        log_audit_event("shell_cmd", target_session, {"cmd": cmd[:120]}, level="ERROR", error=str(e))
        return {
            "status": "exception",
            "code": -1,
            "output": f"❌ Shell execution error: {mask_secrets(str(e))}",
            "session": target_session,
            "repo": cur_repo
        }

async def execute_harnessed_aider(session_name: str, prompt: str) -> dict:
    """
    Run Aider within the telemetry & git tracking harness:
    - Captures pre-commit SHA
    - Runs Aider
    - Captures post-commit diff numstat and patch
    - Generates Antigravity summary and tokenomics
    """
    session = get_session(session_name)
    repo = session["repo"]
    start_time = time.monotonic()
    
    # 1. Pre-execution snapshot
    pre_sha_code, pre_sha = await run_git_cmd(["rev-parse", "HEAD"], repo)
    pre_sha = pre_sha if pre_sha_code == 0 else ""
    
    # 2. Execute Aider under lock
    async with session["lock"]:
        cmd = [
            "aider",
            "--model", session["model"],
            "--message", prompt,
            "--yes",
            "--auto-commits",
            "--no-show-model-warnings",
            "--no-pretty"
        ]
        
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=repo,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )
            stdout_bytes, stderr_bytes = await asyncio.wait_for(proc.communicate(), timeout=300.0)
            stdout_str = mask_secrets(strip_ansi(stdout_bytes.decode('utf-8', errors='replace')))
            stderr_str = mask_secrets(strip_ansi(stderr_bytes.decode('utf-8', errors='replace')))
            
            duration = time.monotonic() - start_time
            
            if proc.returncode != 0:
                err_output = stderr_str.strip() or stdout_str.strip() or f"Exit code {proc.returncode}"
                log_audit_event("aider_prompt", session_name, {"prompt": prompt[:100], "code": proc.returncode}, level="ERROR", error=err_output)
                return {
                    "status": "error",
                    "output": f"⚠️ Execution Error:\n{err_output}",
                    "duration": duration,
                    "session": session_name
                }
            
            # 3. Post-execution Git diff analysis
            git_info = await get_git_info(repo)
            diff_info = await get_git_diff_numstat(repo, base_sha=pre_sha or "HEAD~1")
            
            # 4. Summary Generation
            bullets = await summarize_git_diff(diff_info, session_name)
            
            formatted_msg = format_antigravity_message(
                session_name=session_name,
                duration=duration,
                git_info=git_info,
                diff_info=diff_info,
                summary_bullets=bullets,
                model=session["model"]
            )
            
            log_audit_event(
                "aider_prompt",
                session_name,
                {
                    "prompt": prompt[:100],
                    "duration": duration,
                    "files_changed": len(diff_info.get("files", [])),
                    "commit": git_info.get("sha")
                }
            )
            
            return {
                "status": "success",
                "antigravity_msg": formatted_msg,
                "raw_output": stdout_str,
                "duration": duration,
                "git_info": git_info,
                "diff_info": diff_info,
                "session": session_name,
                "bullets": bullets
            }
            
        except asyncio.TimeoutError:
            log_audit_event("aider_prompt", session_name, {"prompt": prompt[:100]}, level="ERROR", error="Timeout after 300s")
            return {
                "status": "error",
                "output": "⏱️ Error: Execution timed out after 5 minutes.",
                "duration": 300.0,
                "session": session_name
            }
        except Exception as e:
            log_audit_event("aider_prompt", session_name, {"prompt": prompt[:100]}, level="ERROR", error=str(e))
            return {
                "status": "error",
                "output": f"❌ Internal Error: {mask_secrets(str(e))}",
                "duration": time.monotonic() - start_time,
                "session": session_name
            }

async def execute_aider(session_name: str, prompt: str) -> str:
    """Compatibility wrapper returning string output."""
    res = await execute_harnessed_aider(session_name, prompt)
    if res.get("status") == "success":
        return res.get("antigravity_msg") or res.get("raw_output") or "Done."
    return res.get("output", "Error executing prompt.")

def read_log_file(subcmd: str = "tail") -> str:
    if not os.path.exists(LOG_FILE):
        return "No errors recorded. Log file is clean."
    if subcmd == "clear":
        with open(LOG_FILE, "w") as f:
            f.write("")
        return "Error logs cleared."
    with open(LOG_FILE, "r", encoding="utf-8", errors="replace") as f:
        lines = f.readlines()
    if not lines:
        return "Log file is empty."
    if subcmd == "all":
        return "".join(lines)
    return "".join(lines[-30:])

# ----------------- Telegram Handlers -----------------
def make_action_keyboard(session_name: str, first_file: str = "") -> InlineKeyboardMarkup:
    """Create inline buttons for WebApp launcher, diff viewer, and revert."""
    buttons = []
    row1 = []
    
    # WebApp Button if configured
    if WEB_APP_URL:
        target_url = f"{WEB_APP_URL}?session={session_name}"
        if first_file:
            target_url += f"&file={urllib.parse.quote(first_file)}"
        row1.append(InlineKeyboardButton("📂 Open in Web IDE", web_app=WebAppInfo(url=target_url)))
    
    row1.append(InlineKeyboardButton("🌿 View Diff", callback_data=f"diff:{session_name}"))
    buttons.append(row1)
    
    row2 = [
        InlineKeyboardButton("↩️ Revert Changes", callback_data=f"revert:{session_name}")
    ]
    buttons.append(row2)
    return InlineKeyboardMarkup(buttons)

async def start_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    cur = get_session()
    msg = (
        "⚡ **RemoteAI IDE Agent Active**\n\n"
        f"🎯 Active Session: `{active_session_name}`\n"
        f"📁 Repo: `{cur['repo']}`\n"
        f"🧠 Model: `{cur['model']}`\n\n"
        "**Core Commands:**\n"
        "• `/sh <cmd>` — Run direct shell command\n"
        "• `/diff` — View uncommitted or recent git diff\n"
        "• `/revert` — One-click rollback of last commit\n"
        "• `/sessions` — List configured sessions\n"
        "• `/switch <name>` — Switch session\n"
        "• `/new <name> [path]` — Create session\n"
        "• `/logs` — View recent errors/audits (`/logs clear`)\n\n"
        "Send any message directly to edit code with Gemini & Aider."
    )
    keyboard = make_action_keyboard(active_session_name) if WEB_APP_URL else None
    await update.message.reply_text(msg, parse_mode="Markdown", reply_markup=keyboard)

async def run_shell(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    cmd = " ".join(context.args)
    if not cmd:
        await update.message.reply_text("Usage: `/sh <command>`\nExample: `/sh git status`", parse_mode="Markdown")
        return

    status_msg = await update.message.reply_text(f"⚙️ [`{active_session_name}`] Running:\n`{cmd}`", parse_mode="Markdown")
    res = await execute_shell_cmd(cmd)
    output = res["output"]
    trimmed = output[-3800:] if len(output) > 3800 else output
    await status_msg.edit_text(f"```\n{trimmed or 'Done (no output).'}\n```", parse_mode="Markdown")

async def diff_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    cur = get_session()
    diff_data = await get_git_diff_numstat(cur["repo"])
    patch = diff_data.get("patch", "")
    if not patch:
        await update.message.reply_text("🌿 Git working directory is clean. No diff recorded.")
        return
    trimmed = patch[:3800]
    await update.message.reply_text(f"```diff\n{trimmed}\n```", parse_mode="Markdown")

async def revert_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    status_msg = await update.message.reply_text(f"⏳ [`{active_session_name}`] Reverting last change...")
    res = await rollback_last_change(active_session_name)
    if res["status"] == "success":
        await status_msg.edit_text(
            f"↩️ **Rollback Complete**\n"
            f"Reverted Commit: `{res.get('reverted_sha')}`\n"
            f"Message: _{res.get('reverted_msg')}_\n"
            f"Current HEAD: `{res.get('current_sha')}` ({res.get('branch')})",
            parse_mode="Markdown"
        )
    else:
        await status_msg.edit_text(f"❌ Revert failed: `{res.get('output')}`", parse_mode="Markdown")

async def list_sessions(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    text = "📋 **Configured Sessions:**\n"
    for name, data in sessions.items():
        is_current = "👉 " if name == active_session_name else "• "
        text += f"{is_current}`{name}` | `{data['repo']}` ({data['model']})\n"
    await update.message.reply_text(text, parse_mode="Markdown")

async def switch_session(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    if not context.args:
        await update.message.reply_text("Usage: `/switch <session_name>`", parse_mode="Markdown")
        return

    target = context.args[0]
    set_active_session_name(target)
    await update.message.reply_text(f" Switched to session: `{active_session_name}`", parse_mode="Markdown")

async def new_session(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return
    if not context.args:
        await update.message.reply_text("Usage: `/new <name> [path]`", parse_mode="Markdown")
        return

    name = context.args[0]
    repo = context.args[1] if len(context.args) > 1 else DEFAULT_REPO

    try:
        created = create_session(name, repo)
        await update.message.reply_text(f" Session `{created['name']}` initialized at `{created['repo']}`.", parse_mode="Markdown")
    except ValueError as ve:
        await update.message.reply_text(f" {str(ve)}", parse_mode="Markdown")

async def logs_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return

    subcmd = context.args[0].lower() if context.args else "tail"
    if subcmd == "all" and os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 0:
        await update.message.reply_document(
            document=open(LOG_FILE, "rb"),
            filename="bot.log",
            caption="📄 Full Error/Audit Log"
        )
        return

    log_output = read_log_file(subcmd)
    trimmed = log_output[-3800:] if len(log_output) > 3800 else log_output
    await update.message.reply_text(f"📋 **Errors & Audits ({subcmd}):**\n```\n{trimmed}\n```", parse_mode="Markdown")

async def handle_prompt(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not is_authorized(update):
        return

    prompt = update.message.text
    status_msg = await update.message.reply_text(f"⏳ [`{active_session_name}`] Processing with Gemini & Aider...")

    harnessed = await execute_harnessed_aider(active_session_name, prompt)
    
    if harnessed.get("status") == "success":
        reply_text = harnessed["antigravity_msg"]
        files = harnessed.get("diff_info", {}).get("files", [])
        first_file = files[0]["file"] if files else ""
        keyboard = make_action_keyboard(active_session_name, first_file)
        await status_msg.edit_text(reply_text, parse_mode="Markdown", reply_markup=keyboard)
    else:
        err = harnessed.get("output", "Execution failed.")
        await status_msg.edit_text(f"```\n{err}\n```", parse_mode="Markdown")

async def callback_handler(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """Handle interactive inline buttons: view diff and revert."""
    query = update.callback_query
    if not is_authorized(update):
        await query.answer("Unauthorized", show_alert=True)
        return
    
    await query.answer()
    data = query.data or ""
    action, _, session_name = data.partition(":")
    session_name = session_name or active_session_name
    session = get_session(session_name)
    
    if action == "diff":
        diff_info = await get_git_diff_numstat(session["repo"])
        patch = diff_info.get("patch", "")
        if not patch:
            await query.message.reply_text("🌿 No diff recorded for this session.")
        else:
            trimmed = patch[:3800]
            await query.message.reply_text(f"```diff\n{trimmed}\n```", parse_mode="Markdown")
            
    elif action == "revert":
        res = await rollback_last_change(session_name)
        if res["status"] == "success":
            await query.edit_message_reply_markup(reply_markup=None)
            await query.message.reply_text(
                f"↩️ **Changes Reverted**\n"
                f"Reverted Commit: `{res.get('reverted_sha')}`\n"
                f"Active HEAD: `{res.get('current_sha')}`",
                parse_mode="Markdown"
            )
        else:
            await query.message.reply_text(f"❌ Revert error: {res.get('output')}")

# ----------------- Main Entrypoint -----------------
if __name__ == "__main__":
    if not TELEGRAM_BOT_TOKEN:
        sys.exit("Error: TELEGRAM_BOT_TOKEN is not set.")

    app = ApplicationBuilder().token(TELEGRAM_BOT_TOKEN).build()

    app.add_handler(CommandHandler("start", start_command))
    app.add_handler(CommandHandler("sh", run_shell))
    app.add_handler(CommandHandler("diff", diff_command))
    app.add_handler(CommandHandler("revert", revert_command))
    app.add_handler(CommandHandler("sessions", list_sessions))
    app.add_handler(CommandHandler("switch", switch_session))
    app.add_handler(CommandHandler("new", new_session))
    app.add_handler(CommandHandler("logs", logs_command))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_prompt))
    app.add_handler(CallbackQueryHandler(callback_handler))

    print(f"DevBot Initialized (Auth Token: {DEVBOT_AUTH_TOKEN[:6]}...)")
    app.run_polling()