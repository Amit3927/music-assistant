"""Mic check: lists every input the computer offers and measures how loud
each one hears you. Run it while the app is closed:

    .\\.venv\\Scripts\\python.exe -m app.miccheck          (checks every input)
    .\\.venv\\Scripts\\python.exe -m app.miccheck 3        (only input number 3)
"""
from __future__ import annotations

import sys
import time

import numpy as np


def bar(db: float) -> str:
    n = int(max(0, min(40, (db + 80) / 2)))
    return "#" * n + "." * (40 - n)


def check(sd, idx: int, info: dict, api: str, seconds: float = 3.0) -> tuple[str, float | None]:
    sr = info["default_samplerate"]
    levels = []
    err = None
    for rate in (sr, 48000, 44100):
        try:
            levels = []
            def cb(indata, frames, t, status):
                levels.append(float(np.sqrt(np.mean(indata[:, 0] ** 2)) + 1e-12))
            with sd.InputStream(device=idx, channels=1, samplerate=rate, blocksize=1024, callback=cb):
                t0 = time.time()
                last = 0
                while time.time() - t0 < seconds:
                    time.sleep(0.25)
                    if levels and len(levels) != last:
                        last = len(levels)
                        db = 20 * np.log10(max(levels[-8:]))
                        print(f"\r    {bar(db)} {db:6.1f} dB", end="", flush=True)
            print()
            break
        except Exception as e:  # try the next rate
            err = e
            levels = []
    if not levels:
        return f"could not open ({err})" if err else "opened, but no sound arrived", None
    peak = 20 * np.log10(max(levels))
    return "ok", peak


def main():
    try:
        import sounddevice as sd
    except Exception as e:
        print("The audio library failed to load:", e)
        print("Re-run:  .\\.venv\\Scripts\\python.exe -m pip install -r requirements.txt")
        return 1
    print("Audio library:", sd.get_portaudio_version()[1])
    apis = sd.query_hostapis()
    try:
        default_in = sd.default.device[0]
    except Exception:
        default_in = None
    devices = [(i, d) for i, d in enumerate(sd.query_devices()) if d["max_input_channels"] > 0]
    if not devices:
        print("\nNo microphone inputs found at all.")
        print("Check Settings > Privacy & security > Microphone: turn on 'Microphone access'")
        print("and 'Let desktop apps access your microphone'. Also check the mic isn't disabled in")
        print("Settings > System > Sound > Input.")
        return 1
    print("\nInputs found:")
    for i, d in devices:
        mark = "  <- default" if i == default_in else ""
        print(f"  {i:3d}  {d['name']}  [{apis[d['hostapi']]['name']}]{mark}")

    only = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else None
    todo = [(i, d) for i, d in devices if only is None or i == only]
    print("\nStrum or talk while each input is tested (3 seconds each).")
    results = []
    for i, d in todo:
        api = apis[d["hostapi"]]["name"]
        print(f"\n  {i}: {d['name']} [{api}]")
        status, peak = check(sd, i, d, api)
        results.append((i, d["name"], api, status, peak))
        if peak is not None:
            print(f"    loudest: {peak:.1f} dB")
        else:
            print(f"    {status}")

    print("\nSummary")
    good = [r for r in results if r[4] is not None and r[4] > -50]
    quiet = [r for r in results if r[4] is not None and r[4] <= -50]
    for i, name, api, status, peak in results:
        verdict = "hears you" if peak is not None and peak > -50 else "very quiet or silent" if peak is not None else status
        print(f"  {i:3d}  {name[:45]:45s} {api:22s} {verdict}" + (f" ({peak:.0f} dB)" if peak is not None else ""))
    if good:
        best = max(good, key=lambda r: r[4])
        print(f"\nUse input {best[0]} ({best[1]}). In the app, pick it in the mic list next to Start listening.")
    elif quiet:
        print("\nThe inputs open but hear almost nothing (all silent, or around -90 dB):")
        print(" - Settings > Privacy & security > Microphone: allow desktop apps.")
        print(" - Settings > System > Sound > Input: pick the built-in mic and raise its volume.")
        print(" - Some laptops have a mic mute key (F4 or a key with a crossed-out mic).")
    else:
        print("\nNo input could be opened. Close apps that may hold the mic (Zoom, Teams, Discord) and try again.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
