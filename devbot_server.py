import os
import sys
import asyncio
from typing import Optional
from fastapi import FastAPI, HTTPException, Query, Body, Header, Depends, Security
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

import devbot

app = FastAPI(title="Pocket IDE DevBot Server", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

security_bearer = HTTPBearer(auto_error=False)

# ----------------- Auth Dependency -----------------
async def require_auth(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security_bearer),
    x_devbot_token: Optional[str] = Header(None),
    x_telegram_init_data: Optional[str] = Header(None),
    token: Optional[str] = Query(None),
    init_data: Optional[str] = Query(None)
):
    """
    Authenticate request via either:
    1. Telegram Mini App initData HMAC-SHA256 signature
    2. Bearer token matching DEVBOT_AUTH_TOKEN
    """
    # 1. Check Telegram initData
    tg_data = x_telegram_init_data or init_data
    if tg_data:
        res = devbot.verify_telegram_init_data(tg_data)
        if res.get("valid"):
            return {"type": "telegram", "user": res.get("user")}
    
    # 2. Check Bearer Token or header
    submitted_token = None
    if credentials:
        submitted_token = credentials.credentials
    elif x_devbot_token:
        submitted_token = x_devbot_token
    elif token:
        submitted_token = token
        
    if submitted_token and devbot.verify_auth_token(submitted_token):
        return {"type": "bearer", "token": submitted_token}
    
    # If no credentials matched
    raise HTTPException(
        status_code=401,
        detail="Unauthorized: Valid Bearer token or Telegram WebApp initData required."
    )

# ----------------- Public Auth Endpoints -----------------
@app.get("/api/auth/status")
async def auth_status(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security_bearer),
    x_devbot_token: Optional[str] = Header(None),
    x_telegram_init_data: Optional[str] = Header(None),
    token: Optional[str] = Query(None),
    init_data: Optional[str] = Query(None)
):
    """Check if current client has valid authentication without throwing 401."""
    try:
        user = await require_auth(credentials, x_devbot_token, x_telegram_init_data, token, init_data)
        return {"authenticated": True, "auth_type": user["type"]}
    except HTTPException:
        return {"authenticated": False, "auth_type": None}

@app.post("/api/auth/login")
async def login(payload: dict = Body(...)):
    """Exchange auth token to verify sign-in for Desktop Web IDE."""
    candidate = payload.get("token", "").strip()
    if devbot.verify_auth_token(candidate):
        return {"status": "authenticated", "token": candidate}
    raise HTTPException(status_code=401, detail="Invalid DevBot access token")

# ----------------- Protected API Endpoints -----------------
@app.get("/api/status")
async def get_status(auth: dict = Depends(require_auth)):
    cur = devbot.get_session()
    git_info = await devbot.get_git_info(cur["repo"])
    return {
        "active_session": devbot.get_active_session_name(),
        "repo": cur["repo"],
        "model": cur["model"],
        "branch": git_info.get("branch", "main"),
        "head_sha": git_info.get("sha", ""),
        "status": "online"
    }

@app.get("/api/files/tree")
async def get_file_tree(auth: dict = Depends(require_auth)):
    tree = devbot.get_file_tree()
    return {"files": tree}

@app.get("/api/files/read")
async def read_file(path: str = Query(..., description="Relative path to file"), auth: dict = Depends(require_auth)):
    try:
        return devbot.read_repo_file(path)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=404, detail=str(e))

@app.post("/api/files/save")
async def save_file(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    rel_path = payload.get("path")
    content = payload.get("content", "")
    if not rel_path:
        raise HTTPException(status_code=400, detail="Missing file path")
    try:
        return devbot.save_repo_file(rel_path, content)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/sh")
async def run_shell(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    cmd = payload.get("cmd", "").strip()
    if not cmd:
        raise HTTPException(status_code=400, detail="No command provided")
    res = await devbot.execute_shell_cmd(cmd)
    return res

@app.post("/api/aider")
async def run_aider(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    prompt = payload.get("prompt", "").strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="No prompt provided")
    active_session = devbot.get_active_session_name()
    harnessed = await devbot.execute_harnessed_aider(active_session, prompt)
    return harnessed

@app.get("/api/diff")
async def get_diff(auth: dict = Depends(require_auth)):
    cur = devbot.get_session()
    return await devbot.get_git_diff_numstat(cur["repo"])

@app.post("/api/revert")
async def revert_change(auth: dict = Depends(require_auth)):
    active_session = devbot.get_active_session_name()
    res = await devbot.rollback_last_change(active_session)
    return res

@app.get("/api/sessions")
async def list_sessions(auth: dict = Depends(require_auth)):
    return devbot.get_all_sessions()

@app.post("/api/sessions/switch")
async def switch_session(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    name = payload.get("name")
    if not name:
        raise HTTPException(status_code=400, detail="Missing session name")
    active = devbot.set_active_session_name(name)
    return {"status": "switched", "active": active}

@app.post("/api/sessions/new")
async def create_new_session(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    name = payload.get("name")
    repo = payload.get("repo")
    model = payload.get("model", devbot.DEFAULT_MODEL)
    if not name or not repo:
        raise HTTPException(status_code=400, detail="Name and repo path required")
    try:
        return devbot.create_session(name, repo, model)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/sessions/model")
async def update_model(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    model = payload.get("model")
    name = payload.get("name", devbot.get_active_session_name())
    if not model:
        raise HTTPException(status_code=400, detail="Model required")
    return devbot.update_session_model(name, model)

@app.get("/api/logs")
async def view_logs(action: str = Query("tail"), auth: dict = Depends(require_auth)):
    log_str = devbot.read_log_file(action)
    return {"action": action, "logs": log_str}

# ----------------- Static Web App Serving -----------------
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend", "dist")
LEGACY_WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
WEB_DIR = FRONTEND_DIST if os.path.isdir(FRONTEND_DIST) else LEGACY_WEB_DIR
os.makedirs(WEB_DIR, exist_ok=True)

@app.get("/")
@app.get("/desktop")
@app.get("/mobile")
async def serve_index():
    index_path = os.path.join(WEB_DIR, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return JSONResponse({"status": "devbot running"}, status_code=200)

app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="static")

if __name__ == "__main__":
    host = os.environ.get("DEVBOT_HOST", "0.0.0.0")
    port = int(os.environ.get("DEVBOT_PORT", "8080"))
    print(f" DevBot Server starting with Auth Token: {devbot.DEVBOT_AUTH_TOKEN[:6]}...")
    uvicorn.run(app, host=host, port=port)
