"""Hand edits move sound between stems without changing anything else."""
import json
import time

import numpy as np
import soundfile as sf

from app import isolate

SR = 44100


def make_song(folder, seconds=6.0):
    """A mix of a 220 Hz tone (guitar) and clicks (drums); the 'machine split'
    wrongly left the tone inside the drums stem between 2 s and 4 s."""
    n = int(SR * seconds)
    t = np.arange(n) / SR
    guitar = 0.2 * np.sin(2 * np.pi * 220 * t)
    drums = np.zeros(n)
    for k in range(0, n, SR // 2):
        drums[k:k + 400] += 0.6 * np.exp(-np.arange(min(400, n - k)) / 60) * np.sign(np.sin(np.arange(min(400, n - k)) * 1.7))
    mix = np.stack([guitar + drums] * 2, 1).astype(np.float32)
    bleed = (t >= 2) & (t < 4)
    split_drums = drums + guitar * bleed
    split_guitar = guitar * ~bleed
    folder.mkdir(parents=True)
    (folder / "stems").mkdir()
    sf.write(folder / "original.wav", mix, SR, subtype="FLOAT")
    for name, x in (("drums", split_drums), ("guitar", split_guitar), ("other", np.zeros(n))):
        sf.write(folder / "stems" / f"{name}.flac", np.stack([x, x], 1), SR, subtype="PCM_24")
    (folder / "meta.json").write_text(json.dumps({"id": folder.name, "original": "original.wav", "tracks": ["mix", "drums", "guitar", "other"], "sr": SR, "duration": seconds}))
    return guitar, drums


def band_level(x, f, t0, t1):
    seg = x[int(t0 * SR):int(t1 * SR), 0]
    spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
    fr = np.fft.rfftfreq(len(seg), 1 / SR)
    return spec[(fr > f * 0.97) & (fr < f * 1.03)].max()


def test_untouched_is_identical_and_sum_kept(tmp_path):
    make_song(tmp_path / "s1")
    ws = isolate.Workspace(tmp_path / "s1")
    ops = isolate.clean_ops([{"action": "give", "stem": "guitar", "t0": 2.0, "t1": 4.0, "f0": 150, "f1": 300}], ws.stems)
    out = isolate.render(ws, ops)
    # outside the box (plus feather) not one sample changed
    far = slice(0, int(1.2 * SR))
    for k in ws.stems:
        assert np.max(np.abs(out[k][far] - ws.src[k][far])) < 1e-5
    # the stems (plus what the split left out) still add up to the mix
    tot = sum(out[k] for k in ws.stems + [isolate.REST])
    assert np.max(np.abs(tot - ws.mix)) < 1e-4
    # the tone moved out of drums into guitar
    assert band_level(out["drums"], 220, 2.5, 3.5) < 0.05 * band_level(ws.src["drums"], 220, 2.5, 3.5)
    assert band_level(out["guitar"], 220, 2.5, 3.5) > 0.9 * band_level(ws.src["drums"], 220, 2.5, 3.5)


def test_hits_only_removes_sustain(tmp_path):
    make_song(tmp_path / "s2")
    ws = isolate.Workspace(tmp_path / "s2")
    ops = isolate.clean_ops([{"action": "hits", "stem": "drums", "t0": 1.5, "t1": 4.5}], ws.stems)
    out = isolate.render(ws, ops)
    before = band_level(ws.src["drums"], 220, 2.5, 3.5)
    assert band_level(out["drums"], 220, 2.5, 3.5) < 0.3 * before
    # the clicks are still there
    k = int(3.0 * SR)
    assert np.abs(out["drums"][k:k + 300]).max() > 0.3


def test_preview_window_matches_full_render(tmp_path):
    make_song(tmp_path / "s3")
    ws = isolate.Workspace(tmp_path / "s3")
    ops = isolate.clean_ops([{"action": "take", "stem": "drums", "f0": 150, "f1": 300}], ws.stems)
    full = isolate.render(ws, ops)
    a, b = int(2.2 * SR), int(3.1 * SR)
    part = isolate.render(ws, ops, a, b)
    assert np.max(np.abs(part["drums"] - full["drums"][a:b])) < 1e-4


def test_apply_and_serve(tmp_path, monkeypatch):
    monkeypatch.setenv("MUSIC_ASSISTANT_DATA", str(tmp_path))
    import importlib
    import app.main as main
    importlib.reload(main)
    from fastapi.testclient import TestClient
    client = TestClient(main.app)
    sid = "abcdef012345"
    make_song(tmp_path / "library" / sid)
    meta = json.loads((tmp_path / "library" / sid / "meta.json").read_text())
    meta.update(state="ready", title="Test song", created=time.time())
    (tmp_path / "library" / sid / "meta.json").write_text(json.dumps(meta))
    j = client.get(f"/api/library/{sid}/isolate").json()
    assert j["stems"] == ["drums", "guitar", "other"] and j["ops"] == []
    ops = [{"id": "a", "action": "give", "stem": "guitar", "t0": 2, "t1": 4, "f0": 150, "f1": 300}]
    assert client.put(f"/api/library/{sid}/isolate", json={"ops": ops}).status_code == 200
    r = client.post(f"/api/library/{sid}/isolate/preview", json={"ops": ops, "stem": "drums", "t0": 2.5, "t1": 3.5})
    assert r.status_code == 200 and r.content[:4] == b"RIFF"
    assert client.post(f"/api/library/{sid}/isolate/apply", json={"ops": ops}).status_code == 200
    for _ in range(240):
        st = client.get(f"/api/library/{sid}/isolate").json()["edit"]
        if st["state"] in ("ready", "error"):
            break
        time.sleep(0.25)
    assert st["state"] == "ready", st
    assert set(st["changed"]) == {"drums", "guitar"}
    assert client.get(f"/api/library/{sid}").json()["stem_set"] == "edit"
    assert client.get(f"/api/library/{sid}/drums.json").json()["frames"] > 100
    r = client.get(f"/api/library/{sid}/isolate/export", params={"stem": "drums", "t0": 1, "t1": 2})
    assert r.status_code == 200
    import io
    data, sr = sf.read(io.BytesIO(r.content))
    assert sr == SR and abs(len(data) - SR) < 2 and sf.info(io.BytesIO(r.content)).subtype == "PCM_24"
    assert client.post(f"/api/library/{sid}/isolate/use", json={"set": "split"}).json()["stem_set"] == "split"
