"""Guitar map: one track of a song (the guitar stem by default) as a whole-song picture.

  notes     steady pitched stretches, as steps from Sa (0 = Sa, 7 = Pa, 12 = upper Sa)
  phrases   notes between breaths; phrases with the same shape are grouped, so you
            can see which ones come back and how often (the loops)
  chords    the chord the track's sound makes, about every 0.75 s, with its job
            measured from home: home, away or pull
  parts     stretches of the song that sound alike, lettered A, B, C
  tension   how far the notes sit from Sa and how hard they lean, twice a second

Cached in <song>/guitarmap-<track>-<sa>.json.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from .pattern import notes_of, read_track

VERSION = 2
GAP = 0.45            # seconds of quiet that ends a phrase
MAX_PHRASE = 12       # notes; a longer run is split
CHORD_WIN = 0.75      # seconds per chord reading
HELD = 1.4            # a chord shorter than this is a passing chord
PART_WIN = 4.0        # seconds per window when finding parts

# how hard each step from Sa leans away from rest (0 = Sa, 7 = Pa)
LEAN = [0.0, 0.75, 0.4, 0.65, 0.55, 0.45, 0.9, 0.2, 0.65, 0.5, 0.75, 0.85]
# what each step usually does, in words
ROLE = {
    0: ("home", "The ground. Phrases that feel finished end here."),
    1: ("pull", "Komal re sits a half step above Sa and sinks into it."),
    2: ("step", "A step next to Sa; it carries you to and from home."),
    3: ("lean", "Komal ga leans down towards re and Sa."),
    4: ("lean", "Shuddh ga sits bright above re and leans up to ma."),
    5: ("colour", "Ma shades the way up to Pa; it rarely rests."),
    6: ("edge", "Tivra ma is the most restless note; it wants Pa."),
    7: ("rest", "Pa is the second home. Phrases can pause here without needing to move."),
    8: ("lean", "Komal dha leans down onto Pa."),
    9: ("colour", "Dha brightens the climb above Pa."),
    10: ("pull", "Komal ni pulls up to upper Sa; when it hangs, tension builds."),
    11: ("pull", "Shuddh ni sits a half step under Sa and pulls hard into it."),
}
ROOTS = ["Sa", "re", "Re", "ga", "Ga", "ma", "Ma'", "Pa", "dha", "Dha", "ni", "Ni"]
WEST = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def _phrases(notes: list) -> list[list[int]]:
    """Indexes of notes, split at a breath or after MAX_PHRASE notes."""
    out, cur = [], []
    for i, n in enumerate(notes):
        if cur:
            prev = notes[cur[-1]]
            if n["t"] - (prev["t"] + prev["d"]) > GAP or len(cur) >= MAX_PHRASE:
                out.append(cur)
                cur = []
        cur.append(i)
    if cur:
        out.append(cur)
    return out


def _shape(notes: list, idx: list[int]) -> tuple:
    """The phrase as steps from Sa, with repeated notes counted once."""
    s = []
    for i in idx:
        st = notes[i]["s"]
        if not s or s[-1] != st:
            s.append(st)
    return tuple(s)


def _edits(a: tuple, b: tuple) -> int:
    """Notes added, dropped or changed to turn one phrase into the other."""
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def _close(a: tuple, b: tuple) -> bool:
    """Same phrase as played again: the same swaras in any octave, allowing about
    one note in four to be added, dropped or changed (live playing is never exact)."""
    if a == b:
        return True
    if min(len(a), len(b)) < 3 or abs(len(a) - len(b)) > 2:
        return False
    fa, fb = tuple(x % 12 for x in a), tuple(x % 12 for x in b)
    return _edits(fa, fb) <= max(1, round(0.25 * max(len(a), len(b))))


def _group(shapes: list[tuple]) -> list[int]:
    """A group id for each phrase; phrases with the same shape share one."""
    reps: list[tuple] = []
    out = []
    for sh in shapes:
        g = next((k for k, r in enumerate(reps) if _close(sh, r)), None)
        if g is None:
            reps.append(sh)
            g = len(reps) - 1
        out.append(g)
    return out


def _describe(shape: tuple) -> str:
    lo, hi = min(shape), max(shape)
    words = []
    if shape[-1] % 12 == 0:
        words.append("ends on Sa")
    elif shape[-1] % 12 == 7:
        words.append("rests on Pa")
    else:
        words.append("ends away from home")
    if hi - lo >= 7:
        words.append("wide climb")
    elif hi - lo <= 3:
        words.append("stays close")
    if len(shape) >= 3 and shape[0] < max(shape) > shape[-1] and shape.index(max(shape)) not in (0, len(shape) - 1):
        words.append("rises then falls")
    return ", ".join(words)


def clean_notes(notes: list) -> list:
    """Drop what a pitch tracker invents on a real stem: blips, very quiet notes,
    and stray notes far outside where the playing sits."""
    notes = [n for n in notes if n["d"] >= 0.07]
    if len(notes) < 8:
        return notes
    loud = np.array([n["loud"] for n in notes])
    floor = float(np.percentile(loud, 95)) - 30
    notes = [n for n in notes if n["loud"] >= floor]
    if len(notes) < 8:
        return notes
    s = np.array([n["s"] for n in notes], float)
    w = np.array([n["d"] for n in notes], float)
    order = np.argsort(s)
    cw = np.cumsum(w[order]) / w.sum()
    lo = s[order][np.searchsorted(cw, 0.03)] - 3
    hi = s[order][min(len(s) - 1, np.searchsorted(cw, 0.97))] + 3
    return [n for n in notes if lo <= n["s"] <= hi]


def fix_octaves(notes: list) -> None:
    """Pitch trackers often jump an octave on a chord's attack. A note an octave or
    more from both its neighbours (in the same breath) that lands close to them when
    moved by an octave is moved."""
    def neighbour(i, step):
        # the nearest note in the same breath with another pitch
        j = i + step
        while 0 <= j < len(notes):
            a, b = (notes[j], notes[j - step]) if step < 0 else (notes[j - step], notes[j])
            if b["t"] - (a["t"] + a["d"]) > GAP:
                return None
            if notes[j]["s"] != notes[i]["s"]:
                return notes[j]["s"]
            j += step
        return None

    for i, n in enumerate(notes):
        near = [s for s in (neighbour(i, -1), neighbour(i, 1)) if s is not None]
        if not near or min(abs(n["s"] - s) for s in near) < 12:
            continue
        for shift in (12, -12, 24, -24):
            if min(abs(n["s"] + shift - s) for s in near) <= 7:
                n["s"] += shift
                n["m"] += shift
                break


def join_repeats(notes: list, gap: float = 0.08) -> list:
    """One note the tracker split in two (same pitch, a blink apart) becomes one again."""
    out = []
    for n in notes:
        if out and out[-1]["s"] == n["s"] and n["t"] - (out[-1]["t"] + out[-1]["d"]) < gap:
            out[-1]["d"] = round(n["t"] + n["d"] - out[-1]["t"], 3)
            continue
        out.append(dict(n))
    return out


def home_chord(notes: list) -> tuple[int, int, int]:
    """Sa with the third the song uses most (komal or shuddh ga), and Pa."""
    w3 = sum(n["d"] for n in notes if n["s"] % 12 == 3)
    w4 = sum(n["d"] for n in notes if n["s"] % 12 == 4)
    return (0, 3 if w3 >= w4 else 4, 7)


def chord_job(tones: tuple, home: tuple) -> tuple[str, float]:
    """home / near home / away / pull, and a tension 0..1: notes not shared with home,
    and notes a half step from a home note (where the pull comes from)."""
    away = [t for t in tones if t not in home]
    leans = [t for t in away if any(abs((t - h + 6) % 12 - 6) == 1 for h in home)]
    ten = min(1.0, 0.18 * len(away) + 0.17 * len(leans))
    if set(tones) == set(home):
        return "home", 0.0
    if any(t in (11, 1) for t in tones):          # a half step from Sa
        return "pull", max(ten, 0.55)
    if ten < 0.3:
        return "near home", ten                    # shares two notes with home: floats near it
    return "away", ten


TEMPLATES = []
for r in range(12):
    for q, iv in (("", (0, 4, 7)), ("m", (0, 3, 7))):
        v = np.zeros(12)
        for k in iv:            # each chord tone, plus the overtones a string adds (a fifth and a third up)
            v[(r + k) % 12] += 1
            v[(r + k + 7) % 12] += 0.35
            v[(r + k + 4) % 12] += 0.15
        TEMPLATES.append((r, q, v / np.linalg.norm(v)))


def chords_of(chroma: np.ndarray, sa_pc: int, fps: float, home: tuple) -> list:
    """[{t, d, root (steps from Sa), q ('' or 'm'), job, tension}], merged runs."""
    if chroma is None or not len(chroma):
        return []
    win = max(1, int(round(CHORD_WIN * fps)))
    raw = []
    for a in range(0, len(chroma), win):
        c = chroma[a:a + win, :12].astype(float).mean(axis=0)
        nrm = np.linalg.norm(c)
        if nrm < 20:                    # silence or noise
            raw.append(None)
            continue
        c = np.roll(c / nrm, -sa_pc)    # 0 = Sa
        best = max(TEMPLATES, key=lambda T: float(T[2] @ c))
        score = float(best[2] @ c)
        raw.append((best[0], best[1]) if score > 0.62 else None)
    # a reading that differs from both neighbours, which agree, is a blip
    for i in range(1, len(raw) - 1):
        if raw[i] != raw[i - 1] and raw[i - 1] == raw[i + 1]:
            raw[i] = raw[i - 1]
    # then the chord most readings agree on over about 4 s wins, so melody notes
    # crossing a held chord don't break it into slivers
    voted = []
    for i in range(len(raw)):
        near = [r for r in raw[max(0, i - 2): i + 3] if r is not None]
        best = max(set(near), key=near.count) if near else None
        voted.append(best if best is not None and near.count(best) >= 3 else raw[i])
    raw = voted
    out = []
    for i, ch in enumerate(raw):
        t = i * win / fps
        if out and out[-1]["key"] == ch:
            out[-1]["d"] = round(t + win / fps - out[-1]["t"], 2)
            continue
        out.append({"key": ch, "t": round(t, 2), "d": round(win / fps, 2)})
    # a short reading is a passing chord; a held chord on both sides of one joins up
    held = [c for c in out if c["key"] is not None and c["d"] >= HELD]
    passing = [c for c in out if c["key"] is not None and c["d"] < HELD]
    joined = []
    for c in held:
        if joined and joined[-1]["key"] == c["key"] and c["t"] - (joined[-1]["t"] + joined[-1]["d"]) < 2 * HELD:
            joined[-1]["d"] = round(c["t"] + c["d"] - joined[-1]["t"], 2)
            continue
        joined.append(dict(c))
    res = []
    for c in joined + [dict(p, passing=True) for p in passing]:
        r, q = c["key"]
        tones = tuple(sorted({r, (r + (3 if q == "m" else 4)) % 12, (r + 7) % 12}))
        job, ten = chord_job(tones, home)
        res.append({"t": c["t"], "d": c["d"], "root": r, "q": q, "tones": list(tones),
                    "job": job, "tension": round(ten, 2), "passing": bool(c.get("passing"))})
    res.sort(key=lambda c: c["t"])
    return res


def parts_of(notes: list, chroma: np.ndarray | None, rms: np.ndarray, fps: float, dur: float) -> list:
    """Stretches that sound alike, lettered by first appearance."""
    nw = max(1, int(np.ceil(dur / PART_WIN)))
    feats = np.zeros((nw, 25))
    for n in notes:
        k = min(nw - 1, int(n["t"] / PART_WIN))
        feats[k, n["s"] % 12] += n["d"]
    win = int(PART_WIN * fps)
    for k in range(nw):
        a, b = k * win, min(len(rms), (k + 1) * win)
        if chroma is not None and a < len(chroma):
            c = chroma[a:b, :12].astype(float).mean(axis=0)
            feats[k, 12:24] = c / (np.linalg.norm(c) + 1e-9)
        if a < b:
            feats[k, 24] = np.clip((float(np.percentile(rms[a:b], 80)) + 60) / 50, 0, 1)
    for k in range(nw):
        h = feats[k, :12]
        if h.sum() > 0:
            feats[k, :12] = h / np.linalg.norm(h)
    cents, lab = [], []
    for k in range(nw):
        f = feats[k]
        sims = [float(f @ c / (np.linalg.norm(f) * np.linalg.norm(c) + 1e-9)) for c in cents]
        if sims and max(sims) > 0.9:
            g = int(np.argmax(sims))
            cents[g] = cents[g] * 0.8 + f * 0.2
        else:
            cents.append(f.copy())
            g = len(cents) - 1
        lab.append(g)
    # smooth single-window blips, then merge runs and fold short ones into a neighbour
    for k in range(1, nw - 1):
        if lab[k - 1] == lab[k + 1] != lab[k]:
            lab[k] = lab[k - 1]
    runs = []
    for k, g in enumerate(lab):
        if runs and runs[-1][0] == g:
            runs[-1][2] = k + 1
        else:
            runs.append([g, k, k + 1])
    merged = []
    for r in runs:
        if merged and (r[2] - r[1]) * PART_WIN < 8:
            merged[-1][2] = r[2]
        else:
            merged.append(r)
    letters, out = {}, []
    for g, a, b in merged:
        if g not in letters:
            letters[g] = "ABCDEFGHIJKLMNOP"[min(15, len(letters))]
        out.append({"t": round(a * PART_WIN, 2), "d": round(min(dur, b * PART_WIN) - a * PART_WIN, 2),
                    "letter": letters[g]})
    return out


def tension_curve(notes: list, dur: float, step: float = 0.5) -> list:
    """0 (on Sa) .. 1 (far and leaning), every `step` seconds; null where nothing plays."""
    n = int(np.ceil(dur / step)) + 1
    v = np.zeros(n)
    w = np.zeros(n)
    for x in notes:
        lean = LEAN[x["s"] % 12] * 0.8 + min(1.0, abs(x["s"]) / 19) * 0.2
        a, b = int(x["t"] / step), int((x["t"] + x["d"]) / step) + 1
        v[a:b] += lean * x["d"]
        w[a:b] += x["d"]
    k = np.exp(-0.5 * (np.arange(-8, 9) / 3.0) ** 2)
    v, w = np.convolve(v, k, "same"), np.convolve(w, k, "same")
    return [round(float(a / b), 3) if b > 0.02 else None for a, b in zip(v, w)]


def analyse(track: dict, chroma: np.ndarray | None, sa_pc: int, fps: float) -> dict:
    dur = len(track["rms"]) / fps
    raw = notes_of(track, fps)
    if raw:
        # Sa's octave: the Sa nearest the middle of where the notes sit
        mids = np.array([r[2] for r in raw])
        centre = float(np.median(mids))
        sa_midi = sa_pc + 12 * round((centre - 6 - sa_pc) / 12)
    else:
        sa_midi = 48 + sa_pc
    notes = [{"t": r[0], "d": r[1], "m": int(round(r[2])), "s": int(round(r[2])) - sa_midi, "loud": r[3]}
             for r in raw]
    fix_octaves(notes)
    notes = join_repeats(clean_notes(notes))
    groups_idx = _phrases(notes)
    shapes = [_shape(notes, g) for g in groups_idx]
    gid = _group(shapes)
    counts = np.bincount(gid) if gid else np.array([])
    # name the phrases that come back, most frequent first; the rest are one-offs
    order = [g for g in np.argsort(-counts, kind="stable") if counts[g] >= 2 and len(shapes[gid.index(g)]) >= 2]
    names = {g: k + 1 for k, g in enumerate(order)}
    phrases, occ = [], []
    for k, (idx, sh, g) in enumerate(zip(groups_idx, shapes, gid)):
        pid = names.get(g, 0)
        a = notes[idx[0]]["t"]
        b = notes[idx[-1]]["t"] + notes[idx[-1]]["d"]
        occ.append({"p": pid, "k": sum(1 for o in occ if o["p"] == pid and pid), "t": round(a, 2), "d": round(b - a, 2), "n": [idx[0], idx[-1] + 1],
                    "lands": sh[-1] % 12 == 0})
        for i in idx:
            notes[i]["p"] = pid
    for g in order:
        first = gid.index(g)
        sh = shapes[first]
        phrases.append({"id": names[g], "shape": list(sh), "count": int(counts[g]), "about": _describe(sh)})
    home = home_chord(notes)
    chords = chords_of(chroma, sa_pc, fps, home)
    note_parts = []
    tot = sum(n["d"] for n in notes) or 1.0
    for s in range(12):
        sel = [n for n in notes if n["s"] % 12 == s]
        if not sel:
            continue
        nxt = {}
        for i, n in enumerate(notes[:-1]):
            if n["s"] % 12 == s and notes[i + 1]["t"] - (n["t"] + n["d"]) < GAP:
                d = notes[i + 1]["s"] % 12
                if d != s:
                    nxt[d] = nxt.get(d, 0) + 1
        ends = sum(1 for o in occ if notes[o["n"][1] - 1]["s"] % 12 == s)
        note_parts.append({"s": s, "role": ROLE[s][0], "does": ROLE[s][1], "count": len(sel),
                           "share": round(sum(n["d"] for n in sel) / tot, 3),
                           "goes": sorted(nxt, key=lambda d: -nxt[d])[:2], "ends": ends})
    chord_parts = {}
    held = [c for c in chords if not c["passing"]]
    for c in held:
        key = (c["root"], c["q"])
        e = chord_parts.setdefault(key, {"root": c["root"], "q": c["q"], "tones": c["tones"], "job": c["job"],
                                         "tension": c["tension"], "count": 0, "time": 0.0, "next": {}})
        e["count"] += 1
        e["time"] = round(e["time"] + c["d"], 2)
    for a, b in zip(held, held[1:]):
        if b["t"] - (a["t"] + a["d"]) < 2 * HELD and (a["root"], a["q"]) != (b["root"], b["q"]):
            nk = f"{b['root']}{b['q']}"
            e = chord_parts[(a["root"], a["q"])]["next"]
            e[nk] = e.get(nk, 0) + 1
    cps = sorted(chord_parts.values(), key=lambda e: -e["time"])
    for e in cps:
        e["next"] = sorted(e["next"], key=lambda k: -e["next"][k])[:2]
    return {
        "v": VERSION,
        "duration": round(dur, 2),
        "sa_pc": sa_pc,
        "sa_midi": sa_midi,
        "home": list(home),
        "notes": notes,
        "phrases": phrases,
        "occurrences": occ,
        "chords": chords,
        "chord_parts": cps,
        "note_parts": note_parts,
        "parts": parts_of(notes, chroma, track["rms"], fps, dur),
        "tension": tension_curve(notes, dur),
        "tension_step": 0.5,
    }


def pick_track(meta: dict) -> str:
    tracks = meta.get("tracks", [])
    for name in ("guitar", "other", "piano", "mix"):
        if name in tracks:
            return name
    return tracks[0] if tracks else "mix"


def analyse_song(folder: Path, meta: dict, track: str | None = None, sa_pc: int | None = None) -> dict:
    track = track or pick_track(meta)
    if track not in meta.get("tracks", []):
        raise KeyError(track)
    if sa_pc is None:
        sa_pc = (meta.get("sa") or {}).get(track)
        if sa_pc is None:
            sa_pc = (meta.get("sa") or {}).get("mix", 2)
    sa_pc = int(sa_pc) % 12
    stem_set = meta.get("stem_set", "split")
    src = folder
    if stem_set == "edit" and track != "mix" and (folder / "edit" / f"{track}.json").exists():
        src = folder / "edit"
    elif track != "mix" and not (folder / f"{track}.json").exists() and (folder / "stems" / f"{track}.json").exists():
        src = folder / "stems"
    stamp = round((src / f"{track}.json").stat().st_mtime, 3)
    cache = folder / f"guitarmap-{track}-{sa_pc}.json"
    if cache.exists():
        try:
            j = json.loads(cache.read_text())
            if j.get("v") == VERSION and j.get("stamp") == stamp:
                return j
        except Exception:
            pass
    fps = meta["analysis"]["sr"] / meta["analysis"]["hop"]
    tr = read_track(src, track)
    chroma = None
    cp = src / f"{track}.chroma"
    if cp.exists():
        raw = np.fromfile(cp, dtype=np.uint8)
        chroma = raw[: (len(raw) // 13) * 13].reshape(-1, 13)
    out = analyse(tr, chroma, sa_pc, fps)
    out.update(track=track, stamp=stamp, tracks=[t for t in meta.get("tracks", []) if t != "drums"])
    cache.write_text(json.dumps(out, separators=(",", ":")))
    return out
