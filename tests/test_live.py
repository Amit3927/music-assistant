import json
import threading
import time

import numpy as np

from app.dsp import HOP, Analyzer
from app.live import LiveEngine, Recorder


def test_engine_frames_and_quiet_recording(tmp_path):
    eng = LiveEngine(tmp_path)
    eng.sr = 48000.0
    eng.analyzer = Analyzer(eng.sr)
    eng.running = True
    got = []
    eng.listeners.append(got.append)
    eng.worker = threading.Thread(target=eng._run, daemon=True)
    eng.worker.start()
    eng.recorder = Recorder(tmp_path / "sessions", eng.sr)

    t = np.arange(HOP) / eng.sr
    for i in range(60):
        eng._callback((0.3 * np.sin(2 * np.pi * 220 * (t + i * HOP / eng.sr)))[:, None].astype(np.float32), HOP, None, None)
    time.sleep(0.5)
    name = eng.stop_recording()
    eng.running = False
    eng.worker.join(1)

    assert len(got) >= 55
    head_len = int.from_bytes(got[-1][:4], "little")
    head = json.loads(got[-1][4:4 + head_len])
    assert abs(head["f0"] - 220) < 2 and head["src"] == "you"
    assert len(got[-1]) == 4 + head_len + 320
    assert (tmp_path / "sessions" / name).exists()
    events = json.loads((tmp_path / "sessions" / name.replace(".wav", ".json")).read_text())
    assert len(events["pitch"]) > 30
    # nothing is saved unless asked
    assert eng.stop_recording() is None
