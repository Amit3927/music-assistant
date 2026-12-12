"""Hands-on stem isolation: you mark parts of the sound and say where they belong.

The machine split (Demucs) is a first guess. Here you correct it by drawing
boxes on the time x frequency picture and choosing what happens inside:

  give       everything in the box goes to the chosen stem
             (optionally only what another stem holds there)
  take       the chosen stem gives up what is in the box; it goes to the
             other stems in proportion to what they already hold there,
             or to one stem you name
  hits only  inside the box the chosen stem keeps its sharp attacks and
             gives away the sustained, ringing part (guitar, cymbal wash...)
  pull hits  the sharp attacks other stems hold inside the box move into
             the chosen stem (the snare that leaked into "other", say)

Quality: no sound is ever re-synthesised or re-encoded on the way.
Each stem is turned into short overlapping slices (STFT) whose inverse gives
back the exact samples, so where there is no box the output equals the input
sample for sample, and inside a box sound only moves from one stem to another:
the stems still add up to what they added up to before. Edges of boxes are
feathered so no clicks appear. Results are saved as 24-bit FLAC (lossless)
next to a browser copy, and you can export any stem or time range as a 24-bit
WAV at the song's own sample rate.

Nothing is changed in place: the machine split stays on disk, the edit list is
a small JSON file, and the edited stems live in their own folder.

Run as a helper process to apply edits to a whole song:
    python -m app.isolate <library folder> <song id>
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import threading
import time
import traceback
from pathlib import Path

import numpy as np

N_FFT = 2048
HOP = 512
CTX = 8                       # frames of context each side, for the hit/sustain split
BATCH = 384                   # frames per batch (bounded memory on long songs)
PAD_S = 0.6                   # seconds kept untouched around every box
ACTIONS = ("give", "take", "hits", "pull_hits")
REST = "_rest"                # what the machine split left out (mix minus all stems)


def _window(n: int) -> np.ndarray:
    return np.sqrt(0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)).astype(np.float32)


WIN = _window(N_FFT)
WSUM = float(sum(np.roll(WIN * WIN, j * HOP) for j in range(N_FFT // HOP))[0])   # = 2.0


# ---------------------------------------------------------------- sources

def stem_file(folder: Path, name: str) -> Path | None:
    for p in (folder / "stems" / f"{name}.flac", folder / "stems" / f"{name}.ogg"):
        if p.exists():
            return p
    return None


def _two_ch(a: np.ndarray) -> np.ndarray:
    if a.ndim == 1:
        a = a[:, None]
    if a.shape[1] == 1:
        a = np.repeat(a, 2, axis=1)
    return np.ascontiguousarray(a[:, :2], dtype=np.float32)


class Workspace:
    """The song's mix (from the original file) and its machine-split stems,
    all at the original sample rate, in memory."""

    def __init__(self, folder: Path, status=None):
        import soundfile as sf
        from scipy.signal import resample_poly
        from .library import load_audio
        status = status or (lambda *a: None)
        self.folder = folder
        meta = json.loads((folder / "meta.json").read_text())
        self.meta = meta
        self.stems = [t for t in meta.get("tracks", []) if t != "mix"]
        if not self.stems:
            raise RuntimeError("This song has no stems yet. Load it again with 'split into stems' ticked.")
        status("Reading the original file")
        mix, sr = load_audio(folder / meta["original"])
        self.sr = int(sr)
        self.mix = _two_ch(mix)
        n = len(self.mix)
        self.src: dict[str, np.ndarray] = {}
        for name in self.stems:
            status(f"Reading the {name} stem")
            p = stem_file(folder, name)
            if p is None:
                raise RuntimeError(f"The {name} stem file is missing.")
            data, ssr = sf.read(str(p), dtype="float32", always_2d=True)
            if int(ssr) != self.sr:
                g = np.gcd(int(ssr), self.sr)
                data = resample_poly(data, self.sr // g, int(ssr) // g, axis=0)
            data = _two_ch(data)
            if len(data) < n:
                data = np.concatenate([data, np.zeros((n - len(data), 2), np.float32)])
            self.src[name] = data[:n]
        rest = self.mix.copy()
        for name in self.stems:
            rest -= self.src[name]
        self.src[REST] = rest
        self.n = n

    @property
    def duration(self) -> float:
        return self.n / self.sr


# ---------------------------------------------------------------- ops

def clean_ops(ops: list, stems: list[str]) -> list[dict]:
    """Validates an edit list coming from the page."""
    out = []
    for i, o in enumerate(ops or []):
        if not isinstance(o, dict):
            continue
        act = o.get("action")
        stem = o.get("stem")
        if act not in ACTIONS or stem not in stems:
            continue
        other = o.get("other")
        if other not in stems or other == stem:
            other = None

        def num(k, lo=None, hi=None):
            v = o.get(k)
            if v is None:
                return None
            v = float(v)
            if lo is not None:
                v = max(lo, v)
            if hi is not None:
                v = min(hi, v)
            return v
        t0, t1 = num("t0", 0), num("t1", 0)
        f0, f1 = num("f0", 0), num("f1", 0)
        if t0 is not None and t1 is not None and t1 < t0:
            t0, t1 = t1, t0
        if f0 is not None and f1 is not None and f1 < f0:
            f0, f1 = f1, f0
        out.append({
            "id": str(o.get("id") or i)[:40],
            "on": bool(o.get("on", True)),
            "action": act, "stem": stem, "other": other,
            "t0": t0, "t1": t1, "f0": f0, "f1": f1,
            "strength": num("strength", 0, 1) if o.get("strength") is not None else 1.0,
            "feather_ms": num("feather_ms", 0, 500) if o.get("feather_ms") is not None else 30.0,
            "feather_oct": num("feather_oct", 0, 2) if o.get("feather_oct") is not None else 0.1,
            "note": str(o.get("note") or "")[:200],
        })
    return out


def _ramp(x, lo, hi, feather, log=False):
    """1 inside [lo, hi], falling to 0 over `feather` outside it."""
    if log:
        x = np.log2(np.maximum(x, 1.0))
        lo = None if lo is None else np.log2(max(lo, 1.0))
        hi = None if hi is None else np.log2(max(hi, 1.0))
    m = np.ones_like(x, dtype=np.float32)
    f = max(feather, 1e-6)
    if lo is not None:
        m = np.minimum(m, np.clip((x - (lo - f)) / f, 0, 1))
    if hi is not None:
        m = np.minimum(m, np.clip(((hi + f) - x) / f, 0, 1))
    return m.astype(np.float32)


def _hpss_mask(mag: np.ndarray) -> np.ndarray:
    """Share of each cell that is a hit (sharp in time, wide in frequency)
    rather than a sustained tone. mag: (frames, bins)."""
    from scipy.ndimage import median_filter
    h = median_filter(mag, size=(17, 1), mode="nearest")
    p = median_filter(mag, size=(1, 17), mode="nearest")
    p2, h2 = p * p, h * h
    return (p2 / (p2 + h2 + 1e-12)).astype(np.float32)


def _spread(X: dict, names: list[str], frm: str, m: np.ndarray, to: str | None):
    """Move m (complex, frames x ch x bins) out of `frm` into `to`, or into the
    other stems in proportion to what they already hold in each cell."""
    X[frm] -= m
    if to:
        X[to] += m
        return
    others = [j for j in names if j != frm]
    if not others:
        X[REST] += m
        return
    pw = [np.mean(np.abs(X[j]) ** 2, axis=1, keepdims=True) for j in others]
    tot = sum(pw)
    empty = tot < 1e-14
    fallback = "other" if "other" in others else others[-1]
    for j, w in zip(others, pw):
        share = np.where(empty, 1.0 if j == fallback else 0.0, w / np.maximum(tot, 1e-14))
        X[j] += m * share.astype(np.float32)


def _apply_ops(X: dict, names: list[str], ops: list[dict], t: np.ndarray, f: np.ndarray,
               core: slice, nyq: float):
    """X: name -> complex (frames, ch, bins) including context frames.
    Changes only the `core` frames."""
    hp_cache = {}
    for op in ops:
        R = (_ramp(t[core], op["t0"], op["t1"], op["feather_ms"] / 1000)[:, None]
             * _ramp(f, op["f0"] if op["f0"] else None,
                     op["f1"] if op["f1"] and op["f1"] < nyq else None, op["feather_oct"], log=True)[None, :])
        R *= op["strength"]
        if not R.any():
            continue
        R3 = R[:, None, :]
        k, other, act = op["stem"], op["other"], op["action"]
        if act == "give":
            srcs = [other] if other else [j for j in list(names) + [REST] if j != k]
            for j in srcs:
                m = X[j][core] * R3
                X[j][core] -= m
                X[k][core] += m
        elif act == "take":
            m = X[k][core] * R3
            sub = {j: X[j][core] for j in list(names) + [REST]}
            _spread(sub, names, k, m, other)
        elif act in ("hits", "pull_hits"):
            def hit_share(j):
                # recomputed after each op that changed j: the split follows the edits
                key = (j, id(op))
                if key not in hp_cache:
                    mag = np.mean(np.abs(X[j]), axis=1)
                    hp_cache[key] = _hpss_mask(mag)[core][:, None, :]
                return hp_cache[key]
            if act == "hits":
                m = X[k][core] * R3 * (1 - hit_share(k))
                sub = {j: X[j][core] for j in list(names) + [REST]}
                _spread(sub, names, k, m, other)
            else:
                srcs = [other] if other else [j for j in names if j != k]
                for j in srcs:
                    m = X[j][core] * R3 * hit_share(j)
                    X[j][core] -= m
                    X[k][core] += m


def _spans(ops, sr, n):
    """Sample ranges any edit can touch, padded and merged."""
    out = []
    for op in ops:
        a = 0 if op["t0"] is None else int((op["t0"] - op["feather_ms"] / 1000 - PAD_S) * sr)
        b = n if op["t1"] is None else int((op["t1"] + op["feather_ms"] / 1000 + PAD_S) * sr)
        out.append([max(0, a), min(n, b)])
    out.sort()
    merged = []
    for a, b in out:
        if merged and a <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], b)
        elif b > a:
            merged.append([a, b])
    return merged


def render(ws: Workspace, ops: list[dict], a: int = 0, b: int | None = None,
           progress=None) -> dict[str, np.ndarray]:
    """Returns name -> stereo float32 samples [a, b) after the edits."""
    b = ws.n if b is None else b
    ops = [o for o in ops if o["on"]]
    names = ws.stems
    out = {k: ws.src[k][a:b].copy() for k in names + [REST]}
    spans = []
    pad = int(PAD_S * ws.sr)
    for s0, s1 in _spans(ops, ws.sr, ws.n):
        s0, s1 = max(s0, a - pad), min(s1, b + pad)
        if s1 > s0:
            spans.append((s0, s1))
    total = sum(s1 - s0 for s0, s1 in spans) or 1
    done = 0
    f = np.fft.rfftfreq(N_FFT, 1 / ws.sr).astype(np.float32)
    nyq = ws.sr / 2
    for s0, s1 in spans:
        # frame i starts at sample p0 + i*HOP; every sample in [s0, s1) gets full overlap
        # on one grid for the whole song, so a short preview sounds exactly like the full render
        p0 = ((s0 - N_FFT) // HOP) * HOP
        nfr = (s1 - p0) // HOP + 1
        lo, hi = max(s0, a), min(s1, b)
        # overlap-add in HOP-sized blocks; block q covers samples p0 + q*HOP ...
        # Only blocks every frame has reached are written out, so memory stays small.
        carry = {k: np.zeros((3, HOP, 2), np.float32) for k in out}
        for i0 in range(0, nfr, BATCH):
            i1 = min(nfr, i0 + BATCH)
            e0, e1 = max(0, i0 - CTX), min(nfr, i1 + CTX)
            starts = p0 + np.arange(e0, e1) * HOP
            X = {k: _frames_fft(ws.src[k], starts) for k in out}
            t = ((starts + N_FFT / 2) / ws.sr).astype(np.float32)
            core = slice(i0 - e0, i1 - e0)
            _apply_ops(X, names, ops, t, f, core, nyq)
            nb = i1 - i0
            for k in out:
                y = np.fft.irfft(X[k][core], n=N_FFT, axis=-1).astype(np.float32) * WIN   # (nb, 2, N)
                buf = np.zeros((nb + 3, HOP, 2), np.float32)
                buf[:3] += carry[k]
                for j in range(4):
                    buf[j:j + nb] += y[:, :, j * HOP:(j + 1) * HOP].transpose(0, 2, 1)
                carry[k] = buf[nb:].copy()
                q0 = p0 + i0 * HOP                      # first sample of the finished blocks
                w0, w1 = max(lo, q0), min(hi, q0 + nb * HOP)
                if w1 > w0:
                    flat = buf[:nb].reshape(-1, 2)
                    out[k][w0 - a:w1 - a] = flat[w0 - q0:w1 - q0] / WSUM
            del X
            done += nb * HOP
            if progress:
                progress(min(1.0, done / total))
    return out


def _frames_fft(x: np.ndarray, starts: np.ndarray) -> np.ndarray:
    """complex64 (frames, 2, bins) for frames starting at `starts` (may run off either end)."""
    n = len(x)
    lo, hi = int(starts[0]), int(starts[-1]) + N_FFT
    seg = np.zeros((hi - lo, 2), np.float32)
    a, b = max(0, lo), min(n, hi)
    if b > a:
        seg[a - lo:b - lo] = x[a:b]
    from numpy.lib.stride_tricks import sliding_window_view
    fr = sliding_window_view(seg, N_FFT, axis=0)[::HOP]       # (frames, 2, N_FFT)
    return np.fft.rfft(fr * WIN, axis=-1).astype(np.complex64)


# ---------------------------------------------------------------- files

def ops_path(folder: Path) -> Path:
    return folder / "isolate.json"


def load_ops(folder: Path) -> list:
    p = ops_path(folder)
    if p.exists():
        try:
            return json.loads(p.read_text()).get("ops", [])
        except Exception:
            return []
    return []


def save_ops(folder: Path, ops: list):
    p = ops_path(folder)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps({"ops": ops}, indent=1))
    tmp.replace(p)


def write_flac(path: Path, data: np.ndarray, sr: int, block: int = 65536):
    import soundfile as sf
    with sf.SoundFile(str(path), "w", samplerate=int(sr), channels=data.shape[1], format="FLAC", subtype="PCM_24") as fh:
        for i in range(0, len(data), block):
            fh.write(np.clip(data[i:i + block], -1, 1))


def write_wav24(path: Path, data: np.ndarray, sr: int, block: int = 65536):
    import soundfile as sf
    with sf.SoundFile(str(path), "w", samplerate=int(sr), channels=data.shape[1], format="WAV", subtype="PCM_24") as fh:
        for i in range(0, len(data), block):
            fh.write(np.clip(data[i:i + block], -1, 1))


def edit_state(folder: Path) -> dict:
    p = folder / "edit" / "state.json"
    if p.exists():
        try:
            return json.loads(p.read_text())
        except Exception:
            pass
    return {"state": "none"}


def _set_state(folder: Path, **kw):
    d = folder / "edit"
    d.mkdir(exist_ok=True)
    st = edit_state(folder)
    st.update(kw)
    tmp = d / f"state.{os.getpid()}.tmp"
    tmp.write_text(json.dumps(st))
    for attempt in range(40):
        try:
            tmp.replace(d / "state.json")
            return
        except PermissionError:
            time.sleep(0.05)


def _swap_in(new: Path, old: Path):
    """Replace old/ with new/. On Windows a folder can't be renamed while the
    app is serving one of its files, so wait a little, then copy file by file."""
    trash = old.with_name("edit.old")
    for attempt in range(20):
        try:
            shutil.rmtree(trash, ignore_errors=True)
            if old.exists():
                old.rename(trash)
            new.rename(old)
            shutil.rmtree(trash, ignore_errors=True)
            return
        except OSError:
            if trash.exists() and not old.exists():
                trash.rename(old)
            time.sleep(0.25)
    old.mkdir(exist_ok=True)
    keep = {p.name for p in new.iterdir()} | {"state.json"}
    for p in new.iterdir():
        shutil.copyfile(p, old / p.name)
    for p in old.iterdir():
        if p.name not in keep:
            try:
                p.unlink()
            except OSError:
                pass
    shutil.rmtree(new, ignore_errors=True)


def apply_to_song(folder: Path):
    """Renders the whole song with the saved edits into edit.new/, analyses
    the stems that changed, then swaps it in as edit/."""
    from .library import ANALYSIS_SR, analyse_track, to_mono_44k, write_ogg
    t_start = time.time()

    def stage(msg, p=0.0):
        print(f"  [isolate] {msg}", flush=True)
        _set_state(folder, state="working", message=msg, progress=round(p, 3))

    stage("Reading the song")
    ws = Workspace(folder, status=lambda m: stage(m))
    raw = load_ops(folder)
    ops = clean_ops(raw, ws.stems)
    stage("Moving sound between stems")
    out = render(ws, ops, progress=lambda p: stage(f"Moving sound between stems ({round(p * 100)}%)", p * 0.4))
    new = folder / "edit.new"
    shutil.rmtree(new, ignore_errors=True)
    new.mkdir()
    changed = [k for k in ws.stems if float(np.max(np.abs(out[k] - ws.src[k]), initial=0)) > 1e-5]
    for i, k in enumerate(changed):
        stage(f"Saving {k} (lossless)", 0.4 + 0.1 * i / max(1, len(changed)))
        write_flac(new / f"{k}.flac", out[k], ws.sr)
        write_ogg(new / f"{k}.ogg", np.clip(out[k], -1, 1), ws.sr)
    for i, k in enumerate(changed):
        base = 0.5 + 0.5 * i / max(1, len(changed))
        stage(f"Analysing {k} ({i + 1}/{len(changed)})", base)
        analyse_track(to_mono_44k(out[k], ws.sr), new, k,
                      progress=lambda p, base=base: _set_state(folder, progress=round(base + 0.5 * p / max(1, len(changed)), 3)))
    (new / "ops.json").write_text(json.dumps({"ops": raw}))
    old = folder / "edit"
    # keep the status file while swapping
    st = edit_state(folder)
    _swap_in(new, old)
    took = int(time.time() - t_start)
    _set_state(folder, **{**st, "state": "ready", "progress": 1.0, "changed": changed,
                          "applied": time.time(), "message": f"Applied {len([o for o in ops if o['on']])} edits in {took // 60}:{took % 60:02d}. Changed: {', '.join(changed) or 'nothing'}."})
    # the player now uses the edited stems
    meta_p = folder / "meta.json"
    meta = json.loads(meta_p.read_text())
    meta["stem_set"] = "edit"
    tmp = meta_p.with_suffix(".iso.tmp")
    tmp.write_text(json.dumps(meta, indent=1))
    tmp.replace(meta_p)
    return changed


def main() -> int:
    root, sid = Path(sys.argv[1]), sys.argv[2]
    folder = root / sid
    try:
        apply_to_song(folder)
        return 0
    except Exception as e:
        traceback.print_exc()
        _set_state(folder, state="error", message=f"Couldn't apply the edits: {str(e)[:300]}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
