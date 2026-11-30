"""A running count of what has been written to the keyboard's flash, kept in state/wear.json.

Every write goes through device.Device.run, which reports here what a finished sequence
stored: pictures and GIF frames (each one RGB565 frame of flash) and deleted pictures.
The display module's flash chip, and so its endurance, is unknown. Ordinary SPI NOR flash
is rated for at least 100,000 erases per sector, which is the figure the panel compares
the count against, as if every write landed on the same sectors (the worst case).
"""

from __future__ import annotations

import datetime as _dt
import json
import os
from pathlib import Path

from .protocol import FRAME_BYTES, Step

STATE_DIR = Path(__file__).resolve().parent.parent / "state"
WEAR_FILE = STATE_DIR / "wear.json"
RATED = 100_000  # typical SPI NOR erase cycles per sector; not measured on this keyboard


def tally(steps: list[Step]) -> tuple[int, int, int]:
    """(pictures, gif frames, deletes) stored by a sequence, read from the step labels that
    protocol.py gives the one message of each kind."""
    pictures = sum(1 for s in steps if s.label == "picture length")
    frames = sum(1 for s in steps if s.label.startswith("gif frame ") and s.label.endswith(" length"))
    deletes = sum(1 for s in steps if s.label == "delete picture")
    return pictures, frames, deletes


def read(path: Path = WEAR_FILE) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    data.setdefault("since", _dt.date.today().isoformat())
    for key in ("pictures", "gif_frames", "deletes", "kb"):
        data.setdefault(key, 0)
    return data


def record(steps: list[Step], path: Path = WEAR_FILE) -> None:
    """Add what `steps` wrote to the count. Never raises: counting must not stop a write."""
    pictures, frames, deletes = tally(steps)
    if not (pictures or frames or deletes):
        return
    try:
        data = read(path)
        data["pictures"] += pictures
        data["gif_frames"] += frames
        data["deletes"] += deletes
        data["kb"] += round((pictures + frames) * FRAME_BYTES / 1024)
        path.parent.mkdir(exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data), encoding="utf-8")
        os.replace(tmp, path)
    except OSError:
        pass


def summary(path: Path = WEAR_FILE) -> dict:
    """The count for the panel, with the share of the rated figure in the worst case."""
    data = read(path)
    writes = data["pictures"] + data["gif_frames"]
    return {**data, "writes": writes, "rated": RATED, "share": round(writes / RATED * 100, 2)}
