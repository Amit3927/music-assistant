"""Signal processing core: one Analyzer turns audio hops into frames.

Every frame carries the same fields, whether it comes from the laptop mic
live or from a reference song offline, so the browser views treat both alike:

- spec: a log-frequency spectrum (NBANDS bytes, 0..255 over DB_FLOOR..DB_CEIL)
- f0 / conf: fundamental pitch (YIN) and how periodic the sound is
- overtones: strength of harmonics 1..N_HARM and how far each sits from k*f0
- onset: a new attack (strum, tap, spoken bol) and its rough "voice"
"""
from __future__ import annotations

import numpy as np

HOP = 1024
NFFT = 4096          # analysis window
NPAD = 8192          # zero padded FFT for finer peak positions
NBANDS = 320
FMIN_BAND = 40.0
FMAX_BAND = 12000.0
DB_FLOOR = -100.0
DB_CEIL = -10.0
N_HARM = 16

# Onset voices, used by the rhythm views.
VOICE_LOW = 0    # thump: table knock, "dha", "ge", low string
VOICE_RING = 1   # pitched/ringing: strum, "na", "tin"
VOICE_CLICK = 2  # dry and noisy: knuckle click, "ka", "te"


def band_edges(sr: float, nbands: int = NBANDS) -> np.ndarray:
    fmax = min(FMAX_BAND, sr / 2 * 0.95)
    return np.geomspace(FMIN_BAND, fmax, nbands + 1)


def band_centers(sr: float, nbands: int = NBANDS) -> np.ndarray:
    e = band_edges(sr, nbands)
    return np.sqrt(e[:-1] * e[1:])


def yin(x: np.ndarray, sr: float, fmin: float = 60.0, fmax: float = 1400.0,
        threshold: float = 0.15) -> tuple[float, float]:
    """YIN pitch estimate. Returns (f0 Hz or 0.0, confidence 0..1)."""
    n = len(x)
    w = n // 2
    tau_min = max(2, int(sr / fmax))
    tau_max = min(w - 1, int(sr / fmin))
    if tau_max <= tau_min + 2:
        return 0.0, 0.0
    x = x.astype(np.float64)
    size = 1 << int(np.ceil(np.log2(2 * n)))
    fx = np.fft.rfft(x, size)
    fw = np.fft.rfft(x[:w], size)
    corr = np.fft.irfft(fx * np.conj(fw), size)[: tau_max + 2]
    cum = np.concatenate(([0.0], np.cumsum(x * x)))
    taus = np.arange(tau_max + 2)
    e1 = cum[w]
    e2 = cum[taus + w] - cum[taus]
    d = e1 + e2 - 2.0 * corr
    d[0] = 0.0
    d = np.maximum(d, 0.0)
    cmnd = np.ones_like(d)
    running = np.cumsum(d[1:])
    running[running == 0] = 1e-12
    cmnd[1:] = d[1:] * np.arange(1, len(d)) / running

    seg = cmnd[tau_min: tau_max + 1]
    below = np.nonzero(seg < threshold)[0]
    if len(below):
        i = below[0] + tau_min
        while i + 1 <= tau_max and cmnd[i + 1] < cmnd[i]:
            i += 1
    else:
        i = int(np.argmin(seg)) + tau_min
        if cmnd[i] > 0.35:
            return 0.0, float(max(0.0, 1.0 - cmnd[i]))
    # parabolic interpolation around the dip
    if 1 <= i < len(cmnd) - 1:
        a, b, c = cmnd[i - 1], cmnd[i], cmnd[i + 1]
        denom = a - 2 * b + c
        shift = 0.5 * (a - c) / denom if abs(denom) > 1e-12 else 0.0
    else:
        shift = 0.0
    tau = i + float(np.clip(shift, -1, 1))
    return float(sr / tau), float(np.clip(1.0 - cmnd[i], 0.0, 1.0))


class Analyzer:
    """Streaming analyzer. Feed it HOP samples at a time with process()."""

    def __init__(self, sr: float, gate_db: float = -58.0):
        self.sr = float(sr)
        self.gate_db = gate_db
        self.buf = np.zeros(NFFT, dtype=np.float32)
        self.window = np.hanning(NFFT).astype(np.float32)
        self.win_sum = float(self.window.sum())
        self.freqs = np.fft.rfftfreq(NPAD, 1.0 / self.sr)
        self.df = self.freqs[1]
        edges = band_edges(self.sr)
        self._lo = np.clip(np.floor(edges[:-1] / self.df).astype(int), 0, len(self.freqs) - 1)
        self._hi = np.clip(np.ceil(edges[1:] / self.df).astype(int), 0, len(self.freqs) - 1)
        self._hi = np.maximum(self._hi, self._lo + 1)
        self._flux_bins = int(min(8000.0, self.sr / 2) / self.df)
        self.prev_logmag = None
        self.flux_hist: list[float] = []
        self.flux_prev = [0.0, 0.0]
        self.frame_idx = 0
        self.last_onset_frame = -1000
        self._pending = None  # features of previous frame, to classify a peak one frame late
        self._onset_levels: list[float] = []
        self.low_bin = int(300 / self.df)
        self.mid_bin = int(2000 / self.df)

    def time(self) -> float:
        return self.frame_idx * HOP / self.sr

    def process(self, hop: np.ndarray) -> dict:
        hop = np.asarray(hop, dtype=np.float32)
        n = len(hop)
        self.buf = np.roll(self.buf, -n)
        self.buf[-n:] = hop
        x = self.buf
        t = self.time()
        self.frame_idx += 1

        rms = float(np.sqrt(np.mean(x[-HOP:] ** 2)) + 1e-12)
        rms_db = 20 * np.log10(rms)

        spec_c = np.fft.rfft(x * self.window, NPAD)
        mag = np.abs(spec_c) * (2.0 / self.win_sum)
        bands = self._bands(mag)
        bands_db = 20 * np.log10(bands + 1e-12)
        spec = np.clip((bands_db - DB_FLOOR) / (DB_CEIL - DB_FLOOR) * 255, 0, 255).astype(np.uint8)

        power = mag[: self._flux_bins] ** 2
        total = float(power.sum()) + 1e-20
        centroid = float((self.freqs[: self._flux_bins] * power).sum() / total)

        voiced = rms_db > self.gate_db
        f0, conf = 0.0, 0.0
        overtones = []
        if voiced:
            f0, conf = yin(x[-2048:], self.sr)
            if f0 > 0 and conf > 0.6:
                overtones = self._overtones(mag, f0)
            else:
                f0 = 0.0

        onset = self._onset(mag, rms_db, power, total)

        chroma, bass = None, None
        if voiced:
            chroma, bass = self._chroma(mag)

        return {
            "t": round(t, 4),
            "rms": round(rms_db, 1),
            "spec": spec,
            "f0": round(f0, 2),
            "conf": round(conf, 3),
            "centroid": round(centroid, 1),
            "ot": overtones,
            "onset": onset,
            "chroma": chroma,
            "bass": bass,
        }

    def _chroma(self, mag: np.ndarray):
        """Energy in each of the 12 pitch classes (0 = C), max = 1, from the
        spectral peaks between 55 Hz and 2.1 kHz; and the bass note, the
        pitch class of the lowest strong peak below 260 Hz (or None)."""
        lo, hi = int(55 / self.df), int(2100 / self.df)
        m = mag[lo - 1: hi + 2]
        inner = (m[1:-1] > m[:-2]) & (m[1:-1] >= m[2:])
        idx = np.nonzero(inner)[0] + 1
        if len(idx) == 0:
            return None, None
        top = m[idx].max()
        idx = idx[m[idx] > 0.04 * top]
        a, b, c = np.log(m[idx - 1] + 1e-12), np.log(m[idx] + 1e-12), np.log(m[idx + 1] + 1e-12)
        den = a - 2 * b + c
        shift = np.where(np.abs(den) > 1e-12, 0.5 * (a - c) / np.where(den == 0, 1, den), 0.0)
        freqs = (idx + lo - 1 + np.clip(shift, -1, 1)) * self.df
        pcs = np.mod(np.round(12 * np.log2(freqs / 440.0) + 69), 12).astype(int)
        w = m[idx]
        chroma = np.bincount(pcs, weights=w, minlength=12)
        chroma /= chroma.max()
        bass = None
        low = freqs < 260
        if low.any():
            strong = low & (w > 0.3 * w[low].max())
            bass = int(pcs[strong][np.argmin(freqs[strong])])
        return [round(float(v), 3) for v in chroma], bass

    def _bands(self, mag: np.ndarray) -> np.ndarray:
        out = np.empty(NBANDS, dtype=np.float64)
        for i in range(NBANDS):
            out[i] = mag[self._lo[i]: self._hi[i]].max()
        return out

    def _overtones(self, mag: np.ndarray, f0: float) -> list:
        out = []
        ref = None
        for k in range(1, N_HARM + 1):
            fk = k * f0
            if fk > self.sr / 2 * 0.9:
                break
            lo = int(fk * 2 ** (-50 / 1200) / self.df)
            hi = int(np.ceil(fk * 2 ** (50 / 1200) / self.df)) + 1
            seg = mag[lo:hi]
            if len(seg) < 3:
                continue
            j = int(np.argmax(seg))
            p = lo + j
            if 0 < p < len(mag) - 1:
                a, b, c = np.log(mag[p - 1] + 1e-12), np.log(mag[p] + 1e-12), np.log(mag[p + 1] + 1e-12)
                den = a - 2 * b + c
                shift = 0.5 * (a - c) / den if abs(den) > 1e-12 else 0.0
            else:
                shift = 0.0
            fpk = (p + float(np.clip(shift, -1, 1))) * self.df
            db = float(20 * np.log10(mag[p] + 1e-12))
            if ref is None:
                ref = db
            cents = float(1200 * np.log2(fpk / fk)) if fpk > 0 else 0.0
            out.append([k, round(db, 1), round(cents, 1)])
        return out

    def _strength(self, rms_db: float) -> float:
        """Loudness of a strike relative to the recent ones (0.6 = typical),
        so accents stand out whether you play soft or loud."""
        lv = self._onset_levels
        lv.append(rms_db)
        if len(lv) > 24:
            lv.pop(0)
        ref = float(np.median(lv))
        return float(np.clip(0.6 + (rms_db - ref) / 12.0, 0.1, 1.0))

    def _onset(self, mag, rms_db, power, total):
        logmag = np.log1p(100.0 * mag[: self._flux_bins])
        if self.prev_logmag is None:
            self.prev_logmag = logmag
            return None
        flux = float(np.maximum(logmag - self.prev_logmag, 0.0).mean())
        self.prev_logmag = logmag

        feats = {
            "low": float(power[: self.low_bin].sum() / total),
            "high": float(power[self.mid_bin:].sum() / total),
            "flat": float(np.exp(np.mean(np.log(power[1:] + 1e-20))) / (np.mean(power[1:]) + 1e-20)),
            "rms": rms_db,
        }

        hist = self.flux_hist
        hist.append(flux)
        if len(hist) > 24:
            hist.pop(0)
        thr = float(np.median(hist)) * 1.6 + 0.02

        p2, p1 = self.flux_prev
        result = None
        # peak at the previous frame: rising into it, falling after it
        if (p1 > p2 and p1 >= flux and p1 > thr
                and self._pending is not None and self._pending["rms"] > self.gate_db
                and self.frame_idx - 1 - self.last_onset_frame >= 3):
            self.last_onset_frame = self.frame_idx - 1
            f = self._pending
            if f["low"] > 0.45:
                voice = VOICE_LOW
            elif f["flat"] > 0.25 or f["high"] > 0.5:
                voice = VOICE_CLICK
            else:
                voice = VOICE_RING
            result = {
                "t": round((self.frame_idx - 1) * HOP / self.sr, 4),
                "voice": voice,
                "strength": round(self._strength(f["rms"]), 3),
            }
        self.flux_prev = [p1, flux]
        self._pending = feats
        return result


def pack_overtones(ot: list) -> np.ndarray:
    """16 amplitude bytes (dB above floor) + 16 signed cents bytes, for offline storage."""
    amp = np.zeros(N_HARM, dtype=np.uint8)
    cents = np.zeros(N_HARM, dtype=np.int8)
    for k, db, c in ot:
        amp[k - 1] = int(np.clip((db - DB_FLOOR) / (0 - DB_FLOOR) * 255, 1, 255))
        cents[k - 1] = int(np.clip(round(c), -127, 127))
    return np.concatenate([amp, cents.view(np.uint8)])


def suggest_sa(f0s: np.ndarray, weights: np.ndarray) -> dict:
    """Guess Sa from a pitch histogram: the pitch class that, together with
    its Pa and Ma, holds the most weight. Returns pitch class (0 = C) and a
    12-bin profile in semitones from C."""
    f0s = np.asarray(f0s, dtype=float)
    weights = np.asarray(weights, dtype=float)
    ok = f0s > 0
    if ok.sum() < 10:
        return {"pc": None, "profile": [0.0] * 12}
    midi = 69 + 12 * np.log2(f0s[ok] / 440.0)
    pcs = np.mod(np.round(midi), 12).astype(int)
    prof = np.bincount(pcs, weights=weights[ok], minlength=12).astype(float)
    if prof.sum() > 0:
        prof /= prof.sum()
    scores = [prof[t] + 0.6 * prof[(t + 7) % 12] + 0.25 * prof[(t + 5) % 12] for t in range(12)]
    return {"pc": int(np.argmax(scores)), "profile": [round(float(p), 4) for p in prof]}
