import importlib

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from app.knowledge import MapStore, remove_boxes, strip_freq


def test_store_roundtrip_and_export(tmp_path):
    s = MapStore(tmp_path)
    s.put_node({"id": "yaman", "kind": "raga", "title": "Yaman", "v": {"pitch": 4, "r": {"shringara": .6, "nope": 1}}})
    s.put_node({"id": "m1", "kind": "moment", "title": "tivra Ma kept pulling up", "v": {"time": 3, "bad": "x"}, "note": "nice"})
    s.put_link({"id": "l1", "a": "m1", "b": "yaman", "kind": "uses", "sug": True})
    s.put_dim({"id": "u1", "name": "tension", "kind": "formula", "formula": "(1 - raga) * intensity"})
    s.put_lens("mine", {"x": "time"})
    s.learn("Restless", "autsukya")
    d = MapStore(tmp_path).all()          # survives reopening
    assert {n["id"] for n in d["nodes"]} == {"yaman", "m1"}
    y = next(n for n in d["nodes"] if n["id"] == "yaman")
    assert y["v"]["r"] == {"shringara": .6}
    m = next(n for n in d["nodes"] if n["id"] == "m1")
    assert m["v"] == {"time": 3} and m["note"] == "nice"
    assert d["links"][0]["sug"] is True and d["dims"][0]["formula"].startswith("(1")
    assert d["lenses"]["mine"] == {"x": "time"} and d["learned"] == {"restless": "autsukya"}
    out = s.export_markdown()
    md = (out / "tivra Ma kept pulling up.md").read_text(encoding="utf-8")
    assert "[[Yaman]]" in md and "kind: moment" in md
    s.delete_node("yaman")
    assert MapStore(tmp_path).all()["links"] == []


def test_store_rejects_bad_input(tmp_path):
    s = MapStore(tmp_path)
    for bad in ({"id": "../x", "kind": "moment", "title": "t"}, {"id": "a", "kind": "planet", "title": "t"}):
        try:
            s.put_node(bad)
            assert False
        except ValueError:
            pass


def test_box_removal_leaves_the_rest(tmp_path):
    sr = 48000
    t = np.arange(sr * 2) / sr
    tone = 0.3 * np.sin(2 * np.pi * 440 * t)
    hum = 0.2 * np.sin(2 * np.pi * 100 * t)
    x = (tone + hum).astype(np.float32)
    # box covering the hum band (90-115 Hz) over the whole clip; y is 0 at the top of the strip
    y_of = lambda f: 1 - np.log(f / 60) / np.log(4000 / 60)
    assert abs(strip_freq(y_of(100)) - 100) < 1e-6
    ops = [{"id": "0", "on": True, "action": "take", "stem": "clip", "t0": 0, "t1": 2, "f0": 90, "f1": 115}]
    y = remove_boxes(x, sr, ops)

    def amp(sig, f):
        seg = sig[sr // 2: sr // 2 + sr]
        return abs(np.dot(seg, np.exp(-2j * np.pi * f * np.arange(len(seg)) / sr))) / len(seg) * 2
    assert amp(y, 100) < 0.2 * amp(x, 100)
    assert abs(amp(y, 440) - amp(x, 440)) < 0.01


def test_map_api_and_clip(tmp_path, monkeypatch):
    monkeypatch.setenv("MUSIC_ASSISTANT_DATA", str(tmp_path))
    import app.main as main
    importlib.reload(main)
    c = TestClient(main.app)
    assert c.put("/api/map/node", json={"id": "m1", "kind": "moment", "title": "a moment", "v": {"time": 1}}).status_code == 200
    assert c.put("/api/map/node", json={"id": "x y", "kind": "moment", "title": "bad"}).status_code == 400
    assert c.post("/api/map/clip", json={"node": "m1", "seconds": 4}).status_code == 409   # not listening yet
    sr = main.engine.sr
    main.engine._keep_audio((0.2 * np.sin(2 * np.pi * 220 * np.arange(int(sr * 5)) / sr)).astype(np.float32))
    r = c.post("/api/map/clip", json={"node": "m1", "seconds": 4, "trim": [0.25, 1.0]})
    assert r.status_code == 200 and abs(r.json()["seconds"] - 3.0) < 0.05
    x, got_sr = sf.read(str(tmp_path / "map" / "clips" / "m1.ogg"))
    assert got_sr == int(sr) and abs(len(x) / got_sr - 3.0) < 0.05
    assert c.get("/api/map").json()["nodes"][0]["clip"] == "m1.ogg"
    assert c.get("/api/map/clip/m1.ogg").status_code == 200
    assert c.get("/api/map/clip/..%2Fmap.db").status_code == 404
    assert "folder" in c.post("/api/map/export").json()
    assert c.post("/api/log", json={"message": "test error", "where": "test"}).status_code == 200
    d = c.get("/api/debug").json()
    assert any("/api/map" in row["call"] for row in d["timings"]["calls"])
    assert (tmp_path / "logs" / "app.log").read_text(encoding="utf-8").count("test error") == 1
