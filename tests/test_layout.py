from fastapi.testclient import TestClient


def test_layout_saved_in_data_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("MUSIC_ASSISTANT_DATA", str(tmp_path))
    import importlib
    import app.main as main
    importlib.reload(main)
    client = TestClient(main.app)
    assert client.get("/api/ui/layout").json() == {}
    body = {"lays": {"Play": [["spec", 8, 6], ["now", 99, 2], ["bad", "x", 1]], "Mine": []}, "cur": "Mine"}
    r = client.post("/api/ui/layout", json=body)
    assert r.status_code == 200
    out = client.get("/api/ui/layout").json()
    assert out["cur"] == "Mine"
    assert out["lays"]["Play"] == [["spec", 8, 6], ["now", 12, 2]]
    assert (tmp_path / "ui" / "layout.json").exists()
    assert client.post("/api/ui/layout", json={"lays": "nope"}).status_code == 400
