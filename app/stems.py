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


def _checkpoints() -> Path:
    import torch
    return Path(torch.hub.get_dir()) / "checkpoints"


def separate(audio: np.ndarray, sr: int, out_dir: Path,
             progress: Callable[..., None] | None = None,
             model_name: str = DEFAULT_MODEL,
             status: Callable[..., None] | None = None) -> dict[str, Path]:
    """audio: float32 array (samples, channels). Writes one .ogg per stem.
    Returns {stem name: path}."""
    import soundfile as sf
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    from scipy.signal import resample_poly

    status = status or (lambda *a: None)
    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    ck = _checkpoints()
    have = list(ck.glob("*.th")) if ck.exists() else []
    if not have:
        # first use: the weights download once (shown with its size as it grows)
        status("Downloading the stem model", "first time only, about 80 MB")
        import threading, time as _t
        done = [False]

        def watch():
            while not done[0]:
                _t.sleep(2)
                files = [f for f in ck.glob("*")] if ck.exists() else []
                got = sum(f.stat().st_size for f in files if f.is_file()) / 1e6
                if progress:
                    progress(min(0.99, got / 80), f"{got:.0f} MB downloaded")
        threading.Thread(target=watch, daemon=True).start()
        try:
            model = get_model(model_name)
        finally:
            done[0] = True
    else:
        status("Loading the stem model")
        model = get_model(model_name)
    model.eval()
    msr = int(model.samplerate)

    if audio.ndim == 1:
        audio = audio[:, None]
    if audio.shape[1] == 1:
        audio = np.repeat(audio, 2, axis=1)
    audio = audio[:, :2]
    if sr != msr:
        status("Preparing audio for the stem model")
        g = np.gcd(int(sr), msr)
        audio = resample_poly(audio, msr // g, int(sr) // g, axis=0).astype(np.float32)

    status("Splitting into stems", "starting, CPU at work")
    if progress:
        progress(0.0)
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
            seg_done[0] += 1
            progress((idx + frac) / n_models, f"segment {seg_done[0]}")

    seg_done = [0]
    out_dir.mkdir(parents=True, exist_ok=True)

    with torch.no_grad():
        sources = apply_model(model, wav[None], device="cpu", split=True, overlap=0.25,
                              progress=False, num_workers=0, callback=cb)[0]
    sources = sources * std + mean
    status("Saving the stems")
    paths = {}
    for name, src in zip(model.sources, sources):
        p = out_dir / f"{name}.ogg"
        data = src.numpy().T.astype(np.float32)
        peak = float(np.abs(data).max())
        if peak > 1.0:
            data = data / peak
        from .library import write_ogg
        write_ogg(p, data, msr)
        # a lossless copy too: hand edits (app/isolate.py) start from this one
        from .isolate import write_flac
        write_flac(out_dir / f"{name}.flac", data, msr)
        paths[name] = p
    return paths
