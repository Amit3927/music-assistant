"""Live listening: laptop mic -> Analyzer -> frames for the browser.

Nothing is written to disk unless the record button is on.
"""
from __future__ import annotations

import json
import queue
import struct
import threading
import time
from collections import deque
from datetime import datetime
from pathlib import Path

import numpy as np

from .dsp import HOP, Analyzer


def _clean(v):
    # JSON has no NaN or infinity, and the browser rejects a message containing them
    if isinstance(v, float):
        return v if np.isfinite(v) else 0.0
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, np.generic):
        return _clean(v.item())
    return v


def encode_frame(frame: dict, source: str = "you") -> bytes:
    """Binary message: 4-byte header length, JSON header, then the spectrum bytes."""
    head = {k: _clean(v) for k, v in frame.items() if k != "spec"}
    head["src"] = source
    hb = json.dumps(head, separators=(",", ":"), allow_nan=False).encode()
    return struct.pack("<I", len(hb)) + hb + frame["spec"].tobytes()


class Recorder:
    def __init__(self, folder: Path, sr: float):
        import soundfile as sf
        self.folder = folder
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
        self.stem = stamp
        self.wav_path = folder / f"{stamp}.wav"
        self.file = sf.SoundFile(str(self.wav_path), "w", samplerate=int(sr), channels=1, subtype="PCM_24")
        self.events = {"started": stamp, "sr": sr, "hop": HOP, "pitch": [], "onsets": []}
        self.t0 = None

    def write(self, block: np.ndarray):
        self.file.write(block)

    def note(self, frame: dict):
        if self.t0 is None:
            self.t0 = frame["t"]
        t = round(frame["t"] - self.t0, 3)
        if frame["f0"] > 0:
            self.events["pitch"].append([t, frame["f0"], frame["conf"]])
        if frame["onset"]:
            self.events["onsets"].append([round(frame["onset"]["t"] - self.t0, 3), frame["onset"]["voice"]])

    def close(self) -> str:
        self.file.close()
        (self.folder / f"{self.stem}.json").write_text(json.dumps(self.events))
        return self.wav_path.name


class LiveEngine:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.proc = None
        self.op_lock = threading.RLock()
        self.channels = 1
        self.health = ""
        self.restarts = 0
        self.device_info = None
        self._chan_peak = None
        self._sec_peak = None
        self.chan_db: list = []
        self.chosen = 0
        self.mode = ""
        self.blocks_per_s = 0
        self.had_signal = False
        self.dead_secs = 0
        self.tried_devices: set = set()
        self.sr = 48000.0
        self.analyzer: Analyzer | None = None
        self.blocks: queue.Queue = queue.Queue(maxsize=400)
        self.worker: threading.Thread | None = None
        self.running = False
        self.listeners: list = []   # callables(bytes)
        self.recorder: Recorder | None = None
        self.rec_lock = threading.Lock()
        self.gate_db = -58.0
        # the last minutes of frames, for the pattern analyser (memory only)
        self.history: deque = deque(maxlen=int(48000 / HOP * 600))
        self.hist_lock = threading.Lock()
        # the last few minutes of raw audio, so the map can keep a clip of what you just played
        self.audio: deque = deque()
        self.audio_n = 0
        self.audio_keep_s = 180.0
        self.audio_lock = threading.Lock()
        self.device = None
        self._calib: list | None = None
        self.dropped = 0
        self.blocks_in = 0
        self.errors = 0
        self._seen_errors: set = set()

    # ---- devices ----
    @staticmethod
    def devices() -> list[dict]:
        import sounddevice as sd
        out = []
        default_in = sd.default.device[0] if sd.default.device else None
        hostapis = sd.query_hostapis()
        for i, d in enumerate(sd.query_devices()):
            api = hostapis[d["hostapi"]]["name"]
            if d["max_input_channels"] > 0 and "WDM-KS" not in api:  # WDM-KS tends to hang
                out.append({
                    "id": i,
                    "name": d["name"],
                    "api": api,
                    "sr": d["default_samplerate"],
                    "default": i == default_in,
                })
        return out

    # ---- start / stop ----
    # What we learned on a Windows laptop with an Intel Smart Sound mic array:
    # - callback streams work; DirectSound *blocking* reads return endless
    #   empty blocks or hang, so blocking reads are never used;
    # - of the 4 channels only two carry sound, and averaging them cancels low
    #   notes, so the loudest single channel is used;
    # - an input can go digitally silent after the first burst, and switching
    #   inputs can crash the process holding the stream. So the stream lives in
    #   a helper process (app/capture.py): a crash only ends the helper, and a
    #   watchdog restarts it or moves to the same mic via another audio system.
    def start(self, device=None):
        import sounddevice as sd
        with self.op_lock:
            self._stop_locked()
            info = sd.query_devices(device, "input")
            self.device = device
            self.device_info = info
            self.blocks_in = 0
            self.restarts = 0
            self.dead_secs = 0
            self.tried_devices = set()
            opened = self._spawn(device)
            self.analyzer = Analyzer(self.sr, self.gate_db)
            self.clear_history()
            self.running = True
            self.worker = threading.Thread(target=self._run, daemon=True)
            self.worker.start()
            self.health = "ok"
            self.watchdog = threading.Thread(target=self._watch, args=(sd,), daemon=True)
            self.watchdog.start()
            print(f"  Listening on {opened['name']} at {int(self.sr)} Hz, {self.channels} channel(s), {self.mode} mode", flush=True)
            return {"sr": self.sr, "device": opened["name"], "channels": self.channels}

    def _spawn(self, device):
        """Start a capture helper and wait for its header line."""
        import subprocess
        import sys
        root = Path(__file__).resolve().parent.parent
        flags = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW
        proc = subprocess.Popen([sys.executable, "-m", "app.capture", "default" if device is None else str(device)],
                                cwd=str(root), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=None, creationflags=flags)
        result: dict = {}
        got = threading.Event()

        def read_header():
            try:
                result.update(json.loads(proc.stdout.readline().decode() or '{"error": "helper exited"}'))
            except Exception as e:
                result["error"] = f"helper sent nothing readable ({e})"
            got.set()
        threading.Thread(target=read_header, daemon=True).start()
        if not got.wait(10) or "error" in result:
            self._kill(proc)
            raise RuntimeError(result.get("error", "The mic did not respond within 10 s."))
        if self.analyzer is not None and abs(result["sr"] - self.sr) > 1:
            self.analyzer = Analyzer(result["sr"], self.gate_db)
        self.sr, self.channels = float(result["sr"]), int(result["channels"])
        self.mode = result.get("mode", "shared")
        self.proc = proc
        self.reader = threading.Thread(target=self._read_helper, args=(proc,), daemon=True)
        self.reader.start()
        return result

    def _read_helper(self, proc):
        from .capture import BLOCK_BYTES, LEVELS
        f = proc.stdout
        while True:
            buf = f.read(BLOCK_BYTES)
            if not buf or len(buf) < BLOCK_BYTES:
                break
            arr = np.frombuffer(buf, dtype=np.float32)
            self._on_block(arr[:LEVELS][: self.channels], arr[LEVELS:])
        if proc is self.proc and self.running:
            code = proc.poll()
            self.health = f"the mic helper stopped (exit code {code})"
            print(f"  {self.health}", flush=True)

    @staticmethod
    def _kill(proc):
        if proc is None:
            return
        try:
            proc.stdin.close()
        except Exception:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=2)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    def _watch(self, sd):
        """Once a second: is the mic delivering about the right number of
        blocks with real sound? If not, restart the helper; after that, move to
        the same mic through another Windows audio system."""
        last = self.blocks_in
        bad = 0
        while self.running:
            time.sleep(1.0)
            if not self.running:
                break
            n, last = self.blocks_in - last, self.blocks_in
            self.blocks_per_s = n
            sp = self._sec_peak
            self.chan_db = [round(float(20 * np.log10(v + 1e-12)), 1) for v in sp] if sp is not None else []
            if sp is not None:
                sp[:] = 0
            expected = self.sr / HOP
            loud = max(self.chan_db) if self.chan_db else -240.0
            # every channel at the -96 dB floor while blocks still arrive means
            # the driver has muted the stream
            dead = n >= expected * 0.5 and loud < -92
            self.dead_secs = self.dead_secs + 1 if dead else 0
            helper_gone = self.proc is None or self.proc.poll() is not None
            if n < expected * 0.5 or n > expected * 1.6:
                bad += 1
            else:
                bad = 0
                if not dead:
                    self.health = "ok"
            reason = None
            if helper_gone:
                reason = "the mic helper stopped"
            elif bad >= 2:
                reason = f"mic delivered {n} blocks/s (expected {expected:.0f})"
            elif self.dead_secs >= 4:
                reason = "mic went digitally silent (all channels at the floor)"
            if not reason:
                continue
            with self.op_lock:
                if not self.running:
                    break
                self.restarts += 1
                self.dead_secs = 0
                bad = 0
                target = self._sibling(sd) if self.restarts >= 2 else None
                if target is not None:
                    self.device = target
                    self.device_info = sd.query_devices(target, "input")
                    api = sd.query_hostapis()[self.device_info["hostapi"]]["name"]
                    self.health = f"{reason}; switched to input {target} [{api}]"
                else:
                    self.health = f"{reason}; restarting it"
                print(f"  {self.health}", flush=True)
                old, self.proc = self.proc, None
                self._kill(old)
                try:
                    self._spawn(self.device)
                except Exception as e:
                    self.health = f"couldn't reopen the mic: {e}"
                    print(f"  {self.health}", flush=True)
                last = self.blocks_in

    def _sibling(self, sd):
        """The same physical mic through the next Windows audio system, MME first."""
        try:
            apis = sd.query_hostapis()
            name = (self.device_info or {}).get("name", "")[:24]
            cur = self.device if self.device is not None else sd.default.device[0]
            tried = self.tried_devices
            tried.add(cur)
            order = {"MME": 0, "Windows WASAPI": 1, "Windows DirectSound": 2}
            cands = []
            for i, d in enumerate(sd.query_devices()):
                api = apis[d["hostapi"]]["name"]
                if d["max_input_channels"] > 0 and i not in tried and "WDM-KS" not in api and d["name"][:24] == name:
                    cands.append((order.get(api, 9), i))
            if not cands:
                return None
            pick = sorted(cands)[0][1]
            tried.add(pick)
            return pick
        except Exception:
            return None

    def stop(self):
        with self.op_lock:
            self._stop_locked()

    def _stop_locked(self):
        self.running = False
        old, self.proc = self.proc, None
        self._kill(old)
        self.stop_recording()
        for name in ("worker", "watchdog"):
            th = getattr(self, name, None)
            if th is not None and th is not threading.current_thread():
                th.join(timeout=1.5)
            setattr(self, name, None)

    def _on_block(self, levels: np.ndarray, block: np.ndarray):
        self.blocks_in += 1
        sp = self._sec_peak
        if sp is None or len(sp) != len(levels):
            sp = self._sec_peak = np.zeros(len(levels))
        np.maximum(sp, levels, out=sp)
        self.chosen = int(np.argmax(sp)) if len(sp) else 0
        try:
            self.blocks.put_nowait(np.array(block, dtype=np.float32))
        except queue.Full:
            self.dropped += 1

    def _callback(self, indata, frames, time_info, status):
        """In-process feed (tests): first channel, with its level."""
        lv = np.sqrt(np.mean(indata ** 2, axis=0))
        self._on_block(lv, indata[:, 0])

    def _run(self):
        pending = np.zeros(0, dtype=np.float32)
        while self.running:
            try:
                block = self.blocks.get(timeout=0.2)
            except queue.Empty:
                continue
            with self.rec_lock:
                if self.recorder is not None:
                    self.recorder.write(block)
            self._keep_audio(block)
            pending = np.concatenate([pending, block])
            while len(pending) >= HOP:
                hop, pending = pending[:HOP], pending[HOP:]
                try:
                    frame = self.analyzer.process(hop)
                    if self._calib is not None:
                        self._calib.append(frame["rms"])
                    with self.rec_lock:
                        if self.recorder is not None:
                            self.recorder.note(frame)
                    with self.hist_lock:
                        self.history.append((frame["t"], frame["spec"], frame["f0"], frame["conf"], frame["rms"]))
                    msg = encode_frame(frame, "you")
                except Exception:
                    # never let one bad frame stop listening; report each kind of error once
                    self._report()
                    continue
                for fn in list(self.listeners):
                    try:
                        fn(msg)
                    except Exception:
                        self._report()

    def _report(self):
        import traceback
        self.errors += 1
        tb = traceback.format_exc()
        key = tb.strip().splitlines()[-1]
        if key not in self._seen_errors:
            self._seen_errors.add(key)
            print("\n  Engine error (listening continues):\n" + tb, flush=True)

    def recent(self, seconds: float) -> dict | None:
        """The last `seconds` of live frames as arrays, for the pattern analyser."""
        with self.hist_lock:
            if not self.history:
                return None
            fps = self.sr / HOP
            n = min(len(self.history), int(seconds * fps))
            rows = list(self.history)[-n:]
        # the clock restarts when the mic is reopened: keep only the latest run
        for i in range(len(rows) - 1, 0, -1):
            if rows[i][0] < rows[i - 1][0]:
                rows = rows[i:]
                break
        return {
            "t0": float(rows[0][0]), "fps": fps,
            "spec": np.stack([r[1] for r in rows]),
            "f0": np.array([r[2] for r in rows], np.float32),
            "conf": np.array([r[3] for r in rows], np.float32),
            "rms": np.array([r[4] for r in rows], np.float32),
        }

    def _keep_audio(self, block: np.ndarray):
        with self.audio_lock:
            self.audio.append(block)
            self.audio_n += len(block)
            keep = int(self.sr * self.audio_keep_s)
            while self.audio and self.audio_n - len(self.audio[0]) >= keep:
                self.audio_n -= len(self.audio.popleft())

    def recent_audio(self, seconds: float) -> np.ndarray | None:
        """The last `seconds` of mono audio at self.sr (at most audio_keep_s)."""
        with self.audio_lock:
            if not self.audio:
                return None
            x = np.concatenate(list(self.audio))
        n = int(max(0.2, min(self.audio_keep_s, seconds)) * self.sr)
        return x[-n:]

    def clear_history(self):
        with self.hist_lock:
            self.history.clear()
        with self.audio_lock:
            self.audio.clear()
            self.audio_n = 0

    # ---- gate ----
    def set_gate(self, db: float):
        self.gate_db = float(db)
        if self.analyzer:
            self.analyzer.gate_db = self.gate_db

    def calibrate(self, seconds: float = 1.5) -> float:
        """Listen to the room for a moment and set the gate just above it."""
        if not self.running:
            raise RuntimeError("Start listening first")
        self._calib = []
        time.sleep(seconds)
        vals, self._calib = self._calib, None
        if not vals:
            raise RuntimeError("No audio arrived from the mic")
        floor = float(np.percentile(vals, 80))
        self.set_gate(floor + 8.0)
        return self.gate_db

    # ---- recording ----
    def start_recording(self) -> str:
        if not self.running:
            raise RuntimeError("Start listening first")
        with self.rec_lock:
            if self.recorder is None:
                self.recorder = Recorder(self.data_dir / "sessions", self.sr)
            return self.recorder.wav_path.name

    def stop_recording(self) -> str | None:
        with self.rec_lock:
            if self.recorder is None:
                return None
            name = self.recorder.close()
            self.recorder = None
            return name
