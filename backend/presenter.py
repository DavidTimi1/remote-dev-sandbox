"""
Situational AI Presentation & Intent Engine for Telegram and Web IDE.

Design principles:
- Zero noise: No tokenomics or boilerplate walls in normal replies.
- Keep affected-file diff prints (+X, -Y) whenever code changes occurred.
- Situational adaptation:
  * direct_answer  -> Clean prose answer when 0 files changed (no git/diff clutter)
  * bugfix_brief   -> Root cause + fix summary + diff prints + Verify/Diff/Open buttons
  * visual_verify  -> UI/CSS/component change + Preview screenshot trigger + Open button
  * diff_highlight -> Small targeted code change with compact inline diff hunk
  * feature_summary-> Multi-file summary + diff prints + deep-link buttons
- Dedicated on-demand `/usage [brief|full|N]` formatting (real harness metrics only).
"""
import os
import re
import time
import json
from dataclasses import dataclass, field
from typing import Optional

UI_EXTENSIONS = {".jsx", ".tsx", ".css", ".scss", ".html", ".vue", ".svelte"}
BUGFIX_KEYWORDS = ("fix", "bug", "error", "crash", "broken", "issue", "fail", "patch", "resolve")


@dataclass
class PresentationPlan:
    mode: str  # "direct_answer" | "bugfix_brief" | "visual_verify" | "diff_highlight" | "feature_summary"
    summary_lines: list[str] = field(default_factory=list)
    include_diff_hunk: bool = False
    diff_hunk: str = ""
    primary_file: str = ""
    suggested_verify_cmd: Optional[str] = None
    suggest_visual_preview: bool = False
    show_git_actions: bool = True


def _clean_aider_prose(raw_output: str) -> str:
    """Strip Aider CLI banners/prompts and extract clean assistant prose."""
    if not raw_output:
        return ""
    lines = []
    for line in raw_output.splitlines():
        s = line.strip()
        if not s:
            lines.append("")
            continue
        # Skip Aider metadata noise lines
        if (
            s.startswith("Aider v")
            or s.startswith("Main model:")
            or s.startswith("Weak model:")
            or s.startswith("Git repo:")
            or s.startswith("Repo-map:")
            or s.startswith("Tokens:")
            or s.startswith("Cost:")
            or s.startswith("Applied edit to ")
            or s.startswith("Commit ")
        ):
            continue
        lines.append(line)
    cleaned = "\n".join(lines).strip()
    # Collapse excessive blank lines
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned


def _detect_verify_cmd(files: list[dict], repo_path: str) -> Optional[str]:
    """Infer a sensible verification command based on changed files & repo structure."""
    paths = [f.get("file", "") for f in files]
    if any(p.startswith("frontend/") or os.path.splitext(p)[1] in UI_EXTENSIONS for p in paths):
        if os.path.isdir(os.path.join(repo_path, "frontend")):
            return "cd frontend && pnpm run build"
    if any(p.endswith(".py") for p in paths):
        if os.path.isdir(os.path.join(repo_path, "tests")):
            return ".venv/bin/pytest -q"
        return ".venv/bin/python -m py_compile " + " ".join(
            p for p in paths if p.endswith(".py")
        )[:180]
    return None


async def _try_gemini_summary(
    prompt: str, diff_patch: str, files: list[dict]
) -> Optional[dict]:
    """
    Optional fast Gemini 2.5 Flash structured summarizer when google-genai is installed
    and configured. Returns None cleanly if unavailable (deterministic fallback kicks in).
    """
    if not diff_patch or os.environ.get("ENABLE_GEMINI_PRESENTER", "true").lower() == "false":
        return None
    try:
        from google import genai  # type: ignore

        project = os.environ.get("VERTEXAI_PROJECT")
        location = os.environ.get("VERTEXAI_LOCATION", "us-central1")
        if not project:
            return None

        client = genai.Client(vertexai=True, project=project, location=location)
        instruction = (
            "You are a concise engineering summarizer for a Telegram developer bot.\n"
            "Given the user's request and git diff, return strict JSON with keys:\n"
            "- mode: one of ['bugfix_brief', 'visual_verify', 'diff_highlight', 'feature_summary']\n"
            "- bullets: list of 2-3 ultra-concise technical bullets explaining WHAT changed and WHY (no fluff)\n"
            "- include_diff_hunk: boolean (true only if showing a <=15 line diff snippet directly helps verify the fix)\n"
            f"\nUser request: {prompt[:400]}\n"
            f"Files: {json.dumps(files[:8])}\n"
            f"Diff:\n{diff_patch[:3000]}"
        )
        resp = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=instruction,
        )
        raw = (resp.text or "").strip()
        match = re.search(r"\{[\s\S]*\}", raw)
        if match:
            parsed = json.loads(match.group(0))
            if isinstance(parsed.get("bullets"), list) and parsed["bullets"]:
                return parsed
    except Exception:
        return None
    return None


# Adapt Telegram format to intent (Q&A vs bugfix vs UI) and keep tokenomics out of normal replies
async def build_presentation_plan(
    prompt: str,
    raw_output: str,
    diff_info: dict,
    repo_path: str,
) -> PresentationPlan:
    """Analyze the prompt, output, and git diff to build a situational PresentationPlan."""
    files = diff_info.get("files", [])
    patch = diff_info.get("patch", "")
    tot_add = diff_info.get("total_added", 0)
    tot_del = diff_info.get("total_deleted", 0)
    prompt_lower = (prompt or "").lower()

    # Case 1: Pure question / explanation / no files modified
    if not files:
        prose = _clean_aider_prose(raw_output)
        if not prose:
            prose = "Completed with no file changes."
        return PresentationPlan(
            mode="direct_answer",
            summary_lines=[prose[:3200]],
            show_git_actions=False,
        )

    primary_file = files[0]["file"]
    is_ui_change = any(
        os.path.splitext(f["file"])[1].lower() in UI_EXTENSIONS for f in files
    )
    is_bugfix = any(k in prompt_lower for k in BUGFIX_KEYWORDS)
    is_small_diff = len(files) == 1 and (tot_add + tot_del) <= 22

    # Determine default mode deterministically
    if is_ui_change:
        mode = "visual_verify"
    elif is_bugfix:
        mode = "bugfix_brief"
    elif is_small_diff:
        mode = "diff_highlight"
    else:
        mode = "feature_summary"

    # Try Gemini Flash summary first; fall back to clean deterministic summary
    ai_plan = await _try_gemini_summary(prompt, patch, files)
    if ai_plan:
        bullets = [str(b).strip().lstrip("•- ") for b in ai_plan.get("bullets", [])[:4]]
        ai_mode = ai_plan.get("mode")
        if ai_mode in ("bugfix_brief", "visual_verify", "diff_highlight", "feature_summary"):
            mode = ai_mode
        include_hunk = bool(ai_plan.get("include_diff_hunk", is_small_diff))
    else:
        prose = _clean_aider_prose(raw_output)
        # Take first 2 concise sentences if prose exists, else file-based summary
        if prose:
            first_para = prose.split("\n\n")[0].strip()
            bullets = [first_para[:420]]
        else:
            bullets = [
                f"Updated `{f['file']}` (+{f['added']}, -{f['deleted']})"
                for f in files[:4]
            ]
        include_hunk = is_small_diff

    # Build compact diff hunk if requested
    hunk = ""
    if include_hunk and patch:
        patch_lines = patch.splitlines()
        hunk = "\n".join(patch_lines[:28])

    return PresentationPlan(
        mode=mode,
        summary_lines=bullets,
        include_diff_hunk=include_hunk and bool(hunk),
        diff_hunk=hunk,
        primary_file=primary_file,
        suggested_verify_cmd=_detect_verify_cmd(files, repo_path),
        suggest_visual_preview=is_ui_change,
        show_git_actions=True,
    )


def format_telegram_response(
    plan: PresentationPlan,
    diff_info: dict,
    git_info: dict,
) -> str:
    """
    Render a clean, zero-noise Telegram Markdown message tailored to the situation.
    - No fake or noisy tokenomics.
    - Preserves affected-file diff prints (+X, -Y) when files changed.
    """
    if plan.mode == "direct_answer":
        return plan.summary_lines[0] if plan.summary_lines else "Done."

    files = diff_info.get("files", [])
    tot_add = diff_info.get("total_added", 0)
    tot_del = diff_info.get("total_deleted", 0)
    sha = git_info.get("sha", "")

    header_map = {
        "bugfix_brief": "✅ **Fix Applied**",
        "visual_verify": "🎨 **UI Change Applied**",
        "diff_highlight": "✏️ **Change Applied**",
        "feature_summary": "⚡ **Changes Applied**",
    }
    header = header_map.get(plan.mode, "⚡ **Changes Applied**")
    if sha:
        header += f" (`{sha}`)"

    lines = [header, ""]

    # Concise summary bullets
    for b in plan.summary_lines:
        lines.append(f"• {b}" if len(plan.summary_lines) > 1 else b)
    lines.append("")

    # Keep clean affected-file diff prints (+X, -Y)
    if files:
        lines.append(f"📝 **Files** ({len(files)}, +{tot_add} / -{tot_del}):")
        for f in files[:6]:
            lines.append(f"  • `{f['file']}` (+{f['added']}, -{f['deleted']})")
        if len(files) > 6:
            lines.append(f"  • ...and {len(files) - 6} more")

    # Optional compact diff hunk for quick verification
    if plan.include_diff_hunk and plan.diff_hunk:
        lines.append("")
        lines.append(f"```diff\n{plan.diff_hunk[:1400]}\n```")

    return "\n".join(lines).strip()


def format_usage_report(usage_data: dict, mode: str = "brief") -> str:
    """
    Format on-demand `/usage` or `/usage full` report using real recorded runs.
    Never fabricates token numbers.
    """
    runs = usage_data.get("recent_runs", [])
    runs_24h = usage_data.get("runs_24h", 0)
    tot_dur = (usage_data.get("total_duration_ms") or 0) / 1000.0
    tot_in = usage_data.get("total_input_tokens")
    tot_out = usage_data.get("total_output_tokens")
    tot_cost = usage_data.get("total_cost_usd")

    if not runs:
        return "📊 **Usage**: No prompt runs recorded yet."

    if mode == "brief":
        last = runs[0]
        last_dur = (last.get("duration_ms") or 0) / 1000.0
        lines = [
            "📊 **Usage Summary (Last 24h)**",
            f"• Runs: `{runs_24h}` | Total time: `{tot_dur:.1f}s`",
        ]
        if tot_in is not None or tot_out is not None:
            tok_line = f"• Tokens: `{tot_in or 0:,}` in / `{tot_out or 0:,}` out"
            if tot_cost is not None:
                tok_line += f" (`${tot_cost:.4f}`)"
            lines.append(tok_line)
        else:
            lines.append("• Tokens: _Not reported by harness for recent runs_")
        lines.append("")
        lines.append(
            f"**Last Prompt:** `{last.get('prompt', '')[:70]}`\n"
            f"Model: `{last.get('model', '').split('/')[-1]}` • `{last_dur:.1f}s` • `+{last.get('total_added', 0)}/-{last.get('total_deleted', 0)}`"
        )
        lines.append("\n_Tip: Run `/usage full` for per-prompt breakdown._")
        return "\n".join(lines)

    # Full per-prompt breakdown
    lines = [f"📊 **Per-Prompt Breakdown (Last {len(runs)} runs)**\n"]
    for idx, r in enumerate(runs, start=1):
        ts = time.strftime("%m-%d %H:%M", time.localtime(r.get("created_at", 0)))
        dur = (r.get("duration_ms") or 0) / 1000.0
        model_short = (r.get("model") or "").split("/")[-1]
        snippet = (r.get("prompt") or "").replace("\n", " ")[:55]
        tok_part = ""
        if r.get("input_tokens") is not None or r.get("output_tokens") is not None:
            tok_part = f" | {r.get('input_tokens') or 0:,}→{r.get('output_tokens') or 0:,} tok"
            if r.get("cost_usd") is not None:
                tok_part += f" (${r['cost_usd']:.4f})"
        lines.append(
            f"{idx}. [{ts}] `{snippet}`\n"
            f"   `{model_short}` • `{dur:.1f}s` • `+{r.get('total_added', 0)}/-{r.get('total_deleted', 0)}`{tok_part}"
        )
    return "\n".join(lines)

