"""HTTP routes for the knowledge map, plus the debug and log endpoints."""
from __future__ import annotations

import logging
import time
from pathlib import Path
from collections import deque

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

log = logging.getLogger("music_assistant")


class Timings:
    """How long each recent server call took, for the debug panel."""

    def __init__(self, keep: int = 300):
        self.items: deque = deque(maxlen=keep)

    def add(self, method: str, path: str, ms: float, status: int):
        self.items.append((time.time(), method, path, round(ms, 1), status))

    def summary(self) -> dict:
        by: dict = {}
        for _, m, p, ms, st in self.items:
            key = f"{m} {_route(p)}"
            e = by.setdefault(key, {"n": 0, "total": 0.0, "max": 0.0, "errors": 0})
            e["n"] += 1
            e["total"] += ms
            e["max"] = max(e["max"], ms)
            e["errors"] += st >= 500
        rows = [{"call": k, "n": v["n"], "avg_ms": round(v["total"] / v["n"], 1), "max_ms": v["max"], "errors": v["errors"]}
                for k, v in by.items()]
        return {"calls": sorted(rows, key=lambda r: -r["max_ms"])[:25]}


def _route(p: str) -> str:
    # group /api/library/<id>/... and /api/map/node/<id> together
    parts = p.split("/")
    return "/".join("{id}" if (len(x) > 20 or any(c.isdigit() for c in x[-4:])) and i > 2 else x for i, x in enumerate(parts))


class ClipReq(BaseModel):
    node: str
    seconds: float
    trim: list[float] = [0.0, 1.0]
    cuts: list[dict] = []


class LensReq(BaseModel):
    name: str
    lens: dict


class LearnReq(BaseModel):
    word: str
    bhava: str


class LogReq(BaseModel):
    level: str = "error"
    message: str
    where: str = ""


def make_router(store, engine, timings: Timings, data_dir) -> APIRouter:
    r = APIRouter()

    def guard(fn, *a):
        try:
            return fn(*a)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @r.get("/api/map")
    def map_all():
        return store.all()

    @r.put("/api/map/node")
    def map_node(n: dict):
        return guard(store.put_node, n)

    @r.delete("/api/map/node/{nid}")
    def map_node_del(nid: str):
        guard(store.delete_node, nid)
        return {"ok": True}

    @r.put("/api/map/link")
    def map_link(l: dict):
        return guard(store.put_link, l)

    @r.delete("/api/map/link/{lid}")
    def map_link_del(lid: str):
        guard(store.delete_link, lid)
        return {"ok": True}

    @r.put("/api/map/dim")
    def map_dim(d: dict):
        return guard(store.put_dim, d)

    @r.delete("/api/map/dim/{did}")
    def map_dim_del(did: str):
        guard(store.delete_dim, did)
        return {"ok": True}

    @r.put("/api/map/lens")
    def map_lens(req: LensReq):
        store.put_lens(req.name, req.lens)
        return {"ok": True}

    @r.put("/api/map/learned")
    def map_learn(req: LearnReq):
        store.learn(req.word, req.bhava)
        return {"ok": True}

    @r.post("/api/map/clip")
    def map_clip(req: ClipReq):
        x = engine.recent_audio(req.seconds)
        if x is None:
            raise HTTPException(409, "Nothing heard yet: start listening first")
        res = guard(store.save_clip, req.node, x, engine.sr, req.trim[:2], req.cuts[:20])
        n = store.node(req.node)
        if n:
            n["clip"] = res["clip"]
            store.put_node(n)
        return res

    @r.get("/api/map/clip/{name}")
    def map_clip_file(name: str):
        from fastapi.responses import FileResponse
        p = (store.folder / "clips" / name).resolve()
        if p.parent != (store.folder / "clips").resolve() or not p.exists():
            raise HTTPException(404, "Not found")
        return FileResponse(p)

    @r.post("/api/map/export")
    def map_export():
        return {"folder": str(store.export_markdown())}

    @r.get("/api/debug")
    def debug():
        return {"timings": timings.summary(), "engine": {
            "listening": engine.running, "blocks_in": engine.blocks_in, "dropped": engine.dropped,
            "errors": engine.errors, "health": engine.health, "sr": engine.sr}, "log": str(data_dir / "logs" / "app.log")}

    @r.post("/api/log")
    def client_log(req: LogReq):
        (log.error if req.level == "error" else log.info)("page %s: %s", req.where[:200], req.message[:4000])
        return {"ok": True}

    return r


def setup_logging(data_dir) -> None:
    from logging.handlers import RotatingFileHandler
    folder = data_dir / "logs"
    folder.mkdir(parents=True, exist_ok=True)
    for old in [h for h in log.handlers if isinstance(h, RotatingFileHandler)]:
        if Path(old.baseFilename) == (folder / "app.log").resolve():
            return
        log.removeHandler(old)
        old.close()
    h = RotatingFileHandler(folder / "app.log", maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(h)
    log.setLevel(logging.INFO)
