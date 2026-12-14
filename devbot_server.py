"""
RemoteAI IDE FastAPI Backend Server
Serves REST APIs, WebSocket PTY terminal (/ws/pty), live EventBus (/ws/events),
and the built React + Vite + Tailwind frontend.
"""
import os
import time
from typing import Optional
from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    Body,
    Header,
    Depends,
    Security,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

import devbot
from backend.security import (
    DEVBOT_AUTH_TOKEN,
    verify_auth_token,
    verify_telegram_init_data,
    get_allowed_origins,
    create_ws_ticket,
    consume_ws_ticket,
)
from backend.store import store, discover_workspaces, WORKSPACES_ROOT, APP_DIR
from backend.files import (
    get_git_status_map,
    get_git_ignored_paths,
    get_file_tree as build_file_tree,
    read_repo_file,
    save_repo_file,
    create_repo_entry,
    rename_repo_entry,
    delete_repo_entry,
    search_repo_files,
)
from backend.ws import event_bus, run_pty_websocket

SERVER_START_TIME = time.time()

app = FastAPI(title="RemoteAI IDE Server", version="3.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["ETag"],
)

security_bearer = HTTPBearer(auto_error=False)


# ----------------- Auth Helpers -----------------
def _authenticate_credentials(
    bearer: Optional[str] = None,
    x_devbot_token: Optional[str] = None,
    x_telegram_init_data: Optional[str] = None,
    token: Optional[str] = None,
    init_data: Optional[str] = None,
) -> Optional[dict]:
    tg_data = x_telegram_init_data or init_data
    if tg_data:
        res = verify_telegram_init_data(tg_data)
        if res.get("valid"):
            return {"type": "telegram", "user": res.get("user")}

    submitted_token = bearer or x_devbot_token or token
    if submitted_token and verify_auth_token(submitted_token):
        return {"type": "bearer", "token": submitted_token}

    return None


async def require_auth(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security_bearer),
    x_devbot_token: Optional[str] = Header(None),
    x_telegram_init_data: Optional[str] = Header(None),
    token: Optional[str] = Query(None),
    init_data: Optional[str] = Query(None),
):
    auth = _authenticate_credentials(
        bearer=credentials.credentials if credentials else None,
        x_devbot_token=x_devbot_token,
        x_telegram_init_data=x_telegram_init_data,
        token=token,
        init_data=init_data,
    )
    if auth:
        return auth
    raise HTTPException(
        status_code=401,
        detail="Unauthorized: Valid Bearer token or Telegram WebApp initData required.",
    )


# ----------------- Public Health & Auth Endpoints -----------------
@app.get("/api/health")
async def health_check():
    return {
        "status": "ok",
        "version": "3.0.0",
        "uptime_seconds": int(time.time() - SERVER_START_TIME),
        "ws_clients": event_bus.active_connections,
    }


@app.get("/api/auth/status")
async def auth_status(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security_bearer),
    x_devbot_token: Optional[str] = Header(None),
    x_telegram_init_data: Optional[str] = Header(None),
    token: Optional[str] = Query(None),
    init_data: Optional[str] = Query(None),
):
    auth = _authenticate_credentials(
        bearer=credentials.credentials if credentials else None,
        x_devbot_token=x_devbot_token,
        x_telegram_init_data=x_telegram_init_data,
        token=token,
        init_data=init_data,
    )
    if auth:
        return {"authenticated": True, "auth_type": auth["type"]}
    return {"authenticated": False, "auth_type": None}


@app.post("/api/auth/login")
async def login(payload: dict = Body(...)):
    candidate = payload.get("token", "").strip()
    if verify_auth_token(candidate):
        return {"status": "authenticated", "token": candidate}
    raise HTTPException(status_code=401, detail="Invalid DevBot access token")


@app.post("/api/auth/ws-ticket")
async def issue_ws_ticket(auth: dict = Depends(require_auth)):
    """Mint a single-use 30-second ticket for WebSocket upgrades (avoids token in URL)."""
    return {"ticket": create_ws_ticket(auth), "expires_in": 30}


# ----------------- Protected Status & Observability Endpoints -----------------
@app.get("/api/status")
async def get_status(auth: dict = Depends(require_auth)):
    cur = store.get_session()
    git_info = await devbot.get_git_info(cur["repo"])
    return {
        "active_session": cur["name"],
        "repo": cur["repo"],
        "model": cur["model"],
        "harness": cur.get("harness", "aider"),
        "branch": git_info.get("branch", "main"),
        "head_sha": git_info.get("sha", ""),
        "head_message": git_info.get("message", ""),
        "status": "online",
    }


@app.get("/api/metrics")
async def get_metrics(auth: dict = Depends(require_auth)):
    metrics = store.get_metrics()
    metrics["uptime_seconds"] = int(time.time() - SERVER_START_TIME)
    metrics["ws_clients"] = event_bus.active_connections
    return metrics


@app.get("/api/usage")
async def get_usage(
    limit: int = Query(10, ge=1, le=50),
    session: Optional[str] = Query(None),
    auth: dict = Depends(require_auth),
):
    return store.get_usage_summary(limit=limit, session_name=session)


# ----------------- File Explorer, ETag Caching & Search -----------------
@app.get("/api/files/tree")
async def get_file_tree(auth: dict = Depends(require_auth)):
    cur = store.get_session()
    git_map = await get_git_status_map(cur["repo"])
    raw_tree = build_file_tree(cur["repo"], git_status=git_map)
    ignored = await get_git_ignored_paths(cur["repo"], [f["path"] for f in raw_tree])
    if ignored:
        for f in raw_tree:
            if f["path"] in ignored:
                f["ignored"] = True
    return {"files": raw_tree, "repo": cur["repo"], "git_status": git_map}


# Return 304 with empty body when client ETag matches to save mobile bandwidth
@app.get("/api/files/read")
async def read_file(
    request: Request,
    response: Response,
    path: str = Query(..., description="Relative path to file"),
    auth: dict = Depends(require_auth),
):
    cur = store.get_session()
    try:
        data = read_repo_file(path, cur["repo"])
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except FileNotFoundError as fnf:
        raise HTTPException(status_code=404, detail=str(fnf))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    etag = data["etag"]
    if_none_match = request.headers.get("if-none-match")
    if if_none_match and if_none_match.strip() == etag:
        return Response(status_code=304, headers={"ETag": etag})

    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-cache"
    return data


@app.post("/api/files/save")
async def save_file(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    rel_path = payload.get("path")
    content = payload.get("content", "")
    if not rel_path:
        raise HTTPException(status_code=400, detail="Missing file path")
    cur = store.get_session()
    try:
        res = save_repo_file(rel_path, content, cur["repo"], cur["name"])
        await event_bus.broadcast("file_saved", {"path": rel_path, "session": cur["name"]})
        return res
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/files/create")
async def create_file_or_dir(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    rel_path = payload.get("path", "").strip()
    is_dir = bool(payload.get("is_dir", False))
    if not rel_path:
        raise HTTPException(status_code=400, detail="Missing path")
    cur = store.get_session()
    try:
        res = create_repo_entry(rel_path, cur["repo"], is_dir, cur["name"])
        await event_bus.broadcast("files_changed", {"session": cur["name"]})
        return res
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except FileExistsError as fe:
        raise HTTPException(status_code=409, detail=str(fe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/files/rename")
async def rename_file_or_dir(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    old_path = payload.get("old_path", "").strip()
    new_path = payload.get("new_path", "").strip()
    if not old_path or not new_path:
        raise HTTPException(status_code=400, detail="Both old_path and new_path required")
    cur = store.get_session()
    try:
        res = rename_repo_entry(old_path, new_path, cur["repo"], cur["name"])
        await event_bus.broadcast("files_changed", {"session": cur["name"]})
        return res
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except FileNotFoundError as fnf:
        raise HTTPException(status_code=404, detail=str(fnf))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/files/delete")
async def delete_file_or_dir(
    path: str = Query(...),
    auth: dict = Depends(require_auth),
):
    cur = store.get_session()
    try:
        res = delete_repo_entry(path, cur["repo"], cur["name"])
        await event_bus.broadcast("files_changed", {"session": cur["name"]})
        return res
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except FileNotFoundError as fnf:
        raise HTTPException(status_code=404, detail=str(fnf))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/files/search")
async def search_files(
    q: str = Query(..., min_length=1),
    regex: bool = Query(False),
    case_sensitive: bool = Query(False),
    auth: dict = Depends(require_auth),
):
    cur = store.get_session()
    results = await search_repo_files(
        cur["repo"], query=q, regex=regex, case_sensitive=case_sensitive
    )
    return {"query": q, "results": results}


# ----------------- Shell, Agent, Git & Sessions -----------------
@app.post("/api/sh")
async def run_shell(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    cmd = payload.get("cmd", "").strip()
    if not cmd:
        raise HTTPException(status_code=400, detail="No command provided")
    # Keep raw ANSI for web clients; Telegram strips ANSI in devbot.py
    res = await devbot.execute_shell_cmd(cmd, preserve_ansi=True, surface="web")
    return res


@app.post("/api/aider")
async def run_aider(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    prompt = payload.get("prompt", "").strip()
    surface = payload.get("surface", "desktop")
    if not prompt:
        raise HTTPException(status_code=400, detail="No prompt provided")
    active_session = store.get_active_session_name()
    await event_bus.broadcast(
        "agent_started", {"session": active_session, "prompt": prompt[:120]}
    )

    async def on_chunk(chunk: str):
        await event_bus.broadcast(
            "agent_chunk", {"session": active_session, "chunk": chunk}
        )

    harnessed = await devbot.execute_harnessed_aider(
        active_session, prompt, surface=surface, on_chunk=on_chunk
    )
    await event_bus.broadcast(
        "agent_completed",
        {
            "session": active_session,
            "status": harnessed.get("status"),
            "files_changed": len(harnessed.get("diff_info", {}).get("files", [])),
        },
    )
    return harnessed


@app.get("/api/diff")
async def get_diff(
    file: Optional[str] = Query(None),
    scope: str = Query("working", description="working (uncommitted) or commit (HEAD~1..HEAD)"),
    auth: dict = Depends(require_auth),
):
    cur = store.get_session()
    diff_info = await devbot.get_git_diff_numstat(cur["repo"], scope=scope)
    if file:
        # Also return original HEAD content & current content for Monaco DiffEditor
        code_orig, orig_content = await devbot.run_git_cmd(
            ["show", f"HEAD:{file}"], cur["repo"]
        )
        try:
            cur_content = read_repo_file(file, cur["repo"])["content"]
        except Exception:
            cur_content = ""
        diff_info["selected_file"] = {
            "path": file,
            "original": orig_content if code_orig == 0 else "",
            "modified": cur_content,
        }
    return diff_info


@app.post("/api/revert")
async def revert_change(auth: dict = Depends(require_auth)):
    active_session = store.get_active_session_name()
    res = await devbot.rollback_last_change(active_session)
    await event_bus.broadcast("files_changed", {"session": active_session})
    return res


@app.get("/api/workspaces")
async def list_workspaces(auth: dict = Depends(require_auth)):
    """Discover editable target repositories inside REMOTEAI_WORKSPACES_ROOT (~/codes)."""
    return {
        "root": WORKSPACES_ROOT,
        "app_dir": APP_DIR,
        "workspaces": discover_workspaces(),
    }


@app.get("/api/sessions")
async def list_sessions(auth: dict = Depends(require_auth)):
    return store.get_all_sessions()


@app.post("/api/sessions/switch")
async def switch_session(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    name = payload.get("name")
    if not name:
        raise HTTPException(status_code=400, detail="Missing session name")
    active = store.set_active_session(name)
    await event_bus.broadcast("session_switched", {"active": active})
    return {"status": "switched", "active": active}


@app.post("/api/sessions/new")
async def create_new_session(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    name = payload.get("name")
    repo = payload.get("repo")
    model = payload.get("model", devbot.DEFAULT_MODEL)
    harness = payload.get("harness", "aider")
    if not name or not repo:
        raise HTTPException(status_code=400, detail="Name and repo path required")
    try:
        res = store.create_session(name, repo, model, harness)
        await event_bus.broadcast("session_switched", {"active": name})
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/sessions/model")
async def update_model(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    model = payload.get("model")
    name = payload.get("name")
    if not model:
        raise HTTPException(status_code=400, detail="Model required")
    res = store.update_session_model(name, model)
    await event_bus.broadcast("session_updated", res)
    return res


@app.post("/api/sessions/harness")
async def update_harness(payload: dict = Body(...), auth: dict = Depends(require_auth)):
    harness = payload.get("harness")
    name = payload.get("name")
    if not harness:
        raise HTTPException(status_code=400, detail="Harness required")
    res = store.update_session_harness(name, harness)
    await event_bus.broadcast("session_updated", res)
    return res


@app.get("/api/logs")
async def view_logs(action: str = Query("tail"), auth: dict = Depends(require_auth)):
    log_str = devbot.read_log_file(action)
    return {"action": action, "logs": log_str}


# ----------------- WebSocket Endpoints -----------------
@app.websocket("/ws/events")
async def ws_events(
    ws: WebSocket,
    ticket: Optional[str] = Query(None),
):
    if not consume_ws_ticket(ticket):
        await ws.close(code=4401)
        return
    await event_bus.connect(ws)
    try:
        while True:
            # Keepalive ping/pong
            await ws.receive_text()
    except WebSocketDisconnect:
        await event_bus.disconnect(ws)
    except Exception:
        await event_bus.disconnect(ws)


@app.websocket("/ws/pty")
async def ws_pty(
    ws: WebSocket,
    ticket: Optional[str] = Query(None),
):
    if not consume_ws_ticket(ticket):
        await ws.close(code=4401)
        return
    cur = store.get_session()
    await run_pty_websocket(ws, cwd=cur["repo"])


# ----------------- Static Web App Serving -----------------
FRONTEND_DIST = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "frontend", "dist"
)
LEGACY_WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
WEB_DIR = FRONTEND_DIST if os.path.isdir(FRONTEND_DIST) else LEGACY_WEB_DIR
os.makedirs(WEB_DIR, exist_ok=True)


# Serve SPA index.html on /desktop and /mobile so direct URL refreshes don't 404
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
    print(f"RemoteAI IDE Server starting (Auth Token: {DEVBOT_AUTH_TOKEN[:6]}...)")
    uvicorn.run(app, host=host, port=port)
