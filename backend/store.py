"""
Shared SQLite (WAL mode) state store, cross-process repository file locks,
prompt usage ledger, and structured audit logging (with optional GCP Cloud Logging).
"""
import os
import sys
import json
import time
import fcntl
import hashlib
import logging
import sqlite3
import asyncio
from contextlib import contextmanager, asynccontextmanager
from logging.handlers import RotatingFileHandler
from typing import Optional

STATE_DIR = os.path.expanduser(os.environ.get("REMOTEAI_STATE_DIR", "~/.remoteai"))
DB_PATH = os.environ.get("REMOTEAI_DB_PATH", os.path.join(STATE_DIR, "state.db"))
LOCK_DIR = os.path.join(STATE_DIR, "locks")
LOG_FILE = os.path.expanduser(os.environ.get("REMOTEAI_LOG_FILE", "~/bot.log"))

APP_DIR = os.path.realpath(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORKSPACES_ROOT = os.path.realpath(
    os.path.expanduser(os.environ.get("REMOTEAI_WORKSPACES_ROOT", "~/codes"))
)
ALLOW_SELF_EDIT = os.environ.get("ALLOW_SELF_EDIT", "false").lower() == "true"


def _is_inside_app_dir(path: str) -> bool:
    real = os.path.realpath(os.path.expanduser(path))
    try:
        return os.path.commonpath([APP_DIR, real]) == APP_DIR
    except ValueError:
        return False


# Guard against accidentally mutating or resetting the running IDE's own APP_DIR
def validate_workspace_path(repo_path: str) -> str:
    """
    Validate a target workspace directory and prevent accidentally mutating
    the running IDE application directory unless ALLOW_SELF_EDIT=true.
    """
    real = os.path.realpath(os.path.expanduser(repo_path))
    if not os.path.isdir(real):
        raise ValueError(f"Directory does not exist: {real}")
    if not ALLOW_SELF_EDIT and _is_inside_app_dir(real):
        raise ValueError(
            f"Refusing to mount the running IDE directory ({APP_DIR}) as an editable workspace. "
            f"Place target projects under {WORKSPACES_ROOT} or set ALLOW_SELF_EDIT=true."
        )
    return real


def discover_workspaces() -> list[dict]:
    """List editable project directories under WORKSPACES_ROOT (excluding APP_DIR)."""
    if not os.path.isdir(WORKSPACES_ROOT):
        return []
    found: list[dict] = []
    for entry in sorted(os.listdir(WORKSPACES_ROOT)):
        if entry.startswith("."):
            continue
        full = os.path.realpath(os.path.join(WORKSPACES_ROOT, entry))
        if not os.path.isdir(full):
            continue
        if not ALLOW_SELF_EDIT and _is_inside_app_dir(full):
            continue
        found.append(
            {
                "name": entry,
                "path": full,
                "is_git_repo": os.path.isdir(os.path.join(full, ".git")),
            }
        )
    return found


# Auto-fallback to ~/codes/sandbox so first boot never edits the IDE itself
def _resolve_default_repo() -> str:
    env_repo = os.environ.get("DEVBOT_DEFAULT_REPO", "").strip()
    if env_repo:
        return os.path.realpath(os.path.expanduser(env_repo))
    # Prefer existing projects inside WORKSPACES_ROOT (excluding APP_DIR)
    discovered = discover_workspaces()
    if discovered:
        return discovered[0]["path"]
    # Auto-create isolated ~/codes/sandbox so IDE never silently edits itself
    sandbox = os.path.join(WORKSPACES_ROOT, "sandbox")
    try:
        os.makedirs(sandbox, exist_ok=True)
    except OSError:
        pass
    return sandbox


DEFAULT_REPO = _resolve_default_repo()
DEFAULT_MODEL = os.environ.get("DEVBOT_DEFAULT_MODEL", "vertex_ai/gemini-2.5-flash")
DEFAULT_HARNESS = os.environ.get("DEVBOT_DEFAULT_HARNESS", "aider")


def _setup_logger() -> logging.Logger:
    log = logging.getLogger("devbot")
    if log.handlers:
        return log
    log.setLevel(logging.INFO)
    formatter = logging.Formatter(
        "[%(asctime)s] [%(levelname)s] [%(filename)s:%(lineno)d] %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    os.makedirs(os.path.dirname(os.path.abspath(LOG_FILE)), exist_ok=True)
    fh = RotatingFileHandler(LOG_FILE, maxBytes=5 * 1024 * 1024, backupCount=3)
    fh.setFormatter(formatter)
    log.addHandler(fh)

    sh = logging.StreamHandler(sys.stdout)
    sh.setFormatter(formatter)
    log.addHandler(sh)

    # Optional GCP Cloud Logging handler
    if os.environ.get("GOOGLE_CLOUD_LOGGING", "").lower() == "true":
        try:
            import google.cloud.logging  # type: ignore
            client = google.cloud.logging.Client()
            cloud_handler = client.get_default_handler()
            log.addHandler(cloud_handler)
        except Exception:
            pass
    return log


logger = _setup_logger()


class StateStore:
    """Thread-safe & multi-process-safe SQLite WAL state store."""

    def __init__(self, db_path: str = DB_PATH):
        self.db_path = db_path
        os.makedirs(os.path.dirname(os.path.abspath(self.db_path)), exist_ok=True)
        os.makedirs(LOCK_DIR, exist_ok=True)
        self._init_schema()

    # WAL + busy_timeout lets devbot.py and devbot_server.py share state.db without lock errors
    @contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA busy_timeout=10000;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self):
        with self._conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    name TEXT PRIMARY KEY,
                    repo TEXT NOT NULL,
                    model TEXT NOT NULL,
                    harness TEXT NOT NULL DEFAULT 'aider',
                    is_active INTEGER NOT NULL DEFAULT 0,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS prompt_runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_name TEXT NOT NULL,
                    surface TEXT NOT NULL DEFAULT 'web',
                    harness TEXT NOT NULL DEFAULT 'aider',
                    model TEXT NOT NULL,
                    prompt TEXT NOT NULL,
                    status TEXT NOT NULL,
                    intent_type TEXT DEFAULT 'unknown',
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    input_tokens INTEGER,
                    output_tokens INTEGER,
                    cost_usd REAL,
                    files_changed_json TEXT DEFAULT '[]',
                    total_added INTEGER NOT NULL DEFAULT 0,
                    total_deleted INTEGER NOT NULL DEFAULT 0,
                    commit_sha TEXT DEFAULT '',
                    summary_text TEXT DEFAULT '',
                    raw_output TEXT DEFAULT '',
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audit_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    level TEXT NOT NULL,
                    session_name TEXT NOT NULL,
                    surface TEXT NOT NULL DEFAULT 'system',
                    action TEXT NOT NULL,
                    payload_json TEXT DEFAULT '{}',
                    error TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_prompt_runs_created
                    ON prompt_runs(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_audit_events_id
                    ON audit_events(id DESC);
                """
            )
            # Ensure at least a default session exists
            cur = conn.execute("SELECT COUNT(*) AS cnt FROM sessions")
            if cur.fetchone()["cnt"] == 0:
                conn.execute(
                    """
                    INSERT INTO sessions (name, repo, model, harness, is_active, updated_at)
                    VALUES (?, ?, ?, ?, 1, ?)
                    """,
                    ("default", DEFAULT_REPO, DEFAULT_MODEL, DEFAULT_HARNESS, time.time()),
                )

    # ----------------- Sessions -----------------
    def get_active_session_name(self) -> str:
        with self._conn() as conn:
            row = conn.execute(
                "SELECT name FROM sessions WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 1"
            ).fetchone()
            if row:
                return row["name"]
            fallback = conn.execute("SELECT name FROM sessions LIMIT 1").fetchone()
            return fallback["name"] if fallback else "default"

    def get_session(self, name: Optional[str] = None) -> dict:
        target = name or self.get_active_session_name()
        with self._conn() as conn:
            row = conn.execute(
                "SELECT name, repo, model, harness, is_active, updated_at FROM sessions WHERE name = ?",
                (target,),
            ).fetchone()
            if row:
                return dict(row)
            # Auto-create missing named session pointing to default repo
            now = time.time()
            conn.execute(
                """
                INSERT INTO sessions (name, repo, model, harness, is_active, updated_at)
                VALUES (?, ?, ?, ?, 0, ?)
                """,
                (target, DEFAULT_REPO, DEFAULT_MODEL, DEFAULT_HARNESS, now),
            )
            return {
                "name": target,
                "repo": DEFAULT_REPO,
                "model": DEFAULT_MODEL,
                "harness": DEFAULT_HARNESS,
                "is_active": 0,
                "updated_at": now,
            }

    def get_all_sessions(self) -> dict:
        active = self.get_active_session_name()
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT name, repo, model, harness FROM sessions ORDER BY name ASC"
            ).fetchall()
        return {
            "active": active,
            "sessions": {
                r["name"]: {
                    "repo": r["repo"],
                    "model": r["model"],
                    "harness": r["harness"],
                }
                for r in rows
            },
        }

    def set_active_session(self, name: str) -> str:
        # Ensure exists first
        self.get_session(name)
        now = time.time()
        with self._conn() as conn:
            conn.execute("UPDATE sessions SET is_active = 0")
            conn.execute(
                "UPDATE sessions SET is_active = 1, updated_at = ? WHERE name = ?",
                (now, name),
            )
        self.log_audit("switch_session", name, {"new_session": name})
        return name

    def create_session(
        self,
        name: str,
        repo: str,
        model: str = DEFAULT_MODEL,
        harness: str = DEFAULT_HARNESS,
    ) -> dict:
        repo_path = validate_workspace_path(repo)
        now = time.time()
        with self._conn() as conn:
            conn.execute("UPDATE sessions SET is_active = 0")
            conn.execute(
                """
                INSERT INTO sessions (name, repo, model, harness, is_active, updated_at)
                VALUES (?, ?, ?, ?, 1, ?)
                ON CONFLICT(name) DO UPDATE SET
                    repo = excluded.repo,
                    model = excluded.model,
                    harness = excluded.harness,
                    is_active = 1,
                    updated_at = excluded.updated_at
                """,
                (name, repo_path, model, harness, now),
            )
        self.log_audit(
            "create_session", name, {"repo": repo_path, "model": model, "harness": harness}
        )
        return {"name": name, "repo": repo_path, "model": model, "harness": harness}

    def update_session_model(self, name: Optional[str], model: str) -> dict:
        target = name or self.get_active_session_name()
        self.get_session(target)
        with self._conn() as conn:
            conn.execute(
                "UPDATE sessions SET model = ?, updated_at = ? WHERE name = ?",
                (model, time.time(), target),
            )
        self.log_audit("update_model", target, {"model": model})
        return {"name": target, "model": model}

    def update_session_harness(self, name: Optional[str], harness: str) -> dict:
        target = name or self.get_active_session_name()
        self.get_session(target)
        with self._conn() as conn:
            conn.execute(
                "UPDATE sessions SET harness = ?, updated_at = ? WHERE name = ?",
                (harness, time.time(), target),
            )
        self.log_audit("update_harness", target, {"harness": harness})
        return {"name": target, "harness": harness}

    # ----------------- Prompt Runs / Usage Ledger -----------------
    def record_prompt_run(
        self,
        session_name: str,
        surface: str,
        harness: str,
        model: str,
        prompt: str,
        status: str,
        intent_type: str = "unknown",
        duration_ms: int = 0,
        input_tokens: Optional[int] = None,
        output_tokens: Optional[int] = None,
        cost_usd: Optional[float] = None,
        files_changed: Optional[list] = None,
        total_added: int = 0,
        total_deleted: int = 0,
        commit_sha: str = "",
        summary_text: str = "",
        raw_output: str = "",
    ) -> int:
        with self._conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO prompt_runs (
                    session_name, surface, harness, model, prompt, status, intent_type,
                    duration_ms, input_tokens, output_tokens, cost_usd,
                    files_changed_json, total_added, total_deleted,
                    commit_sha, summary_text, raw_output, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_name,
                    surface,
                    harness,
                    model,
                    prompt,
                    status,
                    intent_type,
                    int(duration_ms),
                    input_tokens,
                    output_tokens,
                    cost_usd,
                    json.dumps(files_changed or []),
                    int(total_added),
                    int(total_deleted),
                    commit_sha or "",
                    summary_text or "",
                    (raw_output or "")[:12000],
                    time.time(),
                ),
            )
            return int(cur.lastrowid)

    def get_usage_summary(self, limit: int = 10, session_name: Optional[str] = None) -> dict:
        """Return brief aggregate stats + last N prompt runs (real metrics only)."""
        since_24h = time.time() - 86400
        with self._conn() as conn:
            if session_name:
                rows = conn.execute(
                    """
                    SELECT * FROM prompt_runs
                    WHERE session_name = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (session_name, limit),
                ).fetchall()
                agg = conn.execute(
                    """
                    SELECT
                        COUNT(*) AS runs_24h,
                        COALESCE(SUM(duration_ms), 0) AS total_duration_ms,
                        SUM(input_tokens) AS total_input_tokens,
                        SUM(output_tokens) AS total_output_tokens,
                        SUM(cost_usd) AS total_cost_usd
                    FROM prompt_runs
                    WHERE session_name = ? AND created_at >= ?
                    """,
                    (session_name, since_24h),
                ).fetchone()
            else:
                rows = conn.execute(
                    "SELECT * FROM prompt_runs ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
                agg = conn.execute(
                    """
                    SELECT
                        COUNT(*) AS runs_24h,
                        COALESCE(SUM(duration_ms), 0) AS total_duration_ms,
                        SUM(input_tokens) AS total_input_tokens,
                        SUM(output_tokens) AS total_output_tokens,
                        SUM(cost_usd) AS total_cost_usd
                    FROM prompt_runs
                    WHERE created_at >= ?
                    """,
                    (since_24h,),
                ).fetchone()

        runs = []
        for r in rows:
            item = dict(r)
            try:
                item["files_changed"] = json.loads(item.pop("files_changed_json", "[]"))
            except Exception:
                item["files_changed"] = []
            runs.append(item)

        return {
            "runs_24h": agg["runs_24h"] if agg else 0,
            "total_duration_ms": agg["total_duration_ms"] if agg else 0,
            "total_input_tokens": agg["total_input_tokens"] if agg else None,
            "total_output_tokens": agg["total_output_tokens"] if agg else None,
            "total_cost_usd": agg["total_cost_usd"] if agg else None,
            "recent_runs": runs,
        }

    def get_last_run(self, session_name: Optional[str] = None) -> Optional[dict]:
        data = self.get_usage_summary(limit=1, session_name=session_name)
        return data["recent_runs"][0] if data["recent_runs"] else None

    # ----------------- Audit Logging -----------------
    def log_audit(
        self,
        action: str,
        session_name: str,
        data: Optional[dict] = None,
        level: str = "INFO",
        error: Optional[str] = None,
        surface: str = "system",
    ):
        ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        record = {
            "timestamp": ts,
            "level": level,
            "session": session_name,
            "surface": surface,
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

        try:
            with self._conn() as conn:
                conn.execute(
                    """
                    INSERT INTO audit_events (timestamp, level, session_name, surface, action, payload_json, error)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (ts, level, session_name, surface, action, json.dumps(data or {}), error),
                )
        except Exception:
            pass

    def get_metrics(self) -> dict:
        with self._conn() as conn:
            total_runs = conn.execute("SELECT COUNT(*) AS c FROM prompt_runs").fetchone()["c"]
            error_runs = conn.execute(
                "SELECT COUNT(*) AS c FROM prompt_runs WHERE status != 'success'"
            ).fetchone()["c"]
            total_audits = conn.execute("SELECT COUNT(*) AS c FROM audit_events").fetchone()["c"]
            recent_errors = conn.execute(
                "SELECT COUNT(*) AS c FROM audit_events WHERE level = 'ERROR'"
            ).fetchone()["c"]
            session_count = conn.execute("SELECT COUNT(*) AS c FROM sessions").fetchone()["c"]
        return {
            "sessions_count": session_count,
            "total_prompt_runs": total_runs,
            "failed_prompt_runs": error_runs,
            "total_audit_events": total_audits,
            "error_audit_events": recent_errors,
            "db_path": self.db_path,
        }


# Singleton shared store
store = StateStore()


# OS-level flock (not asyncio.Lock) because bot and web server run as separate processes
@asynccontextmanager
async def repo_lock(repo_path: str):
    """
    Cross-process advisory file lock per repository using fcntl.flock.
    Prevents concurrent git/agent mutations between Telegram bot and Web API server.
    """
    os.makedirs(LOCK_DIR, exist_ok=True)
    key = hashlib.sha256(os.path.realpath(repo_path).encode("utf-8")).hexdigest()[:16]
    lock_file = os.path.join(LOCK_DIR, f"repo-{key}.lock")
    fd = open(lock_file, "w")
    try:
        await asyncio.to_thread(fcntl.flock, fd.fileno(), fcntl.LOCK_EX)
        yield
    finally:
        try:
            fcntl.flock(fd.fileno(), fcntl.LOCK_UN)
        finally:
            fd.close()

