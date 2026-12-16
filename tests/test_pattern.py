"""Pattern analyser: kit lanes, beat grid, cycle, notes, live feed, saved marks."""
import json
import threading
import time
from collections import Counter

import numpy as np
from scipy.signal import butter, sosfilt

from app import pattern
from app.dsp import HOP, Analyzer
from app.live import LiveEngine

SR = 44100
rng = np.random.default_rng(3)


def _env(n, tau):
    return np.exp(-np.arange(n) / SR / tau)


def _hp(x, f):
    return sosfilt(butter(4, f, "hp", fs=SR, output="sos"), x)


def _bp(x, a, b):
    return sosfilt(butter(2, [a, b], "bp", fs=SR, output="sos"), x)


def kick():
    n = int(0.4 * SR); t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(50 + 90 * np.exp(-t / 0.03)) / SR
    return 0.9 * np.sin(ph) * _env(n, 0.09)


def snare():
    n = int(0.4 * SR); t = np.arange(n) / SR
    return 0.5 * np.sin(2 * np.pi * 190 * t) * _env(n, 0.05) + 0.4 * _bp(rng.standard_normal(n), 1500, 9000) * _env(n, 0.07)


def hat():
    n = int(0.15 * SR)
    return 0.25 * _hp(rng.standard_normal(n), 7000) * _env(n, 0.03)


def crash():
    n = int(3 * SR)
    return 0.35 * _hp(rng.standard_normal(n), 4000) * _env(n, 0.9)


def tom(f):
    n = int(1.2 * SR); t = np.arange(n) / SR
    return 0.7 * np.sin(2 * np.pi * f * t * (1 + 0.1 * np.exp(-t / 0.05))) * _env(n, 0.35)


def bell():
    n = SR; t = np.arange(n) / SR
    return 0.3 * (np.sin(2 * np.pi * 800 * t) + 0.6 * np.sin(2 * np.pi * 1190 * t)) * _env(n, 0.25)


def gong():
    n = 5 * SR; t = np.arange(n) / SR
    return 0.6 * sum(np.sin(2 * np.pi * f * t) / (k + 1) for k, f in enumerate((70, 93, 141))) * _env(n, 1.5)


SOUNDS = {"kick": kick, "snare": snare, "hihat": hat, "crash": crash, "bell": bell, "gong": gong,
          "floor": lambda: tom(85), "tom_lo": lambda: tom(135), "tom_hi": lambda: tom(220)}


def render(events, dur):
    x = np.zeros(int(dur * SR) + 6 * SR)
    for t, k in events:
        s = SOUNDS[k](); i = int(t * SR); x[i:i + len(s)] += s
    return x[:int(dur * SR)]


def frames(x, sr=SR):
    a = Analyzer(sr, gate_db=-60)
    n = len(x) // HOP
    tr = {"spec": np.zeros((n, 320), np.uint8), "f0": np.zeros(n), "conf": np.zeros(n), "rms": np.zeros(n)}
    for i in range(n):
        fr = a.process(x[i * HOP:(i + 1) * HOP].astype(np.float32))
        tr["spec"][i] = fr["spec"]; tr["f0"][i] = fr["f0"]; tr["conf"][i] = fr["conf"]; tr["rms"][i] = fr["rms"]
    return tr


def test_each_kit_piece_alone_lands_in_its_lane():
    names = list(SOUNDS)
    ev = [(1 + i * 3.5, k) for i, k in enumerate(names)]
    tr = frames(render(ev, 1 + len(names) * 3.5))
    hits = pattern.classify_hits(pattern.spec_db(tr["spec"]), SR / HOP)
    for t, k in ev:
        got = [h[1] for h in hits if abs(h[0] - t) < 0.08]
        assert got == [k], (k, got)


def test_groove_in_seven_beat_grid_cycle_and_lanes():
    beat, start, L = 0.6, 0.7, 7
    ev = []
    for c in range(10):
        for b in range(L):
            t = start + (c * L + b) * beat
            ev.append((t, "hihat"))
            if b in (0, 3):
                ev.append((t, "kick"))
            if b in (2, 5):
                ev.append((t, "snare"))
    tr = frames(render(ev, start + 70 * beat + 1))
    r = pattern.analyse({"drums": tr}, SR / HOP)
    beats = np.array(r["beats"])
    period = np.median(np.diff(beats))
    assert abs(period - beat) < 0.02 or abs(period - 2 * beat) < 0.04, period
    # beats sit on the strikes
    assert min(abs(beats - start)) < 0.03
    assert r["cycle"]["beats"] * period == np.clip(r["cycle"]["beats"] * period, 7 * beat - 0.1, 7 * beat + 0.1) or \
        any(abs(c["beats"] * period - 7 * beat) < 0.1 for c in r["cycle"]["candidates"])
    counts = Counter(h[1] for h in r["hits"])
    assert counts["kick"] >= 18 and counts["snare"] >= 18, counts
    for t, k in ev:
        if k in ("kick", "snare"):
            assert any(abs(h[0] - t) < 0.05 and h[1] == k for h in r["hits"]), (t, k)
    # attacks (used by Dissect for timing) sit within a few ms of every strike
    at = np.array([a[0] for a in r["attacks"]["drums"]])
    strikes = sorted({t for t, _ in ev})
    assert all(min(abs(at - t)) < 0.03 for t in strikes)


def test_notes_and_texture_of_a_pitched_layer():
    sr = SR
    x = np.zeros(sr * 4)
    for i, semi in enumerate([0, 2, 4, 7]):
        t = np.arange(int(0.8 * sr)) / sr
        f = 146.83 * 2 ** (semi / 12)
        x[int(i * sr * 0.9): int(i * sr * 0.9) + len(t)] += sum(0.2 / h * np.sin(2 * np.pi * f * h * t) for h in range(1, 6))
    tr = frames(x)
    notes = pattern.notes_of(tr, SR / HOP)
    midis = [round(n[2]) for n in notes]
    assert midis[:4] == [50, 52, 54, 57], notes
    tex = pattern.texture(tr, np.arange(0, len(tr["rms"]), 20, dtype=float), SR / HOP)
    assert set(tex) == {"loud", "bright", "tail", "grit", "on"}
    assert max(tex["on"]) > 0.5


def test_live_pattern_from_engine(tmp_path):
    eng = LiveEngine(tmp_path)
    eng.sr = float(SR)
    eng.analyzer = Analyzer(eng.sr)
    eng.running = True
    eng.worker = threading.Thread(target=eng._run, daemon=True)
    eng.worker.start()
    ev = [(0.5 + i * 0.5, "kick" if i % 2 == 0 else "snare") for i in range(20)]
    x = render(ev, 11).astype(np.float32)
    for i in range(len(x) // HOP):
        eng._callback(x[i * HOP:(i + 1) * HOP, None], HOP, None, None)
    time.sleep(1.0)
    eng.running = False
    eng.worker.join(1)
    rec = eng.recent(60)
    assert rec is not None and len(rec["rms"]) > 400
    r = pattern.analyse_live(rec)
    assert len(r["hits"]) >= 16 and r["notes"].keys() == {"you"}
    eng.clear_history()
    assert eng.recent(60) is None


def test_marks_and_fixes_are_cleaned_and_saved(tmp_path):
    d = pattern.save_user(tmp_path, {"marks": [{"id": "a", "label": "7 over 4", "t0": 1.5, "t1": "3", "lanes": ["kick"], "color": "#fff"}, "junk"],
                                     "fixes": [{"t": 2.0, "from": "snare", "to": "tom_hi"}, {"t": 1, "from": "", "to": "bell", "s": 5}],
                                     "cycle": {"beats": 7, "sam": 2, "sub": 4, "taal": "Rupak 7"}})
    assert d["marks"][0]["t1"] == 3.0 and len(d["marks"]) == 1
    assert d["fixes"][1]["s"] == 1.0
    assert pattern.load_user(tmp_path) == d
    assert json.loads((tmp_path / "pattern_user.json").read_text())["cycle"]["taal"] == "Rupak 7"
