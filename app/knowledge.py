"""The knowledge map's storage: one SQLite file on this laptop.

Nodes, links, your own dimensions, saved lenses and the words you taught it
all live in data/map/map.db. Clips you capture are OGG files in data/map/clips.
Export writes one Markdown file per node into data/map/export, with links as
[[other node]], so the folder opens in Obsidian or any text editor.

Every write is one short transaction; the file uses WAL mode so reads never
wait for a write. Nothing here touches audio analysis: values arrive already
computed by the screen that captured them (spec §6, "one engine").
"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np

NODE_KINDS = ("moment", "song", "pattern", "swara", "raga", "taal", "concept", "feeling", "note", "sitting")
LINK_KINDS = ("evokes", "resembles", "contrasts", "grew from", "part of", "uses", "answers", "question")
RASAS = ("shringara", "hasya", "karuna", "raudra", "vira", "bhayanaka", "bibhatsa", "adbhuta", "shanta")
DIM_KINDS = ("set", "formula", "axis")

SCHEMA = """
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, note TEXT DEFAULT '',
  vals TEXT DEFAULT '{}', extra TEXT DEFAULT '{}', parent TEXT, pinned TEXT,
  created REAL, updated REAL);
CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, kind TEXT NOT NULL,
  strength INTEGER DEFAULT 3, feeling TEXT, suggested INTEGER DEFAULT 0, created REAL);
CREATE TABLE IF NOT EXISTS dims (id TEXT PRIMARY KEY, body TEXT NOT NULL, ord INTEGER);
CREATE TABLE IF NOT EXISTS lenses (name TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS learned (word TEXT PRIMARY KEY, bhava TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS links_a ON links(a);
CREATE INDEX IF NOT EXISTS links_b ON links(b);
"""

_ID = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")


def _id(v) -> str:
    v = str(v or "")
    if not _ID.match(v):
        raise ValueError("bad id")
    return v


def _num(v, lo=-1e15, hi=1e15):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return min(hi, max(lo, x)) if np.isfinite(x) else None


# Changes to map.db after the first release, oldest first. Never edit or remove a step
# once it has shipped; add a new one (an ALTER TABLE, a new index...).
MIGRATIONS: list[str] = [
    "",   # 1: the tables in SCHEMA, as first shipped in build 23
]


class MapStore:
    def __init__(self, folder: Path):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        (self.folder / "clips").mkdir(exist_ok=True)
        self.path = self.folder / "map.db"
        self.lock = threading.Lock()
        self.db = sqlite3.connect(str(self.path), check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.executescript(SCHEMA)
        self._migrate()

    def _migrate(self) -> None:
        """Bring an older map.db up to date, one numbered step at a time.
        A future change to the tables adds a step to MIGRATIONS; nothing is ever lost."""
        have = self.db.execute("PRAGMA user_version").fetchone()[0]
        for n, sql in enumerate(MIGRATIONS[have:], start=have + 1):
            self.db.executescript("BEGIN;" + sql + f";PRAGMA user_version={n};COMMIT;")

    # ---- reading ----
    def all(self) -> dict:
        with self.lock:
            nodes = [self._node_out(r) for r in self.db.execute("SELECT * FROM nodes ORDER BY created")]
            links = [self._link_out(r) for r in self.db.execute("SELECT * FROM links ORDER BY created")]
            dims = [json.loads(r["body"]) for r in self.db.execute("SELECT body FROM dims ORDER BY ord")]
            lenses = {r["name"]: json.loads(r["body"]) for r in self.db.execute("SELECT * FROM lenses")}
            learned = {r["word"]: r["bhava"] for r in self.db.execute("SELECT * FROM learned")}
        return {"nodes": nodes, "links": links, "dims": dims, "lenses": lenses, "learned": learned}

    @staticmethod
    def _node_out(r) -> dict:
        d = {"id": r["id"], "kind": r["kind"], "title": r["title"], "note": r["note"] or "",
             "v": json.loads(r["vals"] or "{}"), "created": r["created"], "updated": r["updated"]}
        d.update(json.loads(r["extra"] or "{}"))
        if r["parent"]:
            d["parent"] = r["parent"]
        if r["pinned"]:
            d["pinned"] = json.loads(r["pinned"])
        return d

    @staticmethod
    def _link_out(r) -> dict:
        return {"id": r["id"], "a": r["a"], "b": r["b"], "kind": r["kind"], "s": r["strength"],
                "f": r["feeling"], "sug": bool(r["suggested"])}

    # ---- nodes ----
    def put_node(self, n: dict) -> dict:
        nid = _id(n.get("id"))
        kind = n.get("kind")
        if kind not in NODE_KINDS:
            raise ValueError("unknown kind")
        title = str(n.get("title") or "untitled")[:200]
        vals = self._clean_vals(n.get("v") or {})
        extra = {k: n[k] for k in ("children", "word", "bhava", "raga", "def", "source", "clip") if k in n}
        parent = n.get("parent")
        parent = _id(parent) if parent else None
        pinned = n.get("pinned")
        if pinned is not None:
            pinned = json.dumps([_num(x) or 0 for x in list(pinned)[:3]])
        now = time.time()
        with self.lock:
            old = self.db.execute("SELECT created FROM nodes WHERE id=?", (nid,)).fetchone()
            self.db.execute(
                "INSERT OR REPLACE INTO nodes(id,kind,title,note,vals,extra,parent,pinned,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (nid, kind, title, str(n.get("note") or "")[:20000], json.dumps(vals), json.dumps(extra)[:200000],
                 parent, pinned, old["created"] if old else now, now))
        return self.node(nid)

    def node(self, nid: str) -> dict | None:
        with self.lock:
            r = self.db.execute("SELECT * FROM nodes WHERE id=?", (_id(nid),)).fetchone()
        return self._node_out(r) if r else None

    def delete_node(self, nid: str):
        nid = _id(nid)
        with self.lock:
            self.db.execute("BEGIN")
            self.db.execute("DELETE FROM links WHERE a=? OR b=?", (nid, nid))
            self.db.execute("UPDATE nodes SET parent=NULL WHERE parent=?", (nid,))
            self.db.execute("DELETE FROM nodes WHERE id=?", (nid,))
            self.db.execute("COMMIT")
        clip = self.folder / "clips" / f"{nid}.ogg"
        if clip.exists():
            clip.unlink()

    @staticmethod
    def _clean_vals(v: dict) -> dict:
        out = {}
        for k, x in v.items():
            if not isinstance(k, str) or len(k) > 64:
                continue
            if k == "r" and isinstance(x, dict):
                out["r"] = {r: _num(w, 0, 1) for r, w in x.items() if r in RASAS and _num(w, 0, 1) is not None}
            elif _num(x) is not None:
                out[k] = _num(x)
        return out

    # ---- links ----
    def put_link(self, l: dict) -> dict:
        lid, a, b = _id(l.get("id")), _id(l.get("a")), _id(l.get("b"))
        if l.get("kind") not in LINK_KINDS:
            raise ValueError("unknown link kind")
        f = l.get("f")
        if f not in RASAS:
            f = None
        s = int(_num(l.get("s", 3), 1, 5) or 3)
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO links(id,a,b,kind,strength,feeling,suggested,created) VALUES(?,?,?,?,?,?,?,?)",
                            (lid, a, b, l["kind"], s, f, 1 if l.get("sug") else 0, time.time()))
        return {"id": lid, "a": a, "b": b, "kind": l["kind"], "s": s, "f": f, "sug": bool(l.get("sug"))}

    def delete_link(self, lid: str):
        with self.lock:
            self.db.execute("DELETE FROM links WHERE id=?", (_id(lid),))

    # ---- dimensions, lenses, learned words ----
    def put_dim(self, d: dict) -> dict:
        did = _id(d.get("id"))
        if d.get("kind") not in DIM_KINDS:
            raise ValueError("only your own dimensions are stored")
        body = {"id": did, "name": str(d.get("name") or did)[:60], "kind": d["kind"],
                "min": _num(d.get("min"), -1e6, 1e6) or 0, "max": _num(d.get("max"), -1e6, 1e6) or 10}
        if d["kind"] == "formula":
            body["formula"] = str(d.get("formula") or "")[:300]
        if d["kind"] == "axis":
            body["a"], body["b"] = _id(d.get("a")), _id(d.get("b"))
        with self.lock:
            row = self.db.execute("SELECT ord FROM dims WHERE id=?", (did,)).fetchone()
            ordv = row["ord"] if row else (self.db.execute("SELECT COALESCE(MAX(ord),0)+1 FROM dims").fetchone()[0])
            self.db.execute("INSERT OR REPLACE INTO dims(id,body,ord) VALUES(?,?,?)", (did, json.dumps(body), ordv))
        return body

    def delete_dim(self, did: str):
        with self.lock:
            self.db.execute("DELETE FROM dims WHERE id=?", (_id(did),))

    def put_lens(self, name: str, body: dict):
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO lenses(name,body) VALUES(?,?)", (str(name)[:80], json.dumps(body)[:4000]))

    def learn(self, word: str, bhava: str):
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO learned(word,bhava) VALUES(?,?)", (str(word).lower()[:60], str(bhava)[:40]))

    # ---- clips ----
    def save_clip(self, nid: str, audio: np.ndarray, sr: float, trim=(0.0, 1.0), cuts=()) -> dict:
        """audio: mono float32. trim: start/end as fractions. cuts: boxes in
        fractions of the strip {x0,x1,y0,y1} (y = 0 top) taken out with the stem
        workbench's own engine, so the rest of the sound is untouched."""
        from .library import write_ogg
        nid = _id(nid)
        x = np.asarray(audio, np.float32).ravel()
        n = len(x)
        if n == 0:
            raise ValueError("no audio")
        a, b = int(max(0.0, min(1.0, trim[0])) * n), int(max(0.0, min(1.0, trim[1])) * n)
        if b - a < int(sr * 0.2):
            raise ValueError("clip too short")
        dur = n / sr
        ops = []
        for i, c in enumerate(cuts or []):
            f_hi, f_lo = strip_freq(float(c.get("y0", 0))), strip_freq(float(c.get("y1", 1)))
            ops.append({"id": str(i), "on": True, "action": "take", "stem": "clip", "other": None,
                        "t0": float(c.get("x0", 0)) * dur, "t1": float(c.get("x1", 1)) * dur,
                        "f0": f_lo, "f1": f_hi, "strength": 1.0, "feather_ms": 30.0, "feather_oct": 0.1, "note": ""})
        if ops:
            x = remove_boxes(x, sr, ops)
        x = x[a:b]
        path = self.folder / "clips" / f"{nid}.ogg"
        write_ogg(path, x, int(sr))
        return {"clip": path.name, "seconds": round(len(x) / sr, 2)}

    # ---- export ----
    def export_markdown(self) -> Path:
        data = self.all()
        out = self.folder / "export"
        out.mkdir(exist_ok=True)
        for old in out.glob("*.md"):
            old.unlink()
        names, used = {}, set()
        for n in data["nodes"]:
            base = re.sub(r'[\\/:*?"<>|#\[\]]', "", n["title"]).strip()[:80] or n["id"]
            name, k = base, 2
            while name.lower() in used:
                name, k = f"{base} {k}", k + 1
            used.add(name.lower())
            names[n["id"]] = name
        for n in data["nodes"]:
            lines = ["---", f"kind: {n['kind']}", f"id: {n['id']}"]
            for k, v in sorted(n["v"].items()):
                if k == "r":
                    for r, w in v.items():
                        lines.append(f"rasa_{r}: {w}")
                else:
                    lines.append(f"{k}: {v}")
            if n.get("clip"):
                lines.append(f"clip: ../clips/{n['clip']}")
            lines += ["---", "", f"# {n['title']}", ""]
            if n.get("note"):
                lines += [n["note"], ""]
            ls = [l for l in data["links"] if l["a"] == n["id"] or l["b"] == n["id"]]
            if ls:
                lines.append("## Links")
                for l in ls:
                    other = l["b"] if l["a"] == n["id"] else l["a"]
                    arrow = "→" if l["a"] == n["id"] else "←"
                    feel = f" ({l['f']})" if l["f"] else ""
                    sug = " (suggested)" if l["sug"] else ""
                    lines.append(f"- {l['kind']} {arrow} [[{names.get(other, other)}]]{feel}{sug}")
            (out / f"{names[n['id']]}.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
        return out


STRIP_LO, STRIP_HI = 60.0, 4000.0


def strip_freq(y: float) -> float:
    """Frequency at height y (0 = top) on the capture card's strip (log scale)."""
    y = max(0.0, min(1.0, y))
    return float(STRIP_LO * (STRIP_HI / STRIP_LO) ** (1 - y))


def remove_boxes(x: np.ndarray, sr: float, ops: list[dict]) -> np.ndarray:
    """Takes the boxed sound out of a mono clip with the stem workbench's engine."""
    from . import isolate
    st = np.stack([x, x], 1).astype(np.float32)
    ws = SimpleNamespace(n=len(st), sr=int(sr), stems=["clip"], src={"clip": st, isolate.REST: np.zeros_like(st)})
    out = isolate.render(ws, isolate.clean_ops(ops, ["clip"]))
    return out["clip"][:, 0].copy()
