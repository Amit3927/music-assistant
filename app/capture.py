"""Mic capture helper, run as its own process by the engine:

    python -m app.capture <device or 'default'>

Audio drivers can crash the process that holds the stream (switching inputs
on some Windows mic arrays does). Keeping the stream here means a crash only
ends this helper; the app notices and starts a fresh one.

Protocol on stdout: one JSON line {"sr", "channels", "name"} (or {"error"}),
then blocks of BLOCK_BYTES: 4 float32 channel levels (RMS, unused ones 0)
followed by HOP float32 samples of the loudest channel.
"""
from __future__ import annotations

import json
import os
import queue
import sys
import threading

import numpy as np

HOP = 1024
LEVELS = 4
BLOCK_BYTES = (LEVELS + HOP) * 4


def main():
    arg = sys.argv[1] if len(sys.argv) > 1 else "default"
    device = None if arg == "default" else int(arg)
    out = sys.stdout.buffer

    def header(obj):
        out.write((json.dumps(obj) + "\n").encode())
        out.flush()

    # end when the app goes away (its end of our stdin closes)
    def watch_parent():
        try:
            sys.stdin.buffer.read()
        finally:
            os._exit(0)
    threading.Thread(target=watch_parent, daemon=True).start()

    try:
        import sounddevice as sd
        info = sd.query_devices(device, "input")
    except Exception as e:
        header({"error": f"audio library: {e}"})
        return 1

    q: queue.Queue = queue.Queue(maxsize=200)
    peak = np.zeros(LEVELS)

    def cb(indata, frames, t, status):
        try:
            lv = np.sqrt(np.mean(indata ** 2, axis=0))
            n = min(len(lv), LEVELS)
            # remember each channel's level, slowly forgetting, and use the loudest
            np.maximum(peak[:n] * 0.9995, lv[:n], out=peak[:n])
            ch = int(np.argmax(peak[:n]))
            levels = np.zeros(LEVELS, np.float32)
            levels[:n] = lv[:n]
            q.put_nowait(np.concatenate([levels, indata[:, ch].astype(np.float32)]).tobytes())
        except queue.Full:
            pass

    errors = []
    chans = int(max(1, min(info["max_input_channels"], LEVELS)))
    default_rate = float(info["default_samplerate"] or 48000.0)
    try:
        api = sd.query_hostapis()[info["hostapi"]]["name"]
    except Exception:
        api = ""
    # WASAPI exclusive mode takes the mic straight from the driver, skipping
    # Windows' voice effects (noise suppression, Voice Clarity) that treat a
    # sustained guitar as noise and fade it out after the first strum.
    attempts = []
    if "WASAPI" in api and not os.environ.get("MA_SHARED"):
        try:
            excl = sd.WasapiSettings(exclusive=True)
            for ch in dict.fromkeys([chans, 2, 4, 1]):
                for rate in (48000.0, 44100.0, 96000.0, 16000.0):
                    attempts.append((ch, rate, excl, "exclusive"))
        except Exception as e:
            errors.append(f"exclusive mode unavailable: {e}")
    for ch in dict.fromkeys([chans, 2 if chans >= 2 else 1, 1]):
        # some Windows drivers refuse their own "default" rate; try the usual ones too
        for rate in dict.fromkeys([default_rate, 48000.0, 44100.0]):
            attempts.append((ch, rate, None, "shared"))
    stream = None
    for ch, rate, extra, mode in attempts:
        if ch > info["max_input_channels"] and mode == "shared":
            continue
        try:
            kw = {"extra_settings": extra} if extra is not None else {}
            stream = sd.InputStream(device=device, channels=ch, samplerate=rate, blocksize=HOP,
                                    dtype="float32", callback=cb, **kw)
            stream.start()
            header({"sr": rate, "channels": min(ch, LEVELS), "name": info["name"], "mode": mode})
            break
        except Exception as e:
            errors.append(f"{mode} {ch} ch {int(rate)} Hz: {e}")
            stream = None
    if stream is None:
        header({"error": f"{info['name']} would not open. " + "; ".join(errors[:3])})
        return 1

    while True:
        block = q.get()
        if len(block) != BLOCK_BYTES:
            continue
        try:
            out.write(block)
            out.flush()
        except (BrokenPipeError, OSError):
            os._exit(0)


if __name__ == "__main__":
    sys.exit(main())
