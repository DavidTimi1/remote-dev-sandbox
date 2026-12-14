"""
Workspace file explorer, git-status decoration, ETag caching, ripgrep/Python search,
and safe CRUD file operations.
"""
import os
import re
import shutil
import hashlib
import asyncio
from typing import Optional

from backend.security import resolve_safe_path
from backend.store import store

# Only skip massive/internal dirs during os.walk; ignore flags come from the repo's .gitignore
HARD_SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__"}


async def get_git_ignored_paths(repo_path: str, rel_paths: list[str]) -> set[str]:
    """Ask git itself (`git check-ignore --stdin`) which paths match .gitignore."""
    if not rel_paths:
        return set()
    try:
        proc = await asyncio.create_subprocess_exec(
            "git",
            "check-ignore",
            "--stdin",
            cwd=repo_path,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        payload = ("\n".join(rel_paths) + "\n").encode("utf-8")
        stdout, _ = await asyncio.wait_for(proc.communicate(input=payload), timeout=5.0)
        return {
            line.strip().replace("\\", "/")
            for line in stdout.decode("utf-8", errors="replace").splitlines()
            if line.strip()
        }
    except Exception:
        return set()


async def get_git_status_map(repo_path: str) -> dict[str, str]:
    """Return {rel_path: status_code} (M, A, D, U, R) from git status --porcelain."""
    try:
        proc = await asyncio.create_subprocess_exec(
            "git",
            "status",
            "--porcelain",
            cwd=repo_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()
        if proc.returncode != 0:
            return {}
        status_map: dict[str, str] = {}
        for line in stdout.decode("utf-8", errors="replace").splitlines():
            if len(line) < 4:
                continue
            code = line[:2]
            path = line[3:].strip()
            if " -> " in path:
                path = path.split(" -> ")[-1].strip()
            path = path.strip('"')
            if "?" in code:
                status_map[path] = "U"
            elif "D" in code:
                status_map[path] = "D"
            elif "A" in code:
                status_map[path] = "A"
            elif "R" in code:
                status_map[path] = "R"
            else:
                status_map[path] = "M"
        return status_map
    except Exception:
        return {}


def get_file_tree(
    repo_path: str,
    git_status: Optional[dict[str, str]] = None,
    ignored_paths: Optional[set[str]] = None,
) -> list[dict]:
    """Return flat sorted file metadata list (used to build hierarchical trees in UI)."""
    target_dir = os.path.realpath(os.path.expanduser(repo_path))
    if not os.path.exists(target_dir):
        return []

    git_map = git_status or {}
    ignored_set = ignored_paths or set()
    result: list[dict] = []

    for root, dirs, files in os.walk(target_dir):
        dirs[:] = sorted(d for d in dirs if d not in HARD_SKIP_DIRS)
        rel_root = os.path.relpath(root, target_dir)
        if rel_root == ".":
            rel_root = ""

        for file_name in sorted(files):
            rel_path = (
                os.path.join(rel_root, file_name) if rel_root else file_name
            ).replace("\\", "/")
            abs_path = os.path.join(root, file_name)
            try:
                st = os.stat(abs_path)
                size = st.st_size
                mtime = st.st_mtime
            except OSError:
                size = 0
                mtime = 0.0
            entry = {
                "path": rel_path,
                "name": file_name,
                "size": size,
                "mtime": mtime,
            }
            if rel_path in git_map:
                entry["git_status"] = git_map[rel_path]
            if rel_path in ignored_set:
                entry["ignored"] = True
            result.append(entry)

    result.sort(key=lambda x: x["path"])
    return result


# Cheap mtime+size ETag so mobile clients hit 304 Not Modified instead of re-downloading files
def compute_file_etag(abs_path: str) -> str:
    st = os.stat(abs_path)
    raw = f"{st.st_mtime_ns}:{st.st_size}".encode("utf-8")
    return f'"{hashlib.sha256(raw).hexdigest()[:16]}"'


def read_repo_file(rel_path: str, repo_path: str) -> dict:
    abs_path = resolve_safe_path(rel_path, repo_path)
    if not os.path.exists(abs_path) or os.path.isdir(abs_path):
        raise FileNotFoundError(f"File not found: {rel_path}")
    etag = compute_file_etag(abs_path)
    with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
        content = f.read()
    return {
        "path": rel_path,
        "content": content,
        "size": len(content),
        "etag": etag,
    }


def save_repo_file(rel_path: str, content: str, repo_path: str, session_name: str) -> dict:
    abs_path = resolve_safe_path(rel_path, repo_path)
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    with open(abs_path, "w", encoding="utf-8") as f:
        f.write(content)
    etag = compute_file_etag(abs_path)
    store.log_audit("save_file", session_name, {"path": rel_path, "bytes": len(content)})
    return {
        "status": "saved",
        "path": rel_path,
        "size": len(content),
        "etag": etag,
    }


def create_repo_entry(rel_path: str, repo_path: str, is_dir: bool, session_name: str) -> dict:
    abs_path = resolve_safe_path(rel_path, repo_path)
    if os.path.exists(abs_path):
        raise FileExistsError(f"Path already exists: {rel_path}")
    if is_dir:
        os.makedirs(abs_path, exist_ok=True)
    else:
        os.makedirs(os.path.dirname(abs_path), exist_ok=True)
        with open(abs_path, "w", encoding="utf-8") as f:
            f.write("")
    store.log_audit("create_entry", session_name, {"path": rel_path, "is_dir": is_dir})
    return {"status": "created", "path": rel_path, "is_dir": is_dir}


def rename_repo_entry(old_path: str, new_path: str, repo_path: str, session_name: str) -> dict:
    abs_old = resolve_safe_path(old_path, repo_path)
    abs_new = resolve_safe_path(new_path, repo_path)
    if not os.path.exists(abs_old):
        raise FileNotFoundError(f"Source not found: {old_path}")
    os.makedirs(os.path.dirname(abs_new), exist_ok=True)
    os.rename(abs_old, abs_new)
    store.log_audit("rename_entry", session_name, {"old": old_path, "new": new_path})
    return {"status": "renamed", "old_path": old_path, "new_path": new_path}


def delete_repo_entry(rel_path: str, repo_path: str, session_name: str) -> dict:
    abs_path = resolve_safe_path(rel_path, repo_path)
    if not os.path.exists(abs_path):
        raise FileNotFoundError(f"Path not found: {rel_path}")
    if os.path.isdir(abs_path):
        shutil.rmtree(abs_path)
    else:
        os.remove(abs_path)
    store.log_audit("delete_entry", session_name, {"path": rel_path})
    return {"status": "deleted", "path": rel_path}


async def search_repo_files(
    repo_path: str,
    query: str,
    regex: bool = False,
    case_sensitive: bool = False,
    max_results: int = 120,
) -> list[dict]:
    """
    Search workspace files using ripgrep (`rg`) when available, else fast Python fallback.
    Returns grouped matches: [{ path, matches: [{ line, col, text }] }].
    """
    query = query.strip()
    if not query:
        return []

    target_dir = os.path.realpath(os.path.expanduser(repo_path))
    if not os.path.isdir(target_dir):
        return []

    rg_bin = shutil.which("rg")
    grouped: dict[str, list[dict]] = {}
    total_hits = 0

    if rg_bin:
        cmd = [
            rg_bin,
            "--line-number",
            "--column",
            "--no-heading",
            "--color=never",
            "--max-filesize=1M",
        ]
        if not regex:
            cmd.append("--fixed-strings")
        if not case_sensitive:
            cmd.append("--ignore-case")
        for ig in HARD_SKIP_DIRS:
            cmd.extend(["--glob", f"!{ig}/**"])
        cmd.extend([query, "."])

        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=target_dir,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=10.0)
            for line in stdout.decode("utf-8", errors="replace").splitlines():
                parts = line.split(":", 3)
                if len(parts) < 4:
                    continue
                path_part, line_no, col_no, text = parts
                rel = path_part.lstrip("./")
                try:
                    ln = int(line_no)
                    col = int(col_no)
                except ValueError:
                    continue
                grouped.setdefault(rel, []).append(
                    {"line": ln, "col": col, "text": text[:240]}
                )
                total_hits += 1
                if total_hits >= max_results:
                    break
            return [{"path": p, "matches": m} for p, m in sorted(grouped.items())]
        except Exception:
            pass

    # Python fallback
    flags = 0 if case_sensitive else re.IGNORECASE
    try:
        pattern = re.compile(query if regex else re.escape(query), flags)
    except re.error:
        return []

    for root, dirs, files in os.walk(target_dir):
        dirs[:] = [d for d in dirs if d not in HARD_SKIP_DIRS and not d.startswith(".")]
        for fname in files:
            if fname.startswith("."):
                continue
            abs_p = os.path.join(root, fname)
            try:
                if os.path.getsize(abs_p) > 512 * 1024:
                    continue
                with open(abs_p, "r", encoding="utf-8", errors="ignore") as f:
                    for idx, line_txt in enumerate(f, start=1):
                        m = pattern.search(line_txt)
                        if m:
                            rel = os.path.relpath(abs_p, target_dir).replace("\\", "/")
                            grouped.setdefault(rel, []).append(
                                {
                                    "line": idx,
                                    "col": m.start() + 1,
                                    "text": line_txt.rstrip()[:240],
                                }
                            )
                            total_hits += 1
                            if total_hits >= max_results:
                                return [
                                    {"path": p, "matches": ms}
                                    for p, ms in sorted(grouped.items())
                                ]
            except OSError:
                continue

    return [{"path": p, "matches": m} for p, m in sorted(grouped.items())]

