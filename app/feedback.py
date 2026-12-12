"""Change requests Amit writes while using the app (feedback mode).

Saved on this laptop in data/feedback/: requests.json (the list),
requests.md (the same, readable, to send or paste to Claude) and any
pasted screenshots as shot-<id>.png.
"""
from __future__ import annotations

import base64
import json
import time
from pathlib import Path


class Feedback:
    def __init__(self, folder: Path):
        self.folder = folder
        self.folder.mkdir(parents=True, exist_ok=True)
        self.file = folder / "requests.json"

    def items(self) -> list[dict]:
        try:
            return json.loads(self.file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []

    def add(self, target: str, note: str, image: str | None = None, version: str = "") -> dict:
        items = self.items()
        fid = max([i["id"] for i in items] + [0]) + 1
        item = {"id": fid, "time": time.strftime("%Y-%m-%d %H:%M"), "target": target.strip()[:200],
                "note": note.strip()[:5000], "build": version, "image": None}
        if image and image.startswith("data:image/") and "," in image:
            raw = base64.b64decode(image.split(",", 1)[1])
            if len(raw) <= 8_000_000:
                name = f"shot-{fid}.png"
                (self.folder / name).write_bytes(raw)
                item["image"] = name
        items.append(item)
        self._save(items)
        return item

    def remove(self, fid: int) -> bool:
        items = self.items()
        keep = [i for i in items if i["id"] != fid]
        for i in items:
            if i["id"] == fid and i.get("image"):
                (self.folder / i["image"]).unlink(missing_ok=True)
        self._save(keep)
        return len(keep) != len(items)

    def markdown(self, items: list[dict] | None = None) -> str:
        items = self.items() if items is None else items
        lines = ["# Music Assistant change requests", ""]
        for i in items:
            lines.append(f"## {i['id']}. {i['target']}")
            lines.append(f"_{i['time']} · {i.get('build', '')}_")
            lines.append("")
            lines.append(i["note"])
            if i.get("image"):
                lines.append(f"\nScreenshot: {i['image']}")
            lines.append("")
        return "\n".join(lines)

    def _save(self, items):
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(items, indent=1), encoding="utf-8")
        tmp.replace(self.file)
        (self.folder / "requests.md").write_text(self.markdown(items), encoding="utf-8")
