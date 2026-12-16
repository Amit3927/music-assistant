"""Upgrade (or roll back) Music Assistant from a downloaded ZIP, keeping your data.

    .\\.venv\\Scripts\\python.exe -m app.update              newest ZIP in Downloads
    .\\.venv\\Scripts\\python.exe -m app.update path\\to.zip  a ZIP you name
    .\\.venv\\Scripts\\python.exe -m app.update --rollback   go back to the build before

What it does:
1. checks the app is closed and the ZIP really is this app, and says which build it is;
2. copies the current code to backups\\build-NN (the last 3 are kept);
3. replaces the code only: data\\ (sessions, songs, map, logs) and .venv\\ are never touched;
4. reinstalls packages only if requirements.txt changed;
5. checks that the new build starts; if it doesn't, puts the old one back.

Files unpacked by Python are not marked as downloaded, so Smart App Control and
Unblock-File don't come into it.
"""
from __future__ import annotations

import re
import shutil
import socket
import subprocess
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEEP = {"data", ".venv", "backups", ".git"}        # never removed or replaced
BACKUPS = ROOT / "backups"
KEEP_BACKUPS = 3


def say(msg: str) -> None:
    print(msg, flush=True)


def build_of(text: str) -> tuple[str, int]:
    m = re.search(r'VERSION = "([^"]*?build (\d+))"', text)
    return (m.group(1), int(m.group(2))) if m else ("unknown", -1)


def current_build() -> tuple[str, int]:
    try:
        return build_of((ROOT / "app" / "main.py").read_text(encoding="utf-8"))
    except OSError:
        return ("unknown", -1)


def app_running(port: int = 8765) -> bool:
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


def find_zip() -> Path | None:
    folders = [Path.home() / "Downloads", Path.home() / "OneDrive" / "Downloads"]
    zips = [z for f in folders if f.is_dir() for z in f.glob("music-assistant*.zip")]
    return max(zips, key=lambda z: z.stat().st_mtime) if zips else None


def read_zip(path: Path) -> tuple[zipfile.ZipFile, str, str]:
    """Open the ZIP and find the folder inside it that holds app/main.py."""
    z = zipfile.ZipFile(path)
    tops = [n[: -len("app/main.py")] for n in z.namelist() if n.endswith("app/main.py") and n.count("/") <= 2]
    if len(tops) != 1:
        raise SystemExit(f"{path.name} doesn't look like Music Assistant (no app/main.py inside).")
    prefix = tops[0]
    for n in z.namelist():                               # refuse paths that climb out of the folder
        if ".." in Path(n).parts or Path(n).is_absolute():
            raise SystemExit(f"{path.name} has an unsafe path inside: {n}")
    return z, prefix, z.read(prefix + "app/main.py").decode("utf-8")


def code_items() -> list[Path]:
    return [p for p in ROOT.iterdir() if p.name not in KEEP and not p.name.startswith(".") or p.name == ".gitignore"]


def backup(label: str) -> Path:
    BACKUPS.mkdir(exist_ok=True)
    dest = BACKUPS / f"{label}-{time.strftime('%Y%m%d-%H%M%S')}"
    dest.mkdir()
    for p in code_items():
        if p.name == "__pycache__":
            continue
        (shutil.copytree if p.is_dir() else shutil.copy2)(p, dest / p.name)
    olds = sorted(BACKUPS.iterdir(), key=lambda p: p.stat().st_mtime)
    for old in olds[:-KEEP_BACKUPS]:
        shutil.rmtree(old, ignore_errors=True)
    return dest


def clear_code() -> None:
    for p in code_items():
        shutil.rmtree(p) if p.is_dir() else p.unlink()


def put_back(src: Path) -> None:
    clear_code()
    for p in src.iterdir():
        (shutil.copytree if p.is_dir() else shutil.copy2)(p, ROOT / p.name)


def unpack(z: zipfile.ZipFile, prefix: str) -> None:
    for info in z.infolist():
        if not info.filename.startswith(prefix) or info.is_dir():
            continue
        rel = info.filename[len(prefix):]
        if not rel or rel.split("/")[0] in KEEP:
            continue
        out = ROOT / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        with z.open(info) as src, open(out, "wb") as dst:
            shutil.copyfileobj(src, dst)


def pip_install() -> bool:
    say("Packages changed: installing them (needs the internet)...")
    r = subprocess.run([sys.executable, "-m", "pip", "install", "-r", str(ROOT / "requirements.txt")])
    return r.returncode == 0


def starts_ok() -> bool:
    """Import the server in a fresh Python, as the app would, without opening the mic."""
    r = subprocess.run([sys.executable, "-c", "import app.main"], cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        say(r.stderr.strip().splitlines()[-1] if r.stderr.strip() else "it would not start")
    return r.returncode == 0


def rollback() -> int:
    if app_running():
        say("Close the app first (its PowerShell window), then run this again.")
        return 1
    olds = sorted(BACKUPS.glob("build-*"), key=lambda p: p.stat().st_mtime) if BACKUPS.is_dir() else []
    if not olds:
        say("There is no earlier build to go back to.")
        return 1
    src = olds[-1]
    now, _ = current_build()
    backup("undone")                                     # so a rollback can itself be undone by hand
    put_back(src)
    shutil.rmtree(src, ignore_errors=True)
    say(f"Back on {current_build()[0]} (was {now}). Your data was not touched.")
    return 0


def upgrade(zip_path: Path | None, force: bool = False) -> int:
    if app_running():
        say("Close the app first (its PowerShell window), then run this again.")
        return 1
    zip_path = zip_path or find_zip()
    if not zip_path or not zip_path.is_file():
        say("No ZIP found. On GitHub click Code -> Download ZIP, then run this again,\n"
            "or give the ZIP's path: python -m app.update C:\\path\\to\\music-assistant-main.zip")
        return 1
    z, prefix, new_main = read_zip(zip_path)
    (old_name, old_n), (new_name, new_n) = current_build(), build_of(new_main)
    say(f"Installed: {old_name}\nIn {zip_path.name}: {new_name}")
    if new_n <= old_n and not force:
        say("That's not newer than what you have, so nothing was changed. (Add --force to install it anyway.)")
        return 0
    old_req = (ROOT / "requirements.txt").read_bytes() if (ROOT / "requirements.txt").exists() else b""
    saved = backup(f"build-{old_n}")
    say(f"Saved the current code in {saved.relative_to(ROOT)}")
    try:
        clear_code()
        unpack(z, prefix)
        new_req = (ROOT / "requirements.txt").read_bytes()
        if new_req != old_req and not pip_install():
            raise RuntimeError("installing packages failed")
        if not starts_ok():
            raise RuntimeError("the new build would not start")
    except Exception as e:  # noqa: BLE001  (any failure: put the old build back)
        say(f"Upgrade stopped: {e}. Putting {old_name} back...")
        put_back(saved)
        say(f"Back on {current_build()[0]}. Nothing in data\\ was changed.")
        return 1
    say(f"Done: now on {current_build()[0]}. Your data, songs and map were kept.\n"
        "Start the app as usual. If anything is wrong: python -m app.update --rollback")
    return 0


def main(argv: list[str]) -> int:
    if "--rollback" in argv:
        return rollback()
    paths = [Path(a) for a in argv if not a.startswith("--")]
    return upgrade(paths[0] if paths else None, force="--force" in argv)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
