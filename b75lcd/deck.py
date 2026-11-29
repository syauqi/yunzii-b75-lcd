"""A model of the keyboard's picture slots, so cards can be switched without uploading.

The keyboard cannot be asked what it holds, so this keeps its own record of which
card is in which slot and which slot is on screen, and works out the commands:

  show(name)    toggle forward until that card's slot is showing     (no flash write)
  put(name)     delete that card's old slot if any, upload the new one (one flash write)
  remove(name)  toggle to the slot and delete it

Slot behaviour was measured on the device, see "Picture slots" in PROTOCOL.md.
One thing is a guess: after deleting the LAST slot the first one is shown
(DELETE_LAST_SHOWS). If the record and the keyboard ever disagree, the next
upload puts them back in step, because an upload always ends on the new last slot.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Callable

from .protocol import Step, tx_clear_picture, tx_page, tx_picture

MAX_SLOTS = 12              # the AL80 has 16; stay well under
DELETE_LAST_SHOWS = "first"  # guess, see module docstring. The other candidate is "previous".
Send = Callable[[list[list[Step]]], None]


class Deck:
    def __init__(self, path: Path | None = None):
        self.path = path
        self.slots: list[dict] = []     # in keyboard order: {"name", "digest", "at"}
        self.cursor: int | None = None  # index of the slot on screen
        self.dirty = path is None or not path.exists()  # True: keyboard contents unknown, reset first
        if path is not None and path.exists():
            try:
                saved = json.loads(path.read_text(encoding="utf-8"))
                self.slots, self.cursor = saved["slots"], saved["cursor"]
            except (OSError, ValueError, KeyError):
                self.dirty = True

    def _save(self) -> None:
        if self.path is not None:
            self.path.parent.mkdir(exist_ok=True)
            self.path.write_text(json.dumps({"slots": self.slots, "cursor": self.cursor}), encoding="utf-8")

    def get(self, name: str) -> dict | None:
        return next((s for s in self.slots if s["name"] == name), None)

    def _index(self, name: str) -> int:
        return next(i for i, s in enumerate(self.slots) if s["name"] == name)

    def showing(self) -> str | None:
        return self.slots[self.cursor]["name"] if self.cursor is not None and self.slots else None

    def _goto(self, i: int) -> list[list[Step]]:
        return [tx_page("picture")] * ((i - (self.cursor or 0)) % len(self.slots))

    def reset(self, send: Send) -> None:
        """Empty every slot on the keyboard so the record and the keyboard agree."""
        send([tx_clear_picture()] * 16)
        self.slots, self.cursor, self.dirty = [], None, False
        self._save()

    def show(self, name: str, send: Send) -> None:
        i = self._index(name)
        send(self._goto(i))
        self.cursor = i
        self._save()

    def put(self, name: str, pixels: bytes, digest: str, now: float, send: Send) -> None:
        seqs: list[list[Step]] = []
        slots = list(self.slots)
        if self.get(name):
            i = self._index(name)
            seqs += self._goto(i) + [tx_clear_picture()]
            slots.pop(i)
        while len(slots) >= MAX_SLOTS:  # full: drop the oldest card; it is re-uploaded if needed again
            oldest = min(range(len(slots)), key=lambda k: slots[k]["at"])
            self.remove(slots[oldest]["name"], send)
            return self.put(name, pixels, digest, now, send)
        seqs.append(tx_picture(pixels, replace=False))
        send(seqs)
        self.slots = slots + [{"name": name, "digest": digest, "at": now}]
        self.cursor = len(self.slots) - 1
        self._save()

    def remove(self, name: str, send: Send) -> None:
        i = self._index(name)
        send(self._goto(i) + [tx_clear_picture()])
        self.slots.pop(i)
        n = len(self.slots)
        if n == 0:
            self.cursor = None
        elif i < n:
            self.cursor = i  # the next picture moved into this position (measured)
        else:
            self.cursor = 0 if DELETE_LAST_SHOWS == "first" else n - 1  # guess
        self._save()
