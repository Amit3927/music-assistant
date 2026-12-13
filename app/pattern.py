"""Pattern analyser: how a piece is built, cycle by cycle.

From the per-frame analysis that already exists for a song (or for live
playing) this works out:

- the beat grid (dynamic-programming beat tracker, tempo may drift)
- the cycle length in beats and where sam falls (both can be overridden)
- every drum hit, sorted into the lanes of a big kit (kick, snare, toms,
  hi-hat, ride, crash, china, gong, bells, pads). This is a guess from where
  the hit sits in pitch, how noisy or pitched it is and how long it rings;
  the browser lets you move a hit to another lane by hand.
- the notes of each pitched layer (bass, guitar, vocals ...)
- per beat and layer: loudness, brightness, tail (ring after a hit, i.e.
  reverb / delay / sustain) and grit (noise or distortion)

The browser builds cycles, sections and every view from this, so changing
the cycle length or sam is instant and works the same live and for songs.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from .dsp import DB_CEIL, DB_FLOOR, NBANDS, band_centers

VERSION = 2

# lanes, top to bottom as drawn: metal first, skins, then the low end
LANES = [
    ("crash", "crash / splash"),
    ("china", "china"),
    ("ride", "ride"),
    ("hihat", "hi-hat"),
    ("bell", "bells / cowbell"),
    ("pad", "pads / tabla"),
    ("snare", "snare"),
    ("tom_hi", "high tom"),
    ("tom_lo", "low tom"),
    ("floor", "floor tom"),
    ("kick", "kick"),
    ("gong", "gong"),
]
LANE_IDS = [k for k, _ in LANES]

CENTERS = band_centers(44100.0)        # the band layout is the same for 44.1 and 48 kHz
REGIONS = {                              # Hz
    "L": (40, 120),
    "LM": (120, 400),
    "M": (400, 2000),
    "HM": (2000, 6000),
    "H": (6000, 12000),
}
RMASK = {k: (CENTERS >= a) & (CENTERS < b) for k, (a, b) in REGIONS.items()}
STRUCK = 6.0          # dB rise in a region that counts as a hit there


def spec_db(spec: np.ndarray) -> np.ndarray:
    return DB_FLOOR + spec.astype(np.float32) * ((DB_CEIL - DB_FLOOR) / 255.0)


def read_track(folder: Path, name: str) -> dict:
    js = json.loads((folder / f"{name}.json").read_text())
    n = js["frames"]
    spec = np.fromfile(folder / f"{name}.spec", dtype=np.uint8)[: n * NBANDS].reshape(-1, NBANDS)
    return {"spec": spec, "f0": np.asarray(js["f0"], np.float32), "conf": np.asarray(js["conf"], np.float32),
            "rms": np.asarray(js["rms"], np.float32)}


# ---------------------------------------------------------------- onsets ----
def region_levels(S: np.ndarray) -> dict:
    """Level of each region per frame: dB of its summed power."""
    P = 10 ** (S / 10)
    return {k: 10 * np.log10(P[:, m].sum(axis=1) + 1e-12) for k, m in RMASK.items()}


def novelty(S: np.ndarray) -> tuple[np.ndarray, dict]:
    """Positive spectral change per frame (dB), overall and per region."""
    d = np.zeros_like(S)
    d[1:] = np.maximum(S[1:] - S[:-1], 0)
    reg = {k: d[:, m].mean(axis=1) for k, m in RMASK.items()}
    # each region counts by its own scale, so a quiet hi-hat over a loud kick still shows
    total = sum(v / (np.percentile(v, 99) + 1.0) for v in reg.values())
    return total, reg


def pick_peaks(x: np.ndarray, fps: float, k: float = 1.3, floor: float = 0.25, gap: float = 0.06) -> np.ndarray:
    n = len(x)
    if n < 5:
        return np.zeros(0, int)
    from scipy.ndimage import median_filter
    w = max(3, int(fps * 0.5) | 1)
    thr = median_filter(x, size=w, mode="nearest") * k + floor
    cand = np.nonzero((x[1:-1] > x[:-2]) & (x[1:-1] >= x[2:]) & (x[1:-1] > thr[1:-1]))[0] + 1
    out = []
    g = max(1, int(round(gap * fps)))
    for i in cand:
        if out and i - out[-1] < g:
            if x[i] > x[out[-1]]:
                out[-1] = i
            continue
        out.append(i)
    return np.asarray(out, int)


def _decay(level: np.ndarray, i: int, stop: int, fps: float, limit: float = 3.0) -> float:
    """Seconds for a region to fall 15 dB after the hit at frame i, from the
    slope of its level up to the next hit (stop). A cymbal ringing under the
    next hits still gets its long tail, and beating partials average out."""
    n = len(level)
    a = min(n - 1, i + 1)
    a = a if level[a] >= level[i] else i
    peak = level[a]
    e = min(n, stop, a + int(limit * fps))
    seg = level[a:e]
    if len(seg) < 3:
        return 0.05
    below = np.nonzero(seg < peak - 25)[0]
    if len(below):
        seg = seg[: max(3, below[0] + 1)]
    x = np.arange(len(seg)) / fps
    slope = float(np.polyfit(x, seg, 1)[0])
    if slope >= -15 / limit:
        return limit
    return float(min(limit, max(0.03, 15 / -slope)))


def _peaky(row: np.ndarray, m: np.ndarray) -> float:
    """How pitched a region sounds: its strongest band over the typical one
    (only bands within 40 dB of the top count, so silence doesn't fake it)."""
    v = row[m]
    if not v.size:
        return 0.0
    top = v.max()
    return float(top - np.median(np.maximum(v, top - 40)))


def hit_features(S: np.ndarray, fps: float) -> list:
    """Per detected hit: frame, and per region its level, rise, decay and pitchedness."""
    total, _ = novelty(S)
    lev = region_levels(S)
    peaks = pick_peaks(total, fps)
    ref = {k: float(np.percentile(v, 97)) for k, v in lev.items()}
    out = []
    for n, i in enumerate(peaks):
        j = min(len(S) - 1, i + 1)
        base = max(0, i - 3)
        stop = int(peaks[n + 1]) if n + 1 < len(peaks) else len(S)
        # only the bands that just jumped: what this hit added, not what still rings
        before = S[base:i].min(axis=0) if i > base else S[base]
        jump = np.maximum(S[i], S[j]) - before
        row = np.where(jump >= STRUCK, np.maximum(S[i], S[j]), DB_FLOOR)
        f = {"i": int(i), "row": row, "ref": ref}
        for k in REGIONS:
            pk = float(max(lev[k][i], lev[k][j]))
            pw = 10 ** (row[RMASK[k]] / 10)
            f[k] = {"new": float(10 * np.log10(pw.sum() + 1e-12)), "lev": pk, "rise": pk - float(lev[k][base:i].min() if i > base else lev[k][base]),
                    "dec": _decay(lev[k], i, stop, fps), "peaky": _peaky(row, RMASK[k])}
        out.append(f)
    return out


def classify(f: dict) -> list:
    """Kit lanes for one hit (several when pieces sound together). Levels
    compared here are of what the hit added ("new"), so a cymbal still
    ringing from before doesn't hide or fake anything."""
    top = max(f[k]["new"] for k in REGIONS)
    # a region is struck when it jumps, is loud for that region (its own loud
    # level, so a hi-hat under a kick still counts) and isn't lost under the rest
    on = {k: f[k]["rise"] >= STRUCK and f[k]["lev"] >= f["ref"][k] - 22 and f[k]["new"] >= top - 40
          for k in REGIONS}
    if not any(on.values()) or max(f[k]["rise"] for k in REGIONS if on[k]) < 9:
        return [], 0.0
    row = f["row"]
    lowm = RMASK["L"] | RMASK["LM"]
    sub = np.nonzero(lowm)[0]
    pitch = float(CENTERS[sub[np.argmax(row[sub])]]) if row[sub].max() > DB_FLOOR else 0.0
    L, LM, M, HM, H = (f[k] for k in REGIONS)
    lanes = []
    hi_on = on["HM"] or on["H"]
    hi_noise = hi_on and max(HM["peaky"] if on["HM"] else 0, H["peaky"] if on["H"] else 0) < 18
    hi_dec = max(HM["dec"] if on["HM"] else 0, H["dec"] if on["H"] else 0)
    low_dec = max(L["dec"] if on["L"] else 0, LM["dec"] if on["LM"] else 0)
    low_pitched = max(L["peaky"] if on["L"] else 0, LM["peaky"] if on["LM"] else 0) >= 9

    bellish = (on["M"] and M["new"] >= top - 3 and M["peaky"] >= 18 and not on["H"]
               and M["new"] >= max(L["new"], LM["new"]) + 10)
    snare = on["LM"] and on["HM"] and HM["new"] >= H["new"] - 6 and LM["dec"] < 0.4 and HM["peaky"] < 18
    if bellish:
        lanes.append("bell")
    elif on["L"] or on["LM"]:
        if on["L"] and L["dec"] >= 1.6 and not hi_on:
            lanes.append("gong")
        elif snare:
            lanes.append("snare")
            if on["L"] and L["new"] >= LM["new"] - 3 and 0 < pitch < 110:
                lanes.append("kick")
        elif low_dec >= 0.5 and low_pitched:
            lanes.append("floor" if pitch < 105 else "tom_lo" if pitch < 175 else "tom_hi")
        elif on["L"] and pitch < 135:
            lanes.append("kick")
        elif low_pitched:
            lanes.append("pad")
        else:
            lanes.append("snare")
    # a cymbal under another hit has to be a real part of the sound, not the click of its attack
    hi_real = not lanes or max(HM["new"], H["new"]) >= top - 24
    if hi_real and ((hi_on and "snare" not in lanes) or (hi_on and hi_dec >= 0.8)):
        bright = H["new"] >= HM["new"] - 3
        if hi_dec < 0.3:
            lanes.append("hihat")
        elif not bright and hi_dec >= 0.4:
            lanes.append("china")
        elif H["peaky"] >= 20:
            lanes.append("ride")
        elif hi_dec < 0.6:
            lanes.append("hihat")              # open hat
        else:
            lanes.append("crash")
    if not lanes:
        lanes.append("pad" if on["M"] else "snare")
    return list(dict.fromkeys(lanes)), pitch


def classify_hits(S: np.ndarray, fps: float) -> list:
    """Drum hits as [t, lane, strength, decay, pitch_hz]. A frame can carry
    several lanes at once (kick + hi-hat, snare + crash)."""
    loud = float(np.percentile(S.max(axis=1), 97)) if len(S) else 0.0
    hits = []
    for f in hit_features(S, fps):
        lanes, pitch = classify(f)
        if not lanes:
            continue
        top = max(f[k]["new"] for k in REGIONS)
        strength = float(np.clip((float(f["row"].max()) - (loud - 40)) / 40, 0.05, 1.0))
        dec = max(f[k]["dec"] for k in REGIONS if f[k]["new"] >= top - 15)
        for ln in lanes:
            hits.append([round(f["i"] / fps, 3), ln, round(strength, 2), round(float(dec), 2), round(pitch, 1)])
    return hits


# ----------------------------------------------------------------- beats ----
def tempo(onset_env: np.ndarray, fps: float, lo_bpm=50, hi_bpm=220, prior_bpm=115) -> float:
    """Beat period in frames (float)."""
    x = onset_env - onset_env.mean()
    n = len(x)
    if n < fps * 4:
        return fps * 60 / prior_bpm
    lo, hi = int(fps * 60 / hi_bpm), min(n // 2, int(fps * 60 / lo_bpm) + 1)
    f = np.fft.rfft(x, 2 * n)
    ac = np.fft.irfft(f * np.conj(f))[:hi + 2]
    ac /= ac[0] + 1e-9
    lags = np.arange(lo, hi + 1)
    bpm = 60 * fps / lags
    w = np.exp(-0.5 * (np.log2(bpm / prior_bpm) / 0.9) ** 2)
    score = ac[lo:hi + 1] * w
    k = int(lags[np.argmax(score)])
    a, b, c = ac[k - 1], ac[k], ac[k + 1]
    den = a - 2 * b + c
    shift = 0.5 * (a - c) / den if abs(den) > 1e-9 else 0
    return float(k + np.clip(shift, -0.5, 0.5))


def track_beats(onset_env: np.ndarray, fps: float, period: float, tight: float = 60.0) -> np.ndarray:
    """Ellis-style dynamic programming beat tracker. Returns frame indices."""
    n = len(onset_env)
    if n == 0:
        return np.zeros(0)
    o = onset_env / (onset_env.std() + 1e-9)
    score = o.copy()
    back = np.full(n, -1)
    P = period
    lo, hi = int(round(P / 2)), int(round(2 * P))
    offs = np.arange(lo, hi + 1)
    pen = -tight * np.log(offs / P) ** 2
    for i in range(lo, n):
        js = i - offs
        ok = js >= 0
        if not ok.any():
            continue
        cand = score[js[ok]] + pen[ok]
        k = int(np.argmax(cand))
        if cand[k] > 0:
            score[i] = o[i] + cand[k]
            back[i] = js[ok][k]
    # end on the best score within the last beat
    tail = max(0, n - int(P) - 1)
    i = tail + int(np.argmax(score[tail:]))
    beats = [i]
    while back[i] >= 0:
        i = back[i]
        beats.append(i)
    beats = np.asarray(beats[::-1], float)
    # extend steadily to cover the whole song
    if len(beats) >= 2:
        p0 = beats[1] - beats[0]
        pre = []
        t = beats[0] - p0
        while t >= 0:
            pre.append(t)
            t -= p0
        p1 = beats[-1] - beats[-2]
        post = []
        t = beats[-1] + p1
        while t < n:
            post.append(t)
            t += p1
        beats = np.concatenate([pre[::-1], beats, post])
    return beats


def beat_features(hits: list, beats_t: np.ndarray, sub: int = 4) -> np.ndarray:
    """One vector per beat: strength of each lane in each sub-step."""
    nb = len(beats_t)
    V = np.zeros((nb, len(LANE_IDS) * sub), np.float32)
    if nb < 2:
        return V
    li = {k: n for n, k in enumerate(LANE_IDS)}
    for t, lane, s, *_ in hits:
        b = int(np.searchsorted(beats_t, t, side="right") - 1)
        if b < 0 or b >= nb - 1:
            continue
        frac = (t - beats_t[b]) / (beats_t[b + 1] - beats_t[b])
        q = int(round(frac * sub))
        if q >= sub:
            b, q = b + 1, 0
        if b < nb:
            V[b, li[lane] * sub + q] += s
    return V


def find_cycle(V: np.ndarray, max_len: int = 16) -> tuple[list, int]:
    """Candidate cycle lengths in beats, best first, and sam's beat offset."""
    nb = len(V)
    norm = np.linalg.norm(V, axis=1) + 1e-6
    U = V / norm[:, None]
    scores = {}
    for L in range(2, min(max_len, nb // 3) + 1):
        sims = (U[:-L] * U[L:]).sum(axis=1)
        scores[L] = float(sims.mean())
    if not scores:
        return [{"beats": 4, "score": 0.0}], 0
    best = max(scores.values())
    # a pattern that repeats every 4 also repeats every 8: prefer the shortest
    # that is nearly as good, then list the rest
    order = sorted(scores, key=lambda L: -scores[L])
    first = min(L for L in scores if scores[L] >= 0.9 * best)
    cands = [first] + [L for L in order if L != first]
    out = [{"beats": L, "score": round(scores[L], 3)} for L in cands[:5]]
    # sam: the place in the cycle with the strongest kick, crash and gong
    L = first
    acc = np.zeros(L)
    weight = np.zeros(V.shape[1])
    sub = V.shape[1] // len(LANE_IDS)
    for lane, w in (("kick", 1.0), ("crash", 1.6), ("gong", 1.6), ("china", 0.8)):
        k = LANE_IDS.index(lane)
        weight[k * sub] = w           # on the beat itself
    for b in range(nb):
        acc[b % L] += float(V[b] @ weight)
    return out, int(np.argmax(acc))


# ----------------------------------------------------------------- notes ----
def notes_of(tr: dict, fps: float) -> list:
    """[t, dur, midi, loud] for steady pitched stretches."""
    f0, conf, rms = tr["f0"], tr["conf"], tr["rms"]
    if not len(f0):
        return []
    ref = np.percentile(rms, 95)
    ok = (f0 > 0) & (conf > 0.75) & (rms > max(-58, ref - 30))
    midi = np.where(f0 > 0, 69 + 12 * np.log2(np.maximum(f0, 1) / 440.0), 0)
    out = []
    i, n = 0, len(f0)
    while i < n:
        if not ok[i]:
            i += 1
            continue
        j = i + 1
        while j < n and ok[j] and abs(midi[j] - np.median(midi[i:j])) < 0.6:
            j += 1
        if j - i >= 3:
            m = float(np.median(midi[i:j]))
            out.append([round(i / fps, 3), round((j - i) / fps, 3), round(m, 2), round(float(rms[i:j].max()), 1)])
        i = j
    return out


# --------------------------------------------------------------- texture ----
def texture(tr: dict, beats_f: np.ndarray, fps: float) -> dict:
    """Per beat: loud (dB), bright (Hz), tail (0 dry .. 1 rings on), grit (0 clean .. 1 noisy), on (0..1)."""
    S = spec_db(tr["spec"])
    rms = tr["rms"]
    P = 10 ** (S / 10)
    cen = (P * CENTERS).sum(axis=1) / (P.sum(axis=1) + 1e-20)
    gm = (CENTERS >= 500) & (CENTERS < 8000)
    Pg = P[:, gm]
    flat = np.exp(np.log(Pg + 1e-20).mean(axis=1)) / (Pg.mean(axis=1) + 1e-20)
    ref = np.percentile(rms, 95) if len(rms) else -60
    out = {"loud": [], "bright": [], "tail": [], "grit": [], "on": []}
    n = len(rms)
    for b in range(len(beats_f)):
        a = int(beats_f[b])
        e = int(beats_f[b + 1]) if b + 1 < len(beats_f) else min(n, a + int(fps / 2))
        a, e = max(0, min(n, a)), max(0, min(n, e))
        if e - a < 2:
            for k in out:
                out[k].append(0)
            continue
        r = rms[a:e]
        lo = float(r.mean())
        pk = int(np.argmax(r))
        late = r[pk + max(1, (e - a - pk) // 2):]
        tail = float(np.clip(1 + (late.mean() - r[pk]) / 30, 0, 1)) if len(late) else 0.0
        w = np.clip((r - (ref - 40)) / 40, 0, 1)
        sw = w.sum() + 1e-9
        out["loud"].append(round(lo, 1))
        out["bright"].append(int((cen[a:e] * w).sum() / sw) if sw > 1e-6 else 0)
        out["tail"].append(round(tail, 2))
        out["grit"].append(round(float(np.clip((flat[a:e] * w).sum() / sw * 2.5, 0, 1)), 2))
        out["on"].append(round(float(np.clip((r.max() - (ref - 35)) / 25, 0, 1)), 2))
    return out


# ------------------------------------------------------------------ main ----
def analyse(tracks: dict, fps: float, drum_track: str | None = None) -> dict:
    """tracks: name -> {spec (n, NBANDS) uint8, f0, conf, rms}."""
    names = list(tracks)
    drum_track = drum_track or ("drums" if "drums" in tracks else names[0])
    D = spec_db(tracks[drum_track]["spec"])
    hits = classify_hits(D, fps)
    env, _ = novelty(D)
    # pitched layers help the beat too (bass and guitar attacks), a little
    for name in names:
        if name in (drum_track, "mix"):
            continue
        e2, _ = novelty(spec_db(tracks[name]["spec"]))
        m = min(len(env), len(e2))
        env[:m] += 0.3 * e2[:m]
    period = tempo(env, fps)
    beats_f = track_beats(env, fps, period)
    beats_t = beats_f / fps
    V = beat_features(hits, beats_t)
    cands, sam = find_cycle(V)
    pitched = [n for n in names if n != drum_track and n != "mix"] or [n for n in names if n != "drums"]
    notes = {n: notes_of(tracks[n], fps) for n in pitched}
    tex = {n: texture(tracks[n], beats_f, fps) for n in names}
    # every attack of every track, from the same spectral-change detector as the kit
    # (the live onset detector reports about 35 ms late; this one is within a few ms)
    attacks = {}
    for n in names:
        e, _ = novelty(spec_db(tracks[n]["spec"]))
        top = float(np.percentile(e, 99)) + 1e-9 if len(e) else 1.0
        attacks[n] = [[round(i / fps, 3), round(float(min(1.0, e[i] / top)), 2)] for i in pick_peaks(e, fps)
                      if tracks[n]["rms"][i] > -60]
    dur = max(len(t["rms"]) for t in tracks.values()) / fps
    return {
        "v": VERSION,
        "fps": round(fps, 4),
        "duration": round(dur, 2),
        "lanes": [{"id": k, "name": v} for k, v in LANES],
        "drum_track": drum_track,
        "bpm": round(60 * fps / period, 1),
        "beats": [round(float(t), 3) for t in beats_t],
        "cycle": {"candidates": cands, "beats": cands[0]["beats"], "sam": sam},
        "hits": hits,
        "notes": notes,
        "texture": tex,
        "attacks": attacks,
        "layers": names,
    }


def analyse_song(folder: Path, meta: dict) -> dict:
    """Cached in <song>/pattern.json, keyed by the stem set in use."""
    stem_set = meta.get("stem_set", "split")
    cache = folder / "pattern.json"
    # hand-fixed stems can be re-applied: their analysis files' times are part of the key
    edit = folder / "edit"
    stamp = round(max((p.stat().st_mtime for p in edit.glob("*.json")), default=0.0), 3) if stem_set == "edit" else 0.0
    if cache.exists():
        try:
            j = json.loads(cache.read_text())
            if j.get("v") == VERSION and j.get("stem_set") == stem_set and j.get("stamp", 0.0) == stamp:
                return j
        except Exception:
            pass
    fps = meta["analysis"]["sr"] / meta["analysis"]["hop"]
    tracks = {}
    for name in meta.get("tracks", []):
        src = folder
        if stem_set == "edit" and name != "mix" and (folder / "edit" / f"{name}.json").exists():
            src = folder / "edit"
        tracks[name] = read_track(src, name)
    if len(tracks) > 1:
        tracks.pop("mix", None) if "drums" in tracks else None
    out = analyse(tracks, fps)
    out["stem_set"] = stem_set
    out["stamp"] = stamp
    cache.write_text(json.dumps(out, separators=(",", ":")))
    return out


# ----------------------------------------------------- your own marks ----
def load_user(folder: Path) -> dict:
    p = folder / "pattern_user.json"
    if p.exists():
        try:
            return json.loads(p.read_text())
        except Exception:
            pass
    return {"marks": [], "fixes": [], "cycle": None}


def clean_user(d: dict) -> dict:
    def num(v, lo=-1e6, hi=1e6, default=0.0):
        try:
            v = float(v)
        except (TypeError, ValueError):
            return default
        return default if not np.isfinite(v) else float(min(hi, max(lo, v)))

    marks = []
    for m in (d.get("marks") or [])[:2000]:
        if not isinstance(m, dict):
            continue
        lanes = [str(x)[:24] for x in (m.get("lanes") or [])][:40]
        marks.append({"id": str(m.get("id", ""))[:40], "label": str(m.get("label", ""))[:200],
                      "color": str(m.get("color", "#ffd166"))[:16], "t0": num(m.get("t0")), "t1": num(m.get("t1")),
                      "lanes": lanes, "note": str(m.get("note", ""))[:2000]})
    fixes = []
    for f in (d.get("fixes") or [])[:20000]:
        if not isinstance(f, dict):
            continue
        to = f.get("to")
        fixes.append({"t": num(f.get("t")), "from": str(f.get("from") or "")[:24],
                      "to": None if to in (None, "") else str(to)[:24], "s": num(f.get("s", 0.7), 0, 1, 0.7)})
    cyc = d.get("cycle")
    if isinstance(cyc, dict):
        cyc = {"beats": int(num(cyc.get("beats"), 0, 64, 0)), "sam": int(num(cyc.get("sam"), -1, 63, -1)),
               "sub": int(num(cyc.get("sub"), 1, 8, 4)), "mul": num(cyc.get("mul"), 0.25, 4, 1.0),
               "taal": str(cyc.get("taal") or "")[:40], "show": int(num(cyc.get("show"), 1, 8, 1))}
    else:
        cyc = None
    return {"marks": marks, "fixes": fixes, "cycle": cyc}


def save_user(folder: Path, d: dict) -> dict:
    d = clean_user(d)
    tmp = folder / "pattern_user.json.tmp"
    tmp.write_text(json.dumps(d, indent=1))
    tmp.replace(folder / "pattern_user.json")
    return d


def analyse_live(rec: dict) -> dict:
    """Pattern of the last minutes of live playing. Times are the live clock."""
    tr = {k: rec[k] for k in ("spec", "f0", "conf", "rms")}
    out = analyse({"you": tr}, rec["fps"], drum_track="you")
    dt = rec["t0"]
    out["beats"] = [round(t + dt, 3) for t in out["beats"]]
    for h in out["hits"]:
        h[0] = round(h[0] + dt, 3)
    out["notes"] = {k: [[round(n[0] + dt, 3)] + n[1:] for n in v] for k, v in out["notes"].items()}
    out["attacks"] = {k: [[round(a[0] + dt, 3), a[1]] for a in v] for k, v in out["attacks"].items()}
    out["start"] = round(dt, 3)
    out["duration"] = round(out["duration"] + dt, 2)
    return out
