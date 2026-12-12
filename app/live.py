"""Live listening: laptop mic -> Analyzer -> frames for the browser.

Nothing is written to disk unless the record button is on.
"""
from __future__ import annotations

import json
import queue
import struct
import threading
import time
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
        self.capture = None
        self.sr = 48000.0
        self.analyzer: Analyzer | None = None
        self.blocks: queue.Queue = queue.Queue(maxsize=400)
        self.worker: threading.Thread | None = None
        self.running = False
        self.listeners: list = []   # callables(bytes)
        self.recorder: Recorder | None = None
        self.rec_lock = threading.Lock()
        self.gate_db = -58.0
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
    def start(self, device=None):
        """Open the mic on a capture thread of its own that owns the stream for
        its whole life and reads it in blocking mode. On Windows this is more
        dependable than a callback stream opened from a web request thread."""
        import sounddevice as sd
        self.stop()
        info = sd.query_devices(device, "input")
        self.device = device
        self.blocks_in = 0
        rates = list(dict.fromkeys([float(info["default_samplerate"] or 48000.0), 48000.0, 44100.0]))
        opened = threading.Event()
        result: dict = {}
        self.running = True
        self.capture = threading.Thread(target=self._capture, args=(sd, device, rates, opened, result), daemon=True)
        self.capture.start()
        if not opened.wait(8.0) or "error" in result:
            self.running = False
            raise RuntimeError(f"{info['name']} would not open. {result.get('error', 'It did not respond.')}")
        self.sr = result["sr"]
        self.analyzer = Analyzer(self.sr, self.gate_db)
        self.worker = threading.Thread(target=self._run, daemon=True)
        self.worker.start()
        print(f"  Listening on {info['name']} at {int(self.sr)} Hz", flush=True)
        return {"sr": self.sr, "device": info["name"]}

    def _capture(self, sd, device, rates, opened, result):
        errors = []
        stream = None
        # some Windows drivers refuse their own "default" rate; try the usual ones too
        for rate in rates:
            try:
                stream = sd.InputStream(device=device, channels=1, samplerate=rate, blocksize=HOP, dtype="float32")
                stream.start()
                result["sr"] = rate
                break
            except Exception as e:
                errors.append(f"{int(rate)} Hz: {e}")
                stream = None
        if stream is None:
            result["error"] = "; ".join(errors)
            opened.set()
            return
        opened.set()
        try:
            while self.running:
                data, _overflowed = stream.read(HOP)
                self._callback(data, HOP, None, None)
        except Exception:
            self._report()
            print("  The mic stopped delivering audio. Press Stop and Start listening again.", flush=True)
        finally:
            try:
                stream.stop()
                stream.close()
            except Exception:
                pass

    def stop(self):
        self.running = False
        cap = getattr(self, "capture", None)
        if cap is not None:
            cap.join(timeout=2)
            self.capture = None
        self.stop_recording()
        if self.worker is not None:
            self.worker.join(timeout=1)
            self.worker = None

    def _callback(self, indata, frames, time_info, status):
        self.blocks_in += 1
        try:
            self.blocks.put_nowait(indata[:, 0].copy())
        except queue.Full:
            self.dropped += 1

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
