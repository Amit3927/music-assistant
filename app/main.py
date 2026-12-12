"""Local server. Listens on 127.0.0.1 only, so nothing leaves the laptop."""
from __future__ import annotations

import argparse
import asyncio
import os
import threading
import webbrowser
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import stems
from .dsp import HOP, NBANDS, N_HARM, band_centers, DB_CEIL, DB_FLOOR
from .feedback import Feedback
from .library import Library
from .live import LiveEngine

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DATA = Path(os.environ.get("MUSIC_ASSISTANT_DATA", ROOT / "data"))
DATA.mkdir(parents=True, exist_ok=True)

VERSION = "2026-12-12 build 16"
app = FastAPI(title="Music Assistant")


@app.middleware("http")
async def no_stale_pages(request, call_next):
    # The page's scripts must always match the engine. Browsers otherwise keep
    # old copies of the JavaScript after an update, even across reloads.
    response = await call_next(request)
    if not request.url.path.startswith("/api/library/"):
        response.headers["Cache-Control"] = "no-store"
    return response
engine = LiveEngine(DATA)
library = Library(DATA / "library")
feedback = Feedback(DATA / "feedback")


class StartReq(BaseModel):
    device: int | None = None


class GateReq(BaseModel):
    db: float


@app.get("/api/status")
def status():
    return {
        "version": VERSION,
        "listening": engine.running,
        "recording": engine.recorder is not None,
        "sr": engine.sr,
        "gate": engine.gate_db,
        "blocks_in": engine.blocks_in,
        "errors": engine.errors,
        "health": engine.health,
        "channels": engine.channels,
        "restarts": engine.restarts,
        "chan_db": engine.chan_db,
        "mode": engine.mode,
        "chosen": engine.chosen,
        "blocks_per_s": engine.blocks_per_s,
        "device": engine.device,
        "stems_available": stems.available(),
        "hop": HOP,
        "bands": NBANDS,
        "harmonics": N_HARM,
        "db_range": [DB_FLOOR, DB_CEIL],
        "data_dir": str(DATA),
    }


@app.get("/api/bands")
def bands(sr: float = 48000.0):
    return {"centers": [round(float(f), 2) for f in band_centers(sr)]}


@app.get("/api/devices")
def devices():
    try:
        return {"devices": LiveEngine.devices()}
    except Exception as e:
        print(f"  Couldn't list audio devices: {e}")
        raise HTTPException(500, f"Couldn't list audio devices: {e}")


@app.post("/api/listen/start")
def listen_start(req: StartReq):
    try:
        return engine.start(req.device)
    except Exception as e:
        print(f"  Couldn't open the mic: {e}")
        raise HTTPException(500, f"Couldn't open the mic: {e}")


@app.post("/api/listen/stop")
def listen_stop():
    engine.stop()
    return {"ok": True}


@app.post("/api/gate")
def gate(req: GateReq):
    engine.set_gate(req.db)
    return {"gate": engine.gate_db}


@app.post("/api/gate/calibrate")
def calibrate():
    try:
        return {"gate": engine.calibrate()}
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.post("/api/record/start")
def record_start():
    try:
        return {"file": engine.start_recording()}
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.post("/api/record/stop")
def record_stop():
    return {"file": engine.stop_recording()}


@app.get("/api/sessions")
def sessions():
    folder = DATA / "sessions"
    if not folder.exists():
        return {"sessions": []}
    return {"sessions": sorted((p.name for p in folder.glob("*.wav")), reverse=True)}


@app.get("/api/library")
def lib_list():
    from .library import find_ffmpeg
    return {"songs": library.list(), "stems_available": stems.available(), "ffmpeg": bool(find_ffmpeg())}


@app.post("/api/library")
async def lib_add(file: UploadFile = File(...), want_stems: bool = Form(True)):
    return library.add(file.filename or "song", file.file, want_stems)


@app.get("/api/library/{sid}")
def lib_get(sid: str):
    try:
        return library.get(sid)
    except KeyError:
        raise HTTPException(404, "Not found")


@app.delete("/api/library/{sid}")
def lib_delete(sid: str):
    try:
        library.delete(sid)
    except KeyError:
        raise HTTPException(404, "Not found")
    return {"ok": True}


@app.get("/api/library/{sid}/{name}")
def lib_file(sid: str, name: str):
    try:
        return FileResponse(library.file_path(sid, name))
    except KeyError:
        raise HTTPException(404, "Not found")


@app.websocket("/ws/live")
async def ws_live(ws: WebSocket):
    await ws.accept()
    loop = asyncio.get_running_loop()
    q: asyncio.Queue = asyncio.Queue(maxsize=120)

    def push(msg: bytes):
        def put():
            if q.full():
                q.get_nowait()   # drop the oldest rather than fall behind
            q.put_nowait(msg)
        loop.call_soon_threadsafe(put)

    engine.listeners.append(push)
    try:
        while True:
            msg = await q.get()
            await ws.send_bytes(msg)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        if push in engine.listeners:
            engine.listeners.remove(push)


class FeedbackReq(BaseModel):
    target: str
    note: str
    image: str | None = None


@app.get("/api/feedback")
def feedback_list():
    return {"items": feedback.items(), "path": str(feedback.folder / "requests.md"),
            "markdown": feedback.markdown()}


@app.post("/api/feedback")
def feedback_add(req: FeedbackReq):
    if not req.note.strip():
        raise HTTPException(400, "Write what you'd like changed.")
    item = feedback.add(req.target, req.note, req.image, VERSION)
    print(f"  Change request {item['id']} saved: {item['target']}", flush=True)
    return item


@app.delete("/api/feedback/{fid}")
def feedback_delete(fid: int):
    return {"removed": feedback.remove(fid)}


@app.get("/")
def index():
    return FileResponse(WEB / "index.html")


app.mount("/", StaticFiles(directory=WEB), name="web")


def _no_quickedit():
    """On Windows, clicking inside the console window starts a text selection
    that pauses the program until you press Enter or Esc. Turn that off for
    this window so a stray click can't freeze listening."""
    if os.name != "nt":
        return
    try:
        import ctypes
        k = ctypes.windll.kernel32
        h = k.GetStdHandle(-10)  # STD_INPUT_HANDLE
        mode = ctypes.c_uint32()
        if k.GetConsoleMode(h, ctypes.byref(mode)):
            ENABLE_QUICK_EDIT, ENABLE_EXTENDED_FLAGS = 0x40, 0x80
            k.SetConsoleMode(h, (mode.value & ~ENABLE_QUICK_EDIT) | ENABLE_EXTENDED_FLAGS)
    except Exception:
        pass


def main():
    import importlib.util
    import uvicorn
    if importlib.util.find_spec("websockets") is None:
        print("\n  Missing package: websockets (the live view needs it). Run:\n"
              "  .\\.venv\\Scripts\\python.exe -m pip install -r requirements.txt\n")
        raise SystemExit(1)
    ap = argparse.ArgumentParser(description="Music Assistant (local)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    url = f"http://127.0.0.1:{args.port}/"
    _no_quickedit()
    import socket
    probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    probe.settimeout(0.5)
    try:
        in_use = probe.connect_ex(("127.0.0.1", args.port)) == 0   # something is listening there
    finally:
        probe.close()
    if in_use:
        print(f"\n  Another copy of Music Assistant (or another program) is already using port {args.port}.\n"
              "  The browser would show that old copy, not this one. Close the other PowerShell window,\n"
              "  or run:  Get-Process python | Stop-Process -Force   and start again.\n")
        raise SystemExit(1)
    if not args.no_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    print(f"\n  Music Assistant ({VERSION}) is running at {url}\n  Close this window to stop it.\n")
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
