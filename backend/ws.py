"""
Real-time WebSocket services:
1. EventBus (/ws/events): Broadcasts cross-surface workspace events (agent streaming,
   file saves, git diffs, session switches).
2. PTYTerminalSession (/ws/pty): True interactive Linux PTY streamed to xterm.js.
"""
import os
import pty
import json
import fcntl
import struct
import signal
import termios
import asyncio
from typing import Any, Optional
from fastapi import WebSocket, WebSocketDisconnect


class EventBus:
    """In-memory pub/sub manager for connected WebSocket IDE clients."""

    def __init__(self):
        self._clients: set[WebSocket] = set()
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket):
        await ws.accept()
        async with self._lock:
            self._clients.add(ws)

    async def disconnect(self, ws: WebSocket):
        async with self._lock:
            self._clients.discard(ws)

    async def broadcast(self, event_type: str, payload: dict[str, Any]):
        message = json.dumps({"type": event_type, "payload": payload})
        async with self._lock:
            clients = list(self._clients)
        stale: list[WebSocket] = []
        for ws in clients:
            try:
                await ws.send_text(message)
            except Exception:
                stale.append(ws)
        if stale:
            async with self._lock:
                for ws in stale:
                    self._clients.discard(ws)

    @property
    def active_connections(self) -> int:
        return len(self._clients)


event_bus = EventBus()


def _set_pty_winsize(fd: int, rows: int, cols: int):
    rows = max(4, min(rows, 200))
    cols = max(10, min(cols, 400))
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


# openpty + setsid gives xterm.js a real interactive shell (Ctrl+C, colors, resize)
async def run_pty_websocket(ws: WebSocket, cwd: str):
    """
    Spawn a real bash/sh login shell inside a Linux PTY and bridge stdin/stdout/resize
    over WebSocket for xterm.js.
    """
    await ws.accept()
    shell = os.environ.get("SHELL", "/bin/bash")
    if not os.path.exists(shell):
        shell = "/bin/sh"

    master_fd, slave_fd = pty.openpty()
    _set_pty_winsize(master_fd, 24, 100)

    env = os.environ.copy()
    env.setdefault("TERM", "xterm-256color")
    env.setdefault("COLORTERM", "truecolor")

    proc = await asyncio.create_subprocess_exec(
        shell,
        "-i",
        cwd=cwd if os.path.isdir(cwd) else os.path.expanduser("~"),
        stdin=slave_fd,
        stdout=slave_fd,
        stderr=slave_fd,
        env=env,
        preexec_fn=os.setsid,
    )
    os.close(slave_fd)

    loop = asyncio.get_running_loop()
    read_queue: asyncio.Queue[Optional[bytes]] = asyncio.Queue()

    def _on_pty_readable():
        try:
            data = os.read(master_fd, 4096)
            if data:
                read_queue.put_nowait(data)
            else:
                read_queue.put_nowait(None)
        except OSError:
            read_queue.put_nowait(None)

    loop.add_reader(master_fd, _on_pty_readable)

    async def _pty_to_ws():
        try:
            while True:
                chunk = await read_queue.get()
                if chunk is None:
                    break
                await ws.send_text(
                    json.dumps(
                        {
                            "type": "output",
                            "data": chunk.decode("utf-8", errors="replace"),
                        }
                    )
                )
        except Exception:
            pass

    async def _ws_to_pty():
        try:
            while True:
                raw = await ws.receive_text()
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    os.write(master_fd, raw.encode("utf-8"))
                    continue

                mtype = msg.get("type")
                if mtype == "input":
                    data = msg.get("data", "")
                    if data:
                        os.write(master_fd, data.encode("utf-8"))
                elif mtype == "resize":
                    rows = int(msg.get("rows", 24))
                    cols = int(msg.get("cols", 100))
                    _set_pty_winsize(master_fd, rows, cols)
        except WebSocketDisconnect:
            pass
        except Exception:
            pass

    reader_task = asyncio.create_task(_pty_to_ws())
    writer_task = asyncio.create_task(_ws_to_pty())

    try:
        done, pending = await asyncio.wait(
            {reader_task, writer_task}, return_when=asyncio.FIRST_COMPLETED
        )
        for task in pending:
            task.cancel()
    finally:
        try:
            loop.remove_reader(master_fd)
        except Exception:
            pass
        try:
            os.close(master_fd)
        except OSError:
            pass
        if proc.returncode is None:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except Exception:
                try:
                    proc.terminate()
                except Exception:
                    pass
            try:
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
