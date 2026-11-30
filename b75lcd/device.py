"""HID access to the keyboard's screen channel.

`Device._write_report` is the only function in this project that writes to the
keyboard. It refuses anything outside the opcode allow-list and refuses to
write at all unless the Device was created with armed=True.
"""

from __future__ import annotations

import time
from collections import Counter

from . import wear
from .protocol import PID, REPORT_ID, REPORT_LEN, USAGE, USAGE_PAGE, VID, Step, check_op

ACK_BUSY = 0x0F  # AL80: byte 6 of the echo when the display module is busy
ACK_TIMEOUT = 1.0
MAX_ATTEMPTS = 6


class NotArmed(RuntimeError):
    """Raised on any write attempt when the device was opened read-only."""


def find() -> list[dict]:
    """Enumerate matching screen interfaces. Read-only."""
    import hid

    return [
        d
        for d in hid.enumerate(VID, PID)
        if d.get("usage_page") == USAGE_PAGE and d.get("usage") == USAGE
    ]


class Device:
    def __init__(self, *, armed: bool = False, verbose: bool = False):
        self.armed = armed
        self.verbose = verbose
        self.ack_bytes: Counter[int] = Counter()
        self.resends = 0
        self._dev = None

    def __enter__(self):
        self.open()
        return self

    def __exit__(self, *exc):
        self.close()

    def open(self) -> None:
        import hid

        matches = find()
        if not matches:
            raise RuntimeError(
                f"no screen interface found (VID {VID:04X} PID {PID:04X}, usage page FF60). "
                "Is the keyboard plugged in by cable?"
            )
        self._dev = hid.device()
        try:
            self._dev.open_path(matches[0]["path"])
        except OSError as e:
            raise RuntimeError(f"cannot open the screen interface ({e}). Close the yunzii-game.com tab.") from e
        self._dev.set_nonblocking(1)

    def close(self) -> None:
        if self._dev is not None:
            self._dev.close()
            self._dev = None

    def _write_report(self, frame: bytes) -> None:
        """The single write path. Every byte sent to the keyboard goes through here."""
        check_op(frame[0])
        if len(frame) > REPORT_LEN:
            raise ValueError("frame longer than one HID report")
        if not self.armed:
            raise NotArmed("device opened without armed=True; refusing to write")
        report = bytes([REPORT_ID]) + frame.ljust(REPORT_LEN, b"\x00")
        if self._dev.write(report) < 0:
            raise OSError(f"HID write failed: {self._dev.error()}")

    def _drain(self) -> None:
        for _ in range(64):
            if not self._dev.read(REPORT_LEN + 1):
                return

    def _wait_echo(self, frame: bytes) -> bytes | None:
        deadline = time.monotonic() + ACK_TIMEOUT
        while time.monotonic() < deadline:
            resp = bytes(self._dev.read(REPORT_LEN + 1, timeout_ms=100))
            if not resp:
                continue
            if self.verbose:
                print(f"  < {resp[:12].hex(' ')}")
            # Some hidapi builds keep a leading report-ID byte on reads.
            if resp[:3] != frame[:3] and resp[0] == REPORT_ID and resp[1:4] == frame[:3]:
                resp = resp[1:]
            if resp[:3] == frame[:3]:
                return resp
        return None

    def _xfer(self, step: Step) -> None:
        for attempt in range(MAX_ATTEMPTS):
            self._drain()
            if self.verbose:
                print(f"  > {step.frame[:14].hex(' ')}  ({step.label})")
            self._write_report(step.frame)
            echo = self._wait_echo(step.frame)
            if echo is not None:
                self.ack_bytes[echo[6]] += 1
                if echo[6] != ACK_BUSY:
                    return
                time.sleep(0.25)
            self.resends += 1
        raise TimeoutError(f"no usable echo for '{step.label}' after {MAX_ATTEMPTS} attempts")

    def run(self, steps: list[Step]) -> None:
        for step in steps:
            self._xfer(step)
            if step.settle:
                time.sleep(step.settle)
        if self.armed:
            wear.record(steps)  # count what reached the keyboard's flash
