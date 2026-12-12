"""Live-audio diagnosis. Close the app first, then run:

    .\\.venv\\Scripts\\python.exe -m app.diagnose        (tests every input every way)
    .\\.venv\\Scripts\\python.exe -m app.diagnose 5      (mic, analysis, WebSocket for input 5)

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
import json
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


class CallbackReader:
    """Callback stream with a blocking-style read(), the way the app reads the mic."""
    def __init__(self, sd, device, sr):
        import queue
        info = sd.query_devices(device, "input")
        self.ch = int(max(1, min(info["max_input_channels"], 4)))
        self.q = queue.Queue()
        self.stream = sd.InputStream(device=device, channels=self.ch, samplerate=sr, blocksize=HOP,
                                     dtype="float32", callback=lambda d, f, t, st: self.q.put(d.copy()))
    def start(self):
        self.stream.start()
    def read(self, n):
        import queue
        try:
            return self.q.get(timeout=10), False
        except queue.Empty:
            return np.zeros((n, self.ch), np.float32), False
    def stop(self):
        self.stream.stop()
    def close(self):
        self.stream.close()


def stage_mic(sd, device, sr):
    print(f"\n1. MIC: reading the microphone directly ({SECONDS} s). Strum now.", flush=True)
    stream = CallbackReader(sd, device, sr)
    stream.start()
    t0 = time.time(); last = t0; per = 0; sec = 0; total = 0; worst = 0.0; overflows = 0; levels = []
    w = Watch("mic")
    allpeak = 0.0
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
            levels.append(float(np.sqrt(np.mean(data[:, 0] ** 2)) + 1e-12))
            allpeak = max(allpeak, levels[-1])
            if now - t0 >= sec + STEP:
                sec += STEP
                line("MIC", sec, per, f"level {20 * np.log10(max(levels)):6.1f} dB")
                per = 0; levels = []
    finally:
        w.on = False
        stream.stop(); stream.close()
    expected = SECONDS * sr / HOP
    peak = 20 * np.log10(max(allpeak, 1e-12))
    print(f"  MIC result: {total} blocks (expected about {expected:.0f}), loudest {peak:.1f} dB, longest gap {worst:.2f} s, overflows {overflows}", flush=True)
    return 0.8 * expected <= total <= 1.3 * expected and peak > -80


def stage_engine(sd, device, sr):
    from .dsp import Analyzer
    print(f"\n2. ENGINE: microphone + analysis ({SECONDS} s).", flush=True)
    an = Analyzer(sr)
    stream = CallbackReader(sd, device, sr)
    stream.start()
    t0 = time.time(); per = 0; sec = 0; total = 0; times = []; pitched = 0
    try:
        while time.time() - t0 < SECONDS:
            data, _ = stream.read(HOP)
            a = time.perf_counter()
            fr = an.process(data[:, 0])
            times.append((time.perf_counter() - a) * 1000)
            pitched += fr["f0"] > 0
            per += 1; total += 1
            if time.time() - t0 >= sec + STEP:
                sec += STEP
                line("ENGINE", sec, per, f"analysis {np.mean(times[-per:]):5.1f} ms avg, {max(times[-per:]):5.1f} ms max, pitch {fr['f0']:.0f} Hz")
                per = 0
    finally:
        stream.stop(); stream.close()
    budget = HOP / sr * 1000
    print(f"  ENGINE result: {total} frames, analysis {np.mean(times):.1f} ms avg / {max(times):.1f} ms max (must stay under {budget:.0f} ms)", flush=True)
    expected = SECONDS * sr / HOP
    print(f"  ENGINE frames with a pitch: {pitched}", flush=True)
    return np.mean(times) < budget and 0.8 * expected <= total <= 1.3 * expected and pitched > 0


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
    return SECONDS * 30 < got < SECONDS * 60


def matrix(sd):
    """Try every input, every Windows audio system, callback and blocking reads,
    with all of the mic's channels, for 4 seconds each."""
    apis = sd.query_hostapis()
    rows = []
    devs = [(i, d) for i, d in enumerate(sd.query_devices())
            if d["max_input_channels"] > 0 and "WDM-KS" not in apis[d["hostapi"]]["name"]]
    print(f"\nTesting {len(devs)} inputs x 2 ways, 4 s each. Strum the whole time.\n")
    print(f"  {'in':>3} {'audio system':22s} {'way':8s} {'ch':>2} {'blocks/s':>9} {'loudest':>8}  per-channel dB          verdict")
    for i, d in devs:
        api = apis[d["hostapi"]]["name"]
        ch = int(min(d["max_input_channels"], 4))
        sr = float(d["default_samplerate"])
        for way in ("callback", "blocking"):
            if way == "blocking" and "DirectSound" in api:
                print(f"  {i:3d} {api[:22]:22s} {way:8s}    skipped: DirectSound blocking reads are known broken here", flush=True)
                continue
            peaks = np.zeros(ch); n = 0; err = None
            try:
                if way == "callback":
                    def cb(indata, frames, t, status):
                        nonlocal n
                        n += 1
                        np.maximum(peaks, np.sqrt(np.mean(indata ** 2, axis=0)), out=peaks)
                    with sd.InputStream(device=i, channels=ch, samplerate=sr, blocksize=HOP, dtype="float32", callback=cb):
                        time.sleep(4.0)
                else:
                    with sd.InputStream(device=i, channels=ch, samplerate=sr, blocksize=HOP, dtype="float32") as st:
                        t0 = time.time()
                        while time.time() - t0 < 4.0:
                            data, _ = st.read(HOP)
                            n += 1
                            np.maximum(peaks, np.sqrt(np.mean(data ** 2, axis=0)), out=peaks)
            except Exception as e:
                err = str(e)[:40]
            rate = n / 4.0
            expected = sr / HOP
            db = 20 * np.log10(np.maximum(peaks, 1e-12))
            loud = float(db.max()) if len(db) else -240
            if err:
                verdict = "won't open: " + err
            elif rate > expected * 1.5:
                verdict = "BROKEN (empty blocks)"
            elif rate < expected * 0.7:
                verdict = "too few blocks" if rate else "no blocks at all"
            elif loud < -80:
                verdict = "silent"
            else:
                verdict = "GOOD"
            rows.append((verdict == "GOOD", loud, i, api, way))
            chs = " ".join(f"{v:5.0f}" for v in db)
            print(f"  {i:3d} {api[:22]:22s} {way:8s} {ch:2d} {rate:9.0f} {loud:8.1f}  {chs:22s}  {verdict}", flush=True)
    good = sorted([r for r in rows if r[0]], key=lambda r: -r[1])
    print()
    if good:
        _, loud, i, api, way = good[0]
        print(f"BEST: input {i} [{api}] with {way} reads ({loud:.0f} dB).")
    else:
        print("No input delivered real sound in both rate and level.")
    print("Please send a screenshot of this whole window.")


def helper_watch(device, seconds=30):
    """Run the exact capture helper the app uses and print its levels every
    second, with nothing else in between (no watchdog, no browser)."""
    import subprocess
    from pathlib import Path
    from .capture import BLOCK_BYTES, LEVELS
    import time
    root = Path(__file__).resolve().parent.parent
    flags = 0x08000000 if sys.platform == "win32" else 0
    p = subprocess.Popen([sys.executable, "-m", "app.capture", str(device) if device is not None else "default"],
                         cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, creationflags=flags)
    hdr = json.loads(p.stdout.readline() or b"{}")
    print(f"Music Assistant app-path check: the app's own mic helper, {seconds} s. Keep strumming the whole time.")
    print(f"  helper says: {hdr}", flush=True)
    if "error" in hdr or not hdr:
        return
    import queue
    q = queue.Queue()

    def reader():
        while True:
            b = p.stdout.read(BLOCK_BYTES)
            q.put(b if len(b) == BLOCK_BYTES else None)
            if len(b) < BLOCK_BYTES:
                return
    threading.Thread(target=reader, daemon=True).start()
    t0 = time.time(); last = t0; n = 0; peak = np.full(LEVELS, 1e-12); silent = 0; loud = 0; stalled = 0
    while time.time() - t0 < seconds:
        try:
            b = q.get(timeout=0.2)
        except queue.Empty:
            b = b""
        if b is None:
            print("  helper ended early (driver crash?)", flush=True)
            break
        if b:
            peak = np.maximum(peak, np.frombuffer(b[:LEVELS * 4], np.float32)); n += 1
        now = time.time()
        if now - last >= 1.0 and n == 0:
            stalled += 1
            print(f"  {int(now - t0):3d}s    0 blocks/s  <- the mic stopped sending audio", flush=True)
            last = now
            continue
        if now - last >= 1.0:
            db = 20 * np.log10(np.maximum(peak[:hdr.get("channels", LEVELS)], 1e-12))
            top = db.max()
            silent += top < -90; loud += top > -60
            print(f"  {int(now - t0):3d}s  {n:3d} blocks/s  channels dB: " + " ".join(f"{d:6.1f}" for d in db)
                  + ("   <- digital silence" if top < -90 else ""), flush=True)
            last = now; n = 0; peak[:] = 1e-12
    try:
        p.stdin.close()
    except OSError:
        pass
    p.terminate()
    print(f"\nRESULT  {loud} seconds with sound, {silent} seconds of digital silence, {stalled} seconds with no audio at all.")
    if stalled:
        print("  The driver stops delivering audio part way through.")
    elif silent and loud:
        print("  The mic goes silent part way through, outside the app's analysis too: a Windows/driver setting is cutting it.")
    elif silent and not loud:
        print("  This input gives no sound at all to desktop apps.")
    else:
        print("  The mic stays alive here, so the problem is later in the app.")
    print("Please send a screenshot of this whole window.")


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "live":
        dev = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else None
        helper_watch(dev)
        return
    import sounddevice as sd
    if len(sys.argv) == 1:
        print("Music Assistant mic matrix")
        print(f"  Python {platform.python_version()}, sounddevice {sd.__version__}, {sd.get_portaudio_version()[1]}")
        matrix(sd)
        return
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
