"""Stem separation with Demucs, on the CPU, fully on this machine.

Optional: install with `requirements-stems.txt`. The model weights (about
80 MB) download once on first use and are cached; after that it runs offline.
"""
from __future__ import annotations

import importlib.util
import os
from pathlib import Path
from typing import Callable

import numpy as np

DEFAULT_MODEL = "htdemucs_6s"   # drums, bass, other, vocals, guitar, piano


def available() -> bool:
    return importlib.util.find_spec("demucs") is not None and importlib.util.find_spec("torch") is not None


def separate(audio: np.ndarray, sr: int, out_dir: Path,
             progress: Callable[[float], None] | None = None,
             model_name: str = DEFAULT_MODEL) -> dict[str, Path]:
    """audio: float32 array (samples, channels). Writes one .ogg per stem.
    Returns {stem name: path}."""
    import soundfile as sf
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    from scipy.signal import resample_poly

    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    model = get_model(model_name)
    model.eval()
    msr = int(model.samplerate)

    if audio.ndim == 1:
        audio = audio[:, None]
    if audio.shape[1] == 1:
        audio = np.repeat(audio, 2, axis=1)
    audio = audio[:, :2]
    if sr != msr:
        g = np.gcd(int(sr), msr)
        audio = resample_poly(audio, msr // g, int(sr) // g, axis=0).astype(np.float32)

    wav = torch.from_numpy(np.ascontiguousarray(audio.T))
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    wav = (wav - mean) / std
    length = wav.shape[-1]
    n_models = len(getattr(model, "models", [model]))

    def cb(d: dict):
        if progress and d.get("state") == "end":
            idx = d.get("model_idx_in_bag", 0)
            seg = float(getattr(model, "segment", 8.0)) * msr
            frac = min(1.0, (d.get("segment_offset", 0) + seg) / length)
            progress((idx + frac) / n_models)

    with torch.no_grad():
        sources = apply_model(model, wav[None], device="cpu", split=True, overlap=0.25,
                              progress=False, num_workers=0, callback=cb)[0]
    sources = sources * std + mean

    out_dir.mkdir(parents=True, exist_ok=True)
    paths = {}
    for name, src in zip(model.sources, sources):
        p = out_dir / f"{name}.ogg"
        data = src.numpy().T.astype(np.float32)
        peak = float(np.abs(data).max())
        if peak > 1.0:
            data = data / peak
        from .library import write_ogg
        write_ogg(p, data, msr)
        paths[name] = p
    return paths
