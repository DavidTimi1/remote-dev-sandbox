"""
Security guards, path sanitization, secret masking, Telegram initData verification,
and optional GCP Secret Manager integration.
"""
import os
import re
import json
import time
import hmac
import hashlib
import secrets
import urllib.parse
from typing import Optional

TOKEN_FILE = os.path.expanduser("~/.devbot_token")
INIT_DATA_MAX_AGE_SECONDS = int(os.environ.get("TELEGRAM_INIT_DATA_MAX_AGE", "86400"))

# High-risk destructive shell patterns blocked from accidental execution
DANGEROUS_SHELL_PATTERNS = [
    re.compile(r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+/(?:\s|$)"),
    re.compile(r"\brm\s+-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+/(?:\s|$)"),
    re.compile(r"\bmkfs(?:\.[a-z0-9]+)?\b"),
    re.compile(r"\bdd\s+if=/dev/(?:zero|random|urandom)\s+of=/dev/"),
    re.compile(r":\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:"),
]


def fetch_gcp_secret(secret_name: str) -> Optional[str]:
    """
    Optional GCP Secret Manager lookup when USE_GCP_SECRET_MANAGER=true.
    Falls back cleanly to None when disabled or library/credentials unavailable.
    """
    if os.environ.get("USE_GCP_SECRET_MANAGER", "").lower() != "true":
        return None
    project_id = os.environ.get("VERTEXAI_PROJECT") or os.environ.get("GOOGLE_CLOUD_PROJECT")
    if not project_id:
        return None
    try:
        from google.cloud import secretmanager  # type: ignore
        client = secretmanager.SecretManagerServiceClient()
        name = f"projects/{project_id}/secrets/{secret_name}/versions/latest"
        response = client.access_secret_version(request={"name": name})
        return response.payload.data.decode("utf-8").strip()
    except Exception:
        return None


def get_secret_env(env_key: str, default: str = "") -> str:
    """Resolve secret from GCP Secret Manager (if enabled), else environment variable."""
    gcp_val = fetch_gcp_secret(env_key)
    if gcp_val:
        return gcp_val
    return os.environ.get(env_key, default).strip()


def get_or_create_auth_token() -> str:
    """Retrieve or generate a persistent local authentication secret."""
    env_token = get_secret_env("DEVBOT_AUTH_TOKEN")
    if env_token:
        return env_token

    if os.path.exists(TOKEN_FILE):
        try:
            with open(TOKEN_FILE, "r", encoding="utf-8") as f:
                saved = f.read().strip()
                if saved:
                    return saved
        except Exception:
            pass

    new_token = secrets.token_urlsafe(24)
    try:
        with open(TOKEN_FILE, "w", encoding="utf-8") as f:
            f.write(new_token)
        os.chmod(TOKEN_FILE, 0o600)
    except Exception:
        pass
    return new_token


DEVBOT_AUTH_TOKEN = get_or_create_auth_token()


def mask_secrets(text: str, extra_secrets: Optional[list[str]] = None) -> str:
    """Filter out tokens, API keys, private keys, and credentials from text output."""
    if not text:
        return ""
    # Telegram Bot Token: 123456789:ABCdef...
    text = re.sub(r"\b\d{8,11}:[A-Za-z0-9_-]{35}\b", "[REDACTED_TELEGRAM_TOKEN]", text)
    # Google API Keys
    text = re.sub(r"\bAIza[0-9A-Za-z\-_]{30,45}\b", "[REDACTED_GCP_KEY]", text)
    # OpenAI / Anthropic style keys
    text = re.sub(r"\bsk-[A-Za-z0-9\-_]{20,}\b", "[REDACTED_API_KEY]", text)
    # Bearer headers
    text = re.sub(r"(?i)\bBearer\s+[A-Za-z0-9\-_.~+/]+=*", "Bearer [REDACTED_TOKEN]", text)
    # Private Keys
    text = re.sub(
        r"-----BEGIN [A-Z ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+ PRIVATE KEY-----",
        "[REDACTED_PRIVATE_KEY]",
        text,
    )
    # Local auth token
    if DEVBOT_AUTH_TOKEN and len(DEVBOT_AUTH_TOKEN) > 6:
        text = text.replace(DEVBOT_AUTH_TOKEN, "[REDACTED_AUTH_TOKEN]")
    if extra_secrets:
        for secret in extra_secrets:
            if secret and len(secret) > 6:
                text = text.replace(secret, "[REDACTED_SECRET]")
    return text


# realpath (not abspath) so symlinks inside a repo can't escape the workspace boundary
def resolve_safe_path(rel_path: str, base_repo: str) -> str:
    """
    Enforce strict path traversal & symlink escape prevention using os.path.realpath
    and os.path.commonpath verification.
    """
    if not rel_path or "\x00" in rel_path:
        raise PermissionError("Invalid empty or null-byte path.")

    base_real = os.path.realpath(os.path.expanduser(base_repo))
    norm_rel = rel_path.strip().lstrip("/")
    candidate = os.path.join(base_real, norm_rel)
    target_real = os.path.realpath(candidate)

    try:
        common = os.path.commonpath([base_real, target_real])
    except ValueError as exc:
        raise PermissionError(f"Access denied: Path '{rel_path}' is invalid.") from exc

    if common != base_real:
        raise PermissionError(
            f"Access denied: Path '{rel_path}' escapes workspace repository."
        )
    return target_real


def check_shell_safety(cmd: str) -> Optional[str]:
    """Return an error message if the command matches a destructive host pattern."""
    for pattern in DANGEROUS_SHELL_PATTERNS:
        if pattern.search(cmd):
            return "Blocked potentially destructive shell command."
    return None


# Reject stale auth_date so a leaked Telegram initData payload can't be replayed later
def verify_telegram_init_data(
    init_data: str,
    bot_token: Optional[str] = None,
    allowed_user_id: Optional[int] = None,
    max_age_seconds: int = INIT_DATA_MAX_AGE_SECONDS,
) -> dict:
    """
    Validate Telegram Mini App initData using HMAC-SHA256 signature verification
    and auth_date freshness check to prevent replay attacks.
    """
    token = bot_token if bot_token is not None else get_secret_env("TELEGRAM_BOT_TOKEN")
    allowed_uid = (
        allowed_user_id
        if allowed_user_id is not None
        else int(os.environ.get("ALLOWED_USER_ID", "0") or "0")
    )
    if not token or not init_data:
        return {"valid": False, "error": "Missing token or initData"}

    try:
        parsed = urllib.parse.parse_qsl(init_data, keep_blank_values=True)
        data_dict = dict(parsed)
        received_hash = data_dict.pop("hash", "")
        if not received_hash:
            return {"valid": False, "error": "Hash missing from initData"}

        # Check auth_date replay window when present
        auth_date_raw = data_dict.get("auth_date")
        if auth_date_raw is not None:
            try:
                auth_ts = int(auth_date_raw)
            except ValueError:
                return {"valid": False, "error": "Invalid auth_date"}
            now = int(time.time())
            if max_age_seconds > 0 and (now - auth_ts) > max_age_seconds:
                return {"valid": False, "error": "initData expired"}
            if auth_ts > now + 300:
                return {"valid": False, "error": "initData auth_date in future"}

        data_check_string = "\n".join(
            f"{k}={v}" for k, v in sorted(data_dict.items())
        )
        secret_key = hmac.new(
            b"WebAppData", token.encode("utf-8"), hashlib.sha256
        ).digest()
        calculated_hash = hmac.new(
            secret_key, data_check_string.encode("utf-8"), hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(calculated_hash, received_hash):
            return {"valid": False, "error": "Signature mismatch"}

        user_info = {}
        if "user" in data_dict:
            try:
                user_info = json.loads(data_dict["user"])
            except Exception:
                pass

        if allowed_uid != 0 and user_info.get("id") != allowed_uid:
            return {
                "valid": False,
                "error": f"User {user_info.get('id')} not authorized",
            }

        return {"valid": True, "user": user_info}
    except Exception as e:
        return {"valid": False, "error": str(e)}


# Constant-time compare prevents timing attacks against DEVBOT_AUTH_TOKEN
def verify_auth_token(token: str) -> bool:
    """Validate Bearer / access token using constant-time comparison."""
    if not token:
        return False
    return hmac.compare_digest(token.strip(), DEVBOT_AUTH_TOKEN)


# ----------------- Single-Use Short-Lived WebSocket Tickets -----------------
# Prevents exposing long-lived DEVBOT_AUTH_TOKEN or Telegram initData in WS URLs.
_ws_tickets: dict[str, tuple[float, dict]] = {}
WS_TICKET_TTL_SECONDS = 30.0


# Single-use 30s ticket keeps DEVBOT_AUTH_TOKEN out of WS URLs and proxy logs
def create_ws_ticket(auth_context: dict) -> str:
    """Mint a cryptographically random, single-use 30-second WebSocket ticket."""
    now = time.monotonic()
    # Prune expired tickets
    expired = [k for k, (exp, _) in _ws_tickets.items() if exp <= now]
    for k in expired:
        _ws_tickets.pop(k, None)

    ticket = secrets.token_urlsafe(32)
    _ws_tickets[ticket] = (now + WS_TICKET_TTL_SECONDS, auth_context)
    return ticket


def consume_ws_ticket(ticket: Optional[str]) -> Optional[dict]:
    """Validate and immediately burn a single-use WebSocket ticket."""
    if not ticket:
        return None
    entry = _ws_tickets.pop(ticket.strip(), None)
    if not entry:
        return None
    expires_at, auth_ctx = entry
    if time.monotonic() > expires_at:
        return None
    return auth_ctx


def get_allowed_origins() -> list[str]:
    """Build strict CORS origin allowlist from WEB_APP_URL + local dev origins."""
    raw = os.environ.get("ALLOWED_ORIGINS", "").strip()
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    web_app_url = os.environ.get("WEB_APP_URL", "").strip()
    if web_app_url:
        parsed = urllib.parse.urlparse(web_app_url)
        if parsed.scheme and parsed.netloc:
            origin = f"{parsed.scheme}://{parsed.netloc}"
            if origin not in origins:
                origins.append(origin)
    for local in (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8080",
        "http://127.0.0.1:8080",
    ):
        if local not in origins:
            origins.append(local)
    return origins

