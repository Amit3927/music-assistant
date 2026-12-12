import io
import time

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient


def test_song_import_and_analysis(tmp_path, monkeypatch):
    monkeypatch.setenv("MUSIC_ASSISTANT_DATA", str(tmp_path))
    import importlib
    import app.main as main
    importlib.reload(main)
    client = TestClient(main.app)

    sr = 44100
    t = np.arange(sr * 4) / sr
    x = 0.3 * np.sin(2 * np.pi * 146.83 * t) * (0.5 + 0.5 * (np.sin(2 * np.pi * 2 * t) > 0))
    buf = io.BytesIO()
    sf.write(buf, np.stack([x, x], 1), sr, format="WAV")
    buf.seek(0)
    r = client.post("/api/library", files={"file": ("test song.wav", buf, "audio/wav")}, data={"want_stems": "false"})
    assert r.status_code == 200
    sid = r.json()["id"]
    for _ in range(120):
        meta = client.get(f"/api/library/{sid}").json()
        if meta["state"] in ("ready", "error"):
            break
        time.sleep(0.25)
    assert meta["state"] == "ready", meta
    assert meta["tracks"] == ["mix"]
    assert meta["sa"]["mix"] == 2
    assert client.get(f"/api/library/{sid}/mix.json").json()["frames"] > 100
    assert len(client.get(f"/api/library/{sid}/mix.spec").content) % 320 == 0
    assert client.get(f"/api/library/{sid}/..%2Fmeta.json").status_code == 404
    assert client.get("/").status_code == 200
    assert client.get("/js/app.js").status_code == 200
    assert client.delete(f"/api/library/{sid}").status_code == 200
