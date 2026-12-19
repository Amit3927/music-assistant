"""Guitar map: notes, repeated phrases, landings on Sa, chords and parts from a played track."""
import json

import numpy as np

from app import guitarmap
from app.library import ANALYSIS_SR, analyse_track

SR = ANALYSIS_SR
SA = 50                                   # D3
PHRASES = {1: [0, 2, 3, 2, 0], 2: [0, 3, 5, 7, 5, 3, 2, 0], 3: [7, 10, 12, 10, 7, 12]}
CHORDS = {1: [50, 53, 57], 2: [53, 57, 60], 3: [57, 60, 64]}   # Dm, F, Am


def pluck(midi, dur, amp=0.4):
    n = int(dur * SR); t = np.arange(n) / SR; f = 440 * 2 ** ((midi - 69) / 12)
    x = sum((0.6 ** k) * np.sin(2 * np.pi * f * (k + 1) * t) for k in range(5))
    return amp * x * np.exp(-t / 0.6) * np.minimum(1, t / 0.005)


def song(seq):
    out = []
    for p in seq:
        seg = np.concatenate([pluck(SA + s, 0.38) for s in PHRASES[p]])
        ch = sum(pluck(m, len(seg) / SR + 0.01, 0.12) for m in CHORDS[p])[: len(seg)]
        out += [seg + ch, np.zeros(int(0.7 * SR))]
    return np.concatenate(out).astype(np.float32)


def test_map_finds_phrases_loops_and_chords(tmp_path):
    seq = [1, 2, 1, 2, 3, 3, 1, 2]
    analyse_track(song(seq), tmp_path, "guitar")
    meta = {"tracks": ["mix", "guitar"], "analysis": {"sr": SR, "hop": 1024}, "sa": {"guitar": 2}}
    r = guitarmap.analyse_song(tmp_path, meta)
    assert r["track"] == "guitar" and r["sa_midi"] == SA
    shapes = {tuple(p["shape"]): p["count"] for p in r["phrases"]}
    assert shapes.get(tuple(PHRASES[1])) == 3
    assert shapes.get(tuple(PHRASES[2])) == 3
    assert shapes.get(tuple(PHRASES[3])) == 2
    # every phrase here ends on Sa or upper Sa
    assert all(o["lands"] for o in r["occurrences"])
    assert [o["p"] > 0 for o in r["occurrences"]].count(True) == len(seq)
    jobs = {(c["root"], c["q"]): c["job"] for c in r["chord_parts"]}
    assert jobs.get((0, "m")) == "home"
    assert r["home"] == [0, 3, 7]                       # komal ga: the soft home
    roles = {n["s"]: n["role"] for n in r["note_parts"]}
    assert roles[0] == "home" and roles[3] == "lean" and roles[10] == "pull"
    assert any(v is not None for v in r["tension"])
    # cached, and the cache is reused
    assert (tmp_path / "guitarmap-guitar-2.json").exists()
    assert guitarmap.analyse_song(tmp_path, meta) == json.loads((tmp_path / "guitarmap-guitar-2.json").read_text())


def test_octave_slip_is_mended():
    notes = [{"t": 0.0, "d": 0.3, "s": -12, "m": 38}, {"t": 0.35, "d": 0.3, "s": 3, "m": 53},
             {"t": 0.7, "d": 0.3, "s": 5, "m": 55}]
    guitarmap.fix_octaves(notes)
    assert notes[0]["s"] == 0


def test_close_phrases_group():
    assert guitarmap._close((0, 2, 3, 2, 0), (0, 2, 3, 5, 0))
    assert not guitarmap._close((0, 2), (0, 3))
    assert guitarmap._group([(0, 2, 3, 2, 0), (7, 10, 12), (0, 2, 3, 2, 0)]) == [0, 1, 0]


def test_chord_jobs():
    home = (0, 3, 7)
    assert guitarmap.chord_job((0, 3, 7), home)[0] == "home"
    assert guitarmap.chord_job((3, 7, 10), home)[0] == "near home"     # F shares ga and Pa
    assert guitarmap.chord_job((2, 7, 11), home)[0] == "pull"          # holds Ni, a half step under Sa


def test_clean_notes_drops_blips_and_strays():
    notes = [{"t": i * 0.5, "d": 0.3, "s": s, "m": 50 + s, "loud": -20.0} for i, s in enumerate([0, 2, 3, 2, 0, 7, 5, 3, 2, 0] * 4)]
    notes += [{"t": 29.0, "d": 0.03, "s": 4, "m": 54, "loud": -20.0},      # a blip
              {"t": 29.5, "d": 0.3, "s": 40, "m": 90, "loud": -20.0},      # far above everything
              {"t": 30.0, "d": 0.3, "s": 2, "m": 52, "loud": -70.0}]      # too quiet
    kept = guitarmap.clean_notes(notes)
    assert len(kept) == 40 and all(n["s"] <= 7 for n in kept)


def test_short_chords_are_passing(tmp_path):
    analyse_track(song([1, 2, 1, 2, 3, 3]), tmp_path, "guitar")
    meta = {"tracks": ["guitar"], "analysis": {"sr": SR, "hop": 1024}, "sa": {"guitar": 2}}
    r = guitarmap.analyse_song(tmp_path, meta)
    held = [c for c in r["chords"] if not c["passing"]]
    assert held and all(c["d"] >= guitarmap.HELD for c in held)
    assert all(c["d"] < guitarmap.HELD for c in r["chords"] if c["passing"])
    assert all(o["k"] < next(p["count"] for p in r["phrases"] if p["id"] == o["p"]) for o in r["occurrences"] if o["p"])
