"""Local server. Listens on 127.0.0.1 only, so nothing leaves the laptop."""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import threading
import webbrowser
from pathlib import Path

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import stems
from .dsp import HOP, NBANDS, N_HARM, band_centers, DB_CEIL, DB_FLOOR
from .feedback import Feedback
from .library import Library
from .knowledge import MapStore
from .live import LiveEngine
from .map_api import Timings, make_router, setup_logging, log

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DATA = Path(os.environ.get("MUSIC_ASSISTANT_DATA", ROOT / "data"))
DATA.mkdir(parents=True, exist_ok=True)

VERSION = "2026-12-19 build 29"
app = FastAPI(title="Music Assistant")


timings = Timings()
setup_logging(DATA)


@app.middleware("http")
async def no_stale_pages(request, call_next):
    # The page's scripts must always match the engine. Browsers otherwise keep
    # old copies of the JavaScript after an update, even across reloads.
    import time as _t
    t0 = _t.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        log.exception("server error on %s %s", request.method, request.url.path)
        raise
    if request.url.path.startswith("/api/"):
        ms = (_t.perf_counter() - t0) * 1000
        timings.add(request.method, request.url.path, ms, response.status_code)
        if response.status_code >= 500 or ms > 2000:
            log.warning("%s %s took %.0f ms (status %s)", request.method, request.url.path, ms, response.status_code)
    if not request.url.path.startswith("/api/library/"):
        response.headers["Cache-Control"] = "no-store"
    return response
engine = LiveEngine(DATA)
library = Library(DATA / "library")
feedback = Feedback(DATA / "feedback")
mapstore = MapStore(DATA / "map")
app.include_router(make_router(mapstore, engine, timings, DATA))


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


# ---- hands-on stem isolation (app/isolate.py) ----
_ws_lock = threading.Lock()
_ws_cache: dict = {}


def _song_folder(sid: str) -> Path:
    try:
        library.get(sid)
    except KeyError:
        raise HTTPException(404, "Not found")
    return library.root / sid


def _workspace(sid: str):
    from . import isolate
    folder = _song_folder(sid)
    with _ws_lock:
        ws = _ws_cache.get(sid)
        if ws is None:
            _ws_cache.clear()          # one song in memory at a time
            print(f"  Preparing song {sid} for stem editing...", flush=True)
            try:
                ws = isolate.Workspace(folder)
            except RuntimeError as e:
                raise HTTPException(400, str(e))
            _ws_cache[sid] = ws
        return ws


class IsoOps(BaseModel):
    ops: list


class IsoPreview(BaseModel):
    ops: list
    stem: str
    t0: float
    t1: float
    which: str = "after"      # after | before | difference


class IsoUse(BaseModel):
    set: str                  # edit | split


@app.get("/api/library/{sid}/isolate")
def iso_get(sid: str):
    from . import isolate
    folder = _song_folder(sid)
    meta = library.get(sid)
    st = isolate.edit_state(folder)
    if st.get("state") == "working" and not _iso_jobs.get(sid):
        st = {**st, "state": "error", "message": "Applying stopped part way (the app was closed?). Press apply again."}
    return {"ops": isolate.load_ops(folder), "stems": [t for t in meta.get("tracks", []) if t != "mix"],
            "duration": meta.get("duration"), "sr": meta.get("sr"), "stem_set": meta.get("stem_set", "split"),
            "edit": st, "lossless_split": all((folder / "stems" / f"{t}.flac").exists() for t in meta.get("tracks", []) if t != "mix")}


@app.put("/api/library/{sid}/isolate")
def iso_save(sid: str, req: IsoOps):
    from . import isolate
    folder = _song_folder(sid)
    meta = library.get(sid)
    stems_ = [t for t in meta.get("tracks", []) if t != "mix"]
    ops = isolate.clean_ops(req.ops, stems_)
    isolate.save_ops(folder, ops)
    return {"ops": ops}


@app.post("/api/library/{sid}/isolate/preview")
def iso_preview(sid: str, req: IsoPreview):
    import io
    import numpy as np
    import soundfile as sf
    from fastapi.responses import Response
    from . import isolate
    ws = _workspace(sid)
    if req.stem not in ws.stems:
        raise HTTPException(400, "Unknown stem")
    t0 = max(0.0, req.t0)
    t1 = min(ws.duration, max(req.t1, t0 + 0.2), t0 + 90)
    a, b = int(t0 * ws.sr), int(t1 * ws.sr)
    before = ws.src[req.stem][a:b]
    if req.which == "before":
        y = before
    else:
        after = isolate.render(ws, isolate.clean_ops(req.ops, ws.stems), a, b)[req.stem]
        y = after - before if req.which == "difference" else after
    buf = io.BytesIO()
    sf.write(buf, np.asarray(y, np.float32), ws.sr, format="WAV", subtype="FLOAT")
    return Response(buf.getvalue(), media_type="audio/wav", headers={"Cache-Control": "no-store"})


_iso_jobs: dict = {}


@app.post("/api/library/{sid}/isolate/apply")
def iso_apply(sid: str, req: IsoOps):
    import subprocess
    import sys
    from . import isolate
    folder = _song_folder(sid)
    if _iso_jobs.get(sid):
        raise HTTPException(409, "Already applying edits to this song.")
    meta = library.get(sid)
    isolate.save_ops(folder, isolate.clean_ops(req.ops, [t for t in meta.get("tracks", []) if t != "mix"]))
    isolate._set_state(folder, state="working", message="Starting", progress=0.0)
    _iso_jobs[sid] = True

    def run():
        try:
            flags = 0x08000000 if os.name == "nt" else 0
            proc = subprocess.run([sys.executable, "-m", "app.isolate", str(library.root), sid],
                                  cwd=str(ROOT), creationflags=flags)
            if isolate.edit_state(folder).get("state") == "working":
                isolate._set_state(folder, state="error", message=f"The stem editor stopped (exit code {proc.returncode}).")
        finally:
            _iso_jobs.pop(sid, None)
    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


@app.post("/api/library/{sid}/isolate/use")
def iso_use(sid: str, req: IsoUse):
    folder = _song_folder(sid)
    if req.set == "edit" and not (folder / "edit").exists():
        raise HTTPException(400, "There are no applied edits yet.")
    library._update(sid, stem_set="edit" if req.set == "edit" else "split")
    return {"stem_set": library.get(sid)["stem_set"]}


@app.get("/api/library/{sid}/isolate/file/{which}/{name}")
def iso_file(sid: str, which: str, name: str):
    """Analysis files of the machine split or of the applied edits, whichever is in use."""
    import re as _re
    folder = _song_folder(sid)
    if which not in ("split", "edit") or not _re.fullmatch(r"[A-Za-z0-9_\-]+\.(spec|json)", name):
        raise HTTPException(404, "Not found")
    p = folder / "edit" / name if which == "edit" else folder / name
    if which == "edit" and not p.exists():
        p = folder / name          # a stem the edits didn't change
    if not p.exists():
        raise HTTPException(404, "Not found")
    return FileResponse(p)


@app.get("/api/library/{sid}/isolate/export")
def iso_export(sid: str, stem: str, set: str = "edit", t0: float | None = None, t1: float | None = None):
    """A stem (or the mix) as a 24-bit WAV at the song's own sample rate,
    optionally cut to [t0, t1]. Saved in the song's exports folder too."""
    import re as _re
    import soundfile as sf
    from . import isolate
    folder = _song_folder(sid)
    meta = library.get(sid)
    if stem != "mix" and stem not in meta.get("tracks", []):
        raise HTTPException(400, "Unknown stem")
    edited = folder / "edit" / f"{stem}.flac"
    if stem != "mix" and set == "edit" and edited.exists():
        data, sr = sf.read(str(edited), dtype="float32", always_2d=True)
    else:
        ws = _workspace(sid)
        data, sr = (ws.mix if stem == "mix" else ws.src[stem]), ws.sr
    a = 0 if t0 is None else max(0, int(t0 * sr))
    b = len(data) if t1 is None else min(len(data), int(t1 * sr))
    if b <= a:
        raise HTTPException(400, "Empty time range")
    out_dir = folder / "exports"
    out_dir.mkdir(exist_ok=True)
    title = _re.sub(r"[^\w\- ]+", "", meta.get("title", "song"))[:60].strip() or "song"
    span = "" if t0 is None and t1 is None else f" {a / sr:.1f}s-{b / sr:.1f}s"
    which = "" if stem == "mix" else (" edited" if set == "edit" and edited.exists() else " split")
    path = out_dir / f"{title} - {stem}{which}{span}.wav"
    isolate.write_wav24(path, data[a:b], sr)
    print(f"  Exported {path}", flush=True)
    return FileResponse(path, filename=path.name, media_type="audio/wav")


# ---- pattern analyser (app/pattern.py) ----
class PatternUser(BaseModel):
    marks: list = []
    fixes: list = []
    cycle: dict | None = None


def _dump(m: BaseModel) -> dict:
    return m.model_dump() if hasattr(m, "model_dump") else m.dict()


@app.get("/api/library/{sid}/pattern")
def pattern_song(sid: str):
    from . import pattern
    folder = _song_folder(sid)
    meta = library.get(sid)
    if meta.get("state") != "ready":
        raise HTTPException(400, "The song is still being prepared.")
    try:
        return pattern.analyse_song(folder, meta)
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(500, f"Couldn't work out the pattern: {e}")


@app.get("/api/library/{sid}/guitarmap")
def guitarmap_song(sid: str, track: str | None = None, sa: int | None = None):
    from . import guitarmap
    folder = _song_folder(sid)
    meta = library.get(sid)
    if meta.get("state") != "ready":
        raise HTTPException(400, "The song is still being prepared.")
    try:
        return guitarmap.analyse_song(folder, meta, track, sa)
    except KeyError:
        raise HTTPException(404, "That track isn't in this song.")
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(500, f"Couldn't map the guitar: {e}")


@app.get("/api/library/{sid}/pattern/user")
def pattern_user_get(sid: str):
    from . import pattern
    return pattern.load_user(_song_folder(sid))


@app.put("/api/library/{sid}/pattern/user")
def pattern_user_put(sid: str, req: PatternUser):
    from . import pattern
    return pattern.save_user(_song_folder(sid), _dump(req))


@app.get("/api/pattern/live")
def pattern_live(seconds: float = 180.0):
    from . import pattern
    rec = engine.recent(max(10.0, min(600.0, seconds)))
    if rec is None or len(rec["rms"]) < rec["fps"] * 4:
        return {"empty": True}
    return pattern.analyse_live(rec)


@app.post("/api/pattern/live/clear")
def pattern_live_clear():
    engine.clear_history()
    return {"ok": True}


def _live_folder() -> Path:
    p = DATA / "pattern"
    p.mkdir(parents=True, exist_ok=True)
    return p


@app.get("/api/pattern/live/user")
def pattern_live_user_get():
    from . import pattern
    return pattern.load_user(_live_folder())


@app.put("/api/pattern/live/user")
def pattern_live_user_put(req: PatternUser):
    from . import pattern
    return pattern.save_user(_live_folder(), _dump(req))


# ---- dashboard layouts (build 27): which screens, where and how big; kept in the data folder ----
def _layout_file() -> Path:
    return DATA / "ui" / "layout.json"


@app.get("/api/ui/layout")
def ui_layout_get():
    p = _layout_file()
    if not p.exists():
        return {}
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


@app.post("/api/ui/layout")
def ui_layout_put(body: dict = Body(...)):
    lays = body.get("lays")
    if not isinstance(lays, dict) or len(lays) > 50:
        raise HTTPException(400, "lays must be a dict of at most 50 layouts")
    clean = {}
    for name, items in lays.items():
        if not isinstance(name, str) or not isinstance(items, list):
            continue
        rows = []
        for i in items[:20]:
            try:
                rows.append([str(i[0])[:20], max(1, min(12, int(i[1]))), max(1, min(24, int(i[2])))])
            except (TypeError, ValueError, IndexError):
                continue
        clean[name[:30]] = rows
    out = {"lays": clean, "cur": str(body.get("cur", "Play"))[:30]}
    p = _layout_file()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(p)
    return out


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
