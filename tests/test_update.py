"""The upgrader keeps data, replaces code, and puts the old build back when the new one fails."""
import zipfile

import app.update as up


def make_zip(path, build, broken=False):
    main = f'VERSION = "2026-12-16 build {build}"\n' + ("raise ImportError('boom')\n" if broken else "")
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("music-assistant-main/app/__init__.py", "")
        z.writestr("music-assistant-main/app/main.py", main)
        z.writestr("music-assistant-main/requirements.txt", "")
        z.writestr("music-assistant-main/data/should_not_land.txt", "x")


def test_upgrade_and_rollback(tmp_path, monkeypatch):
    root = tmp_path / "inst"
    (root / "app").mkdir(parents=True)
    (root / "app" / "__init__.py").write_text("")
    (root / "app" / "main.py").write_text('VERSION = "2026-12-16 build 5"\n')
    (root / "app" / "old_only.py").write_text("")
    (root / "requirements.txt").write_text("")
    (root / "data").mkdir()
    (root / "data" / "map.db").write_text("mine")
    monkeypatch.setattr(up, "ROOT", root)
    monkeypatch.setattr(up, "BACKUPS", root / "backups")
    monkeypatch.setattr(up, "app_running", lambda port=8765: False)

    make_zip(tmp_path / "new.zip", 6)
    assert up.main([str(tmp_path / "new.zip")]) == 0
    assert up.current_build()[1] == 6
    assert not (root / "app" / "old_only.py").exists()
    assert (root / "data" / "map.db").read_text() == "mine"
    assert not (root / "data" / "should_not_land.txt").exists()

    assert up.main([str(tmp_path / "new.zip")]) == 0          # same build: nothing changes
    assert up.main(["--rollback"]) == 0
    assert up.current_build()[1] == 5 and (root / "app" / "old_only.py").exists()

    make_zip(tmp_path / "bad.zip", 7, broken=True)
    assert up.main([str(tmp_path / "bad.zip")]) == 1
    assert up.current_build()[1] == 5                          # put back
    assert (root / "data" / "map.db").read_text() == "mine"
