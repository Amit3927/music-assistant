"""Imports one song, run as its own process by the app:

    python -m app.importer <library folder> <song id>

Decoding, stem splitting and analysis all happen here, so if any of them
crashes the app keeps running and marks the song as failed.
"""
from __future__ import annotations

import sys
import traceback
from pathlib import Path

from .library import Library


def main() -> int:
    root, sid = Path(sys.argv[1]), sys.argv[2]
    lib = Library(root, start_worker=False)
    try:
        lib._process(sid)
        return 0
    except Exception as e:
        traceback.print_exc()
        try:
            lib._update(sid, state="error", message=str(e)[:400])
        except Exception:
            pass
        return 1


if __name__ == "__main__":
    sys.exit(main())
