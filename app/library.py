"""Reference songs: import, split into stems, analyse each track offline.

Everything lives under data/library/<id>/ on this machine:
  original.<ext>   the file you loaded
  mix.ogg          browser-playable copy
  stems/*.ogg      separated stems (when Demucs is installed)
  <track>.spec     log-frequency spectrogram, NBANDS bytes per frame
  <track>.ot       overtones, 32 bytes per frame
  <track>.chroma   pitch-class energy + bass note, 13 bytes per frame
  <track>.json     pitch, loudness, onsets per frame
  meta.json        status and track list
"""
from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
import traceback
import uuid
from pathlib import Path

import numpy as np

from . import stems
from .dsp import HOP, NBANDS, Analyzer, pack_overtones, suggest_sa

ANALYSIS_SR = 44100


COMPRESSED = {".mp3", ".m4a", ".aac", ".mp4", ".wma", ".opus", ".webm", ".mkv", ".mov", ".audio"}


def find_ffmpeg() -> str | None:
    """System ffmpeg, else the one bundled with the imageio-ffmpeg package."""
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _ffmpeg_decode(ffmpeg: str, path: Path) -> tuple[np.ndarray, int]:
    import soundfile as sf
    tmp = path.with_suffix(".decoded.wav")
    flags = 0x08000000 if os.name == "nt" else 0   # no console window
    r = subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", str(path), "-vn", "-ac", "2", str(tmp)],
                       capture_output=True, text=True, creationflags=flags)
    if r.returncode != 0 or not tmp.exists():
        raise RuntimeError(f"ffmpeg could not read the file: {(r.stderr or '').strip()[-300:]}")
    data, sr = sf.read(str(tmp), dtype="float32", always_2d=True)
    tmp.unlink(missing_ok=True)
    return data, int(sr)


def _read_big_stack(path: Path):
    """soundfile.read on a thread with a large stack. libsndfile's MP3 decoder
    needs more stack than a Windows thread gets by default (crash 0xC00000FD)."""
    import soundfile as sf
    box = {}

    def run():
        try:
            box["v"] = sf.read(str(path), dtype="float32", always_2d=True)
        except BaseException as e:
            box["e"] = e
    old = threading.stack_size()
    threading.stack_size(256 * 1024 * 1024)
    try:
        t = threading.Thread(target=run, daemon=True)
        t.start()
    finally:
        threading.stack_size(old)
    t.join()
    if "e" in box:
        raise box["e"]
    data, sr = box["v"]
    return data, int(sr)


def write_ogg(path: Path, data: np.ndarray, sr: int, block: int = 32768):
    """Write OGG Vorbis in small blocks. One big write makes libsndfile's
    Vorbis encoder overflow the stack on Windows (crash 0xC00000FD) for
    anything longer than a short clip."""
    import soundfile as sf
    data = np.ascontiguousarray(data, dtype=np.float32)
    ch = 1 if data.ndim == 1 else data.shape[1]
    with sf.SoundFile(str(path), "w", samplerate=int(sr), channels=ch, format="OGG", subtype="VORBIS") as f:
        for i in range(0, len(data), block):
            f.write(data[i:i + block])


def load_audio(path: Path) -> tuple[np.ndarray, int]:
    """Returns float32 (samples, channels) and the sample rate.

    MP3 and other compressed files go through ffmpeg when it is there: some
    MP3s crash the decoder inside libsndfile, taking the whole process down.
    """
    ffmpeg = find_ffmpeg()
    compressed = path.suffix.lower() in COMPRESSED
    print(f"  Decoding {path.name} with {'ffmpeg' if ffmpeg and compressed else 'libsndfile'}", flush=True)
    if ffmpeg and compressed:
        return _ffmpeg_decode(ffmpeg, path)
    try:
        return _read_big_stack(path)
    except Exception as first:
        if not ffmpeg:
            raise RuntimeError(
                f"Couldn't read {path.suffix} directly ({first}). Run "
                ".venv\\Scripts\\python.exe -m pip install -r requirements.txt to add the ffmpeg decoder, "
                "or use WAV or FLAC.") from first
        return _ffmpeg_decode(ffmpeg, path)


def to_mono_44k(audio: np.ndarray, sr: int) -> np.ndarray:
    from scipy.signal import resample_poly
    mono = audio.mean(axis=1) if audio.ndim == 2 else audio
    if sr != ANALYSIS_SR:
        g = np.gcd(sr, ANALYSIS_SR)
        mono = resample_poly(mono, ANALYSIS_SR // g, sr // g)
    return mono.astype(np.float32)


def analyse_track(mono: np.ndarray, folder: Path, name: str,
                  progress=None) -> dict:
    an = Analyzer(ANALYSIS_SR, gate_db=-60.0)
    n = len(mono) // HOP
    spec = np.zeros((n, NBANDS), dtype=np.uint8)
    ot = np.zeros((n, 32), dtype=np.uint8)
    chroma = np.zeros((n, 13), dtype=np.uint8)   # 12 pitch classes, then bass (255 = none)
    f0 = np.zeros(n, dtype=np.float32)
    conf = np.zeros(n, dtype=np.float32)
    rms = np.zeros(n, dtype=np.float32)
    onsets = []
    for i in range(n):
        fr = an.process(mono[i * HOP:(i + 1) * HOP])
        spec[i] = fr["spec"]
        ot[i] = pack_overtones(fr["ot"])
        if fr["chroma"]:
            chroma[i, :12] = np.round(np.array(fr["chroma"]) * 255).astype(np.uint8)
        chroma[i, 12] = 255 if fr["bass"] is None else fr["bass"]
        f0[i] = fr["f0"]
        conf[i] = fr["conf"]
        rms[i] = fr["rms"]
        if fr["onset"]:
            onsets.append([fr["onset"]["t"], fr["onset"]["voice"], fr["onset"]["strength"]])
        if progress and i % 500 == 0:
            progress(i / max(1, n))
    spec.tofile(folder / f"{name}.spec")
    ot.tofile(folder / f"{name}.ot")
    chroma.tofile(folder / f"{name}.chroma")
    w = np.clip((rms + 60) / 40, 0, 1) * conf
    sa = suggest_sa(f0, w)
    info = {
        "frames": n,
        "f0": [round(float(v), 1) for v in f0],
        "conf": [round(float(v), 2) for v in conf],
        "rms": [round(float(v), 1) for v in rms],
        "onsets": onsets,
        "sa": sa,
    }
    (folder / f"{name}.json").write_text(json.dumps(info, separators=(",", ":")))
    return {"frames": n, "sa": sa}


class Library:
    def __init__(self, root: Path, start_worker: bool = True):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.jobs: queue.Queue = queue.Queue()
        self.lock = threading.Lock()
        if not start_worker:
            return
        threading.Thread(target=self._worker, daemon=True).start()
        # anything left half-done from a previous run gets picked up again
        for meta in self.list():
            if meta.get("state") not in ("ready", "error"):
                self.jobs.put(meta["id"])

    # ---- metadata ----
    def _meta_path(self, sid: str) -> Path:
        if not re.fullmatch(r"[0-9a-f]{12}", sid):
            raise KeyError(sid)
        return self.root / sid / "meta.json"

    def get(self, sid: str) -> dict:
        p = self._meta_path(sid)
        # the importer process may be replacing the file this instant (Windows
        # refuses to swap a file another process is reading), so retry briefly
        for attempt in range(20):
            if not p.exists():
                raise KeyError(sid)
            try:
                return json.loads(p.read_text())
            except (OSError, ValueError):
                if attempt == 19:
                    raise
                time.sleep(0.05)

    def _save(self, meta: dict):
        with self.lock:
            p = self._meta_path(meta["id"])
            tmp = p.with_suffix(f".{os.getpid()}.tmp")
            tmp.write_text(json.dumps(meta, indent=1))
            for attempt in range(40):
                try:
                    tmp.replace(p)
                    return
                except PermissionError:
                    if attempt == 39:
                        raise
                    time.sleep(0.05)

    def _update(self, sid: str, **kw):
        meta = self.get(sid)
        meta.update(kw)
        self._save(meta)

    def list(self) -> list[dict]:
        out = []
        for d in sorted(self.root.iterdir(), reverse=True):
            m = d / "meta.json"
            if m.exists():
                try:
                    out.append(self.get(d.name))
                except Exception:
                    pass
        out.sort(key=lambda m: m.get("created", 0), reverse=True)
        return out

    def file_path(self, sid: str, name: str) -> Path:
        self._meta_path(sid)
        if not re.fullmatch(r"[A-Za-z0-9_\-]+\.(ogg|spec|ot|chroma|json)", name):
            raise KeyError(name)
        folder = self.root / sid
        places = [folder / name, folder / "stems" / name]
        if name.split(".")[0] != "mix":
            try:
                if self.get(sid).get("stem_set") == "edit":
                    # stems you corrected by hand (app/isolate.py) come first
                    places.insert(0, folder / "edit" / name)
            except Exception:
                pass
        for p in places:
            if p.exists():
                return p
        raise KeyError(name)

    def delete(self, sid: str):
        self._meta_path(sid)
        shutil.rmtree(self.root / sid, ignore_errors=True)

    # ---- import ----
    def add(self, filename: str, fileobj, want_stems: bool = True) -> dict:
        sid = uuid.uuid4().hex[:12]
        folder = self.root / sid
        folder.mkdir(parents=True)
        suffix = Path(filename).suffix.lower() or ".audio"
        if not re.fullmatch(r"\.[a-z0-9]{1,5}", suffix):
            suffix = ".audio"
        with open(folder / f"original{suffix}", "wb") as f:
            shutil.copyfileobj(fileobj, f)
        meta = {
            "id": sid,
            "title": Path(filename).stem[:120],
            "original": f"original{suffix}",
            "created": time.time(),
            "state": "queued",
            "progress": 0.0,
            "message": "Waiting",
            "want_stems": bool(want_stems and stems.available()),
            "tracks": [],
        }
        self._save(meta)
        self.jobs.put(sid)
        return meta

    # ---- processing ----
    def _worker(self):
        # Each song is imported by its own helper process: a crash in an audio
        # decoder or in Demucs then ends only the helper, never the app.
        import sys
        root_dir = Path(__file__).resolve().parent.parent
        while True:
            sid = self.jobs.get()
            try:
                print(f"  Importing song {sid}...", flush=True)
                flags = 0x08000000 if os.name == "nt" else 0
                proc = subprocess.run([sys.executable, "-m", "app.importer", str(self.root), sid],
                                      cwd=str(root_dir), creationflags=flags)
                meta = self.get(sid)
                if meta.get("state") not in ("ready", "error"):
                    code = proc.returncode
                    crash = code in (3221225477, -1073741819, 3221225725, -1073741571, -11, 139)
                    why = "a decoder crashed" if crash else f"exit code {code}"
                    msg = f"The importer stopped while: {meta.get('message', '?')} ({why})."
                    if meta.get("state") == "loading" and not find_ffmpeg():
                        msg += (" The MP3 decoder is missing: close the app, run "
                                ".venv\\Scripts\\python.exe -m pip install -r requirements.txt, start it again and reload the song.")
                    print(f"  {msg}", flush=True)
                    self._update(sid, state="error", message=msg)
                else:
                    print(f"  Song {sid}: {meta.get('state')} - {meta.get('message')}", flush=True)
            except KeyError:
                pass   # deleted while queued
            except Exception as e:
                traceback.print_exc()
                try:
                    self._update(sid, state="error", message=str(e)[:400])
                except Exception:
                    pass

    def _process(self, sid: str):
        meta = self.get(sid)
        folder = self.root / sid
        # one honest status line: the stage, what it is doing and how long it has been at it,
        # refreshed every 2 s so a slow step never looks frozen
        st = {"stage": "Reading the file", "detail": "", "t0": time.time(), "p": 0.0, "done": False}

        def stage(name, detail="", state=None, progress=None):
            st.update(stage=name, detail=detail, t0=time.time())
            if progress is not None:
                st["p"] = progress
            print(f"  [{sid}] {name}{(' - ' + detail) if detail else ''}", flush=True)
            beat(state)

        def beat(state=None):
            el = int(time.time() - st["t0"])
            msg = st["stage"] + (f": {st['detail']}" if st["detail"] else "") + f" ({el // 60}:{el % 60:02d})"
            kw = {"message": msg, "progress": round(st["p"], 3)}
            if state:
                kw["state"] = state
            try:
                self._update(sid, **kw)
            except Exception:
                pass

        def heartbeat():
            while not st["done"]:
                time.sleep(2)
                if not st["done"]:
                    beat()
        threading.Thread(target=heartbeat, daemon=True).start()
        try:
            self._steps(sid, meta, folder, stage, st)
        finally:
            st["done"] = True

    def _steps(self, sid, meta, folder, stage, st):
        stage("Reading the file", state="loading", progress=0.0)
        audio, sr = load_audio(folder / meta["original"])
        duration = len(audio) / sr
        import soundfile as sf
        mix = audio[:, :2]
        peak = float(np.abs(mix).max()) or 1.0
        stage("Saving the mix", f"{int(duration // 60)}:{int(duration % 60):02d} long")
        write_ogg(folder / "mix.ogg", mix / max(1.0, peak), sr)
        self._update(sid, duration=round(duration, 2), sr=sr)

        tracks = ["mix"]
        if meta.get("want_stems"):
            t0 = [time.time()]

            def status(name, detail=""):
                t0[0] = time.time()
                stage(name, detail, state="separating", progress=0.0)

            def prog(p, detail=""):
                el = time.time() - t0[0]
                eta = el / p - el if p > 0.02 else None
                st["p"] = p
                st["detail"] = f"{round(p * 100)}%" + (f", about {int(eta // 60)}m {int(eta % 60):02d}s left" if eta else "") + (f", {detail}" if detail else "")

            paths = stems.separate(audio, sr, folder / "stems", progress=prog, status=status)
            tracks += list(paths.keys())

        stage("Analysing", state="analysing", progress=0.0)
        results = {}
        for i, name in enumerate(tracks):
            if name == "mix":
                mono = to_mono_44k(audio, sr)
            else:
                data, ssr = sf.read(str(folder / "stems" / f"{name}.ogg"), dtype="float32", always_2d=True)
                mono = to_mono_44k(data, ssr)
            stage("Analysing", f"{name} ({i + 1}/{len(tracks)})")
            results[name] = analyse_track(
                mono, folder, name,
                progress=lambda p, i=i: st.update(p=(i + p) / len(tracks)))
        # the pattern (beats, cycles, kit) too, so opening the song later is quick
        stage("Working out the pattern", state="analysing", progress=1.0)
        try:
            from . import pattern
            m = self.get(sid)
            m.update(tracks=tracks, analysis={"sr": ANALYSIS_SR, "hop": HOP, "bands": NBANDS})
            pattern.analyse_song(folder, m)
        except Exception:
            traceback.print_exc()           # the song still opens; the pattern is worked out on first look
        st["done"] = True
        self._update(sid, state="ready", progress=1.0, message="Ready", tracks=tracks,
                     analysis={"sr": ANALYSIS_SR, "hop": HOP, "bands": NBANDS},
                     sa={k: v["sa"]["pc"] for k, v in results.items()})
