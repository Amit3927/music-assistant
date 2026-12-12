"""Live-audio diagnosis. Close the app first, then run (with your input number):

    .\\.venv\\Scripts\\python.exe -m app.diagnose 5

It runs three 10-second stages and prints one line per second, so we can see
exactly where the sound stops:

  1. MIC     raw blocks straight from the microphone
  2. ENGINE  the same blocks through the analysis
  3. SERVER  the real app engine + web server, received by a test client
             over the same WebSocket the browser uses

A "STALL" line means nothing arrived for longer than 0.25 s.
"""
from __future__ import annotations

import asyncio
import platform
import sys
import threading
import time

import numpy as np

SECONDS = 10
HOP = 1024


STEP = 2  # seconds per printed line


def line(stage, sec, count, extra=""):
    print(f"  {stage:6s} {sec:2d}s  {count / STEP:5.1f} per second  {extra}", flush=True)


class Watch:
    """Prints while a blocking read hangs, so a frozen mic is visible."""
    def __init__(self, stage):
        self.stage, self.last, self.on = stage, time.time(), True
        threading.Thread(target=self._run, daemon=True).start()
    def tick(self):
        self.last = time.time()
    def _run(self):
        while self.on:
            time.sleep(1.0)
            if self.on and time.time() - self.last > 1.0:
                print(f"  STALL  {self.stage}: still waiting, nothing for {time.time() - self.last:.0f} s", flush=True)
                if time.time() - self.last > 8:
                    print("  The microphone stopped answering. Press Ctrl+C and send a screenshot.", flush=True)
                    self.on = False


def stage_mic(sd, device, sr):
    print(f"\n1. MIC: reading the microphone directly ({SECONDS} s). Strum now.", flush=True)
    stream = sd.InputStream(device=device, channels=1, samplerate=sr, blocksize=HOP, dtype="float32")
    stream.start()
    t0 = time.time(); last = t0; per = 0; sec = 0; total = 0; worst = 0.0; overflows = 0; levels = []
    w = Watch("mic")
    try:
        while time.time() - t0 < SECONDS:
            data, overflowed = stream.read(HOP)
            w.tick()
            now = time.time()
            gap = now - last
            if gap > 0.25:
                print(f"  STALL  mic gave nothing for {gap:.2f} s (at {now - t0:.1f} s)", flush=True)
            worst = max(worst, gap); last = now
            overflows += bool(overflowed)
            per += 1; total += 1
            levels.append(float(np.sqrt(np.mean(data ** 2)) + 1e-12))
            if now - t0 >= sec + STEP:
                sec += STEP
                line("MIC", sec, per, f"level {20 * np.log10(max(levels)):6.1f} dB")
                per = 0; levels = []
    finally:
        w.on = False
        stream.stop(); stream.close()
    expected = SECONDS * sr / HOP
    print(f"  MIC result: {total} blocks (expected about {expected:.0f}), longest gap {worst:.2f} s, overflows {overflows}", flush=True)
    return total >= 0.8 * expected


def stage_engine(sd, device, sr):
    from .dsp import Analyzer
    print(f"\n2. ENGINE: microphone + analysis ({SECONDS} s).", flush=True)
    an = Analyzer(sr)
    stream = sd.InputStream(device=device, channels=1, samplerate=sr, blocksize=HOP, dtype="float32")
    stream.start()
    t0 = time.time(); per = 0; sec = 0; total = 0; times = []
    try:
        while time.time() - t0 < SECONDS:
            data, _ = stream.read(HOP)
            a = time.perf_counter()
            fr = an.process(data[:, 0])
            times.append((time.perf_counter() - a) * 1000)
            per += 1; total += 1
            if time.time() - t0 >= sec + STEP:
                sec += STEP
                line("ENGINE", sec, per, f"analysis {np.mean(times[-per:]):5.1f} ms avg, {max(times[-per:]):5.1f} ms max, pitch {fr['f0']:.0f} Hz")
                per = 0
    finally:
        stream.stop(); stream.close()
    budget = HOP / sr * 1000
    print(f"  ENGINE result: {total} frames, analysis {np.mean(times):.1f} ms avg / {max(times):.1f} ms max (must stay under {budget:.0f} ms)", flush=True)
    return np.mean(times) < budget


def stage_server(device):
    import uvicorn
    import websockets
    from . import main as appmain
    print(f"\n3. SERVER: the real engine and WebSocket, as the browser sees it ({SECONDS} s).", flush=True)
    port = 8799
    config = uvicorn.Config(appmain.app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    th = threading.Thread(target=server.run, daemon=True)
    th.start()
    for _ in range(50):
        if server.started:
            break
        time.sleep(0.1)
    info = appmain.engine.start(device)
    print(f"  engine opened {info['device']} at {int(info['sr'])} Hz", flush=True)

    async def client():
        got = 0; per = 0; sec = 0; last = time.time(); worst = 0.0
        async with websockets.connect(f"ws://127.0.0.1:{port}/ws/live", max_size=None) as ws:
            t0 = time.time()
            blocks0 = appmain.engine.blocks_in
            while time.time() - t0 < SECONDS:
                try:
                    await asyncio.wait_for(ws.recv(), timeout=1.0)
                    now = time.time()
                    gap = now - last
                    if gap > 0.25 and got:
                        print(f"  STALL  WebSocket gave nothing for {gap:.2f} s (at {now - t0:.1f} s)", flush=True)
                    worst = max(worst, gap); last = now
                    got += 1; per += 1
                except asyncio.TimeoutError:
                    pass
                if time.time() - t0 >= sec + STEP:
                    sec += STEP
                    line("SERVER", sec, per, f"engine blocks so far {appmain.engine.blocks_in - blocks0}, engine errors {appmain.engine.errors}")
                    per = 0
        return got, worst

    try:
        got, worst = asyncio.run(client())
    finally:
        appmain.engine.stop()
        server.should_exit = True
        th.join(timeout=3)
    print(f"  SERVER result: {got} frames over the WebSocket, longest gap {worst:.2f} s", flush=True)
    return got > SECONDS * 20


def main():
    import sounddevice as sd
    device = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else None
    print("Music Assistant live diagnosis")
    print(f"  Python {platform.python_version()} on {platform.platform()}")
    import fastapi, uvicorn, websockets
    print(f"  numpy {np.__version__}, sounddevice {sd.__version__}, {sd.get_portaudio_version()[1]}")
    print(f"  fastapi {fastapi.__version__}, uvicorn {uvicorn.__version__}, websockets {websockets.__version__}")
    info = sd.query_devices(device, "input")
    api = sd.query_hostapis()[info["hostapi"]]["name"]
    sr = float(info["default_samplerate"])
    print(f"  input {device if device is not None else 'default'}: {info['name']} [{api}], {int(sr)} Hz")

    results = {}
    for name, fn in (("MIC", lambda: stage_mic(sd, device, sr)),
                     ("ENGINE", lambda: stage_engine(sd, device, sr)),
                     ("SERVER", lambda: stage_server(device))):
        try:
            results[name] = fn()
        except Exception as e:
            import traceback
            traceback.print_exc()
            results[name] = False
            print(f"  {name} failed: {e}", flush=True)
    print("\nSUMMARY  " + "   ".join(f"{k}: {'ok' if v else 'PROBLEM'}" for k, v in results.items()))
    print("Please send a screenshot of this whole window (scroll up if needed).")


if __name__ == "__main__":
    main()
