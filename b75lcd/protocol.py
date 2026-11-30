"""Packet construction for the YUNZII B75 PRO MAX screen. Pure functions, no I/O.

See PROTOCOL.md for what is confirmed and what is still a guess.
"""

from __future__ import annotations

import datetime as _dt
from dataclasses import dataclass

VID, PID = 0x28E9, 0x31C8
USAGE_PAGE, USAGE = 0xFF60, 0x61

WIDTH, HEIGHT = 160, 96
FRAME_BYTES = WIDTH * HEIGHT * 2  # RGB565

REPORT_ID = 0x00
REPORT_LEN = 64  # bytes on the wire, excluding the report-ID byte
FRAME_LEN = 63
HEADER_LEN = 7
CHUNK = FRAME_LEN - HEADER_LEN  # 56

OP_INFO, OP_DATA, OP_FINISH = 0x40, 0x41, 0x42

# The only outer opcodes this project may ever send.
ALLOWED_OPS = frozenset({OP_INFO, OP_DATA, OP_FINISH})
# Bootloader / firmware-upgrade opcodes. Checked separately from the allow-list
# so that widening the allow-list by mistake still cannot reach them.
DENIED_OPS = frozenset(range(0xB0, 0xB8))

PK_TIME, PK_DATE = 0x09, 0x0A
PK_GO_HOME, PK_ADD_PIC, PK_TOGGLE_PIC, PK_DEL_PIC, PK_GO_GIF = 0x0B, 0x0C, 0x0D, 0x0E, 0x0F
PK_GUI_EVENT = 0x10

# Display-module commands this project may send in general.
ALLOWED_PK = frozenset(
    {PK_TIME, PK_DATE, PK_GO_HOME, PK_ADD_PIC, PK_TOGGLE_PIC, PK_DEL_PIC, PK_GO_GIF, PK_GUI_EVENT}
)

# GIF upload commands. They are the heaviest flash writers, so inner() accepts them only
# when tx_gif() asks for them, and tx_gif() only ever targets the GIF page, never the
# boot animation. The 0xB0-0xB7 deny-list above is unaffected.
PK_GIF_LENGTH, PK_GIF_COUNT, PK_GIF_RATE = 0x11, 0x12, 0x13
GIF_PK = frozenset({PK_GIF_LENGTH, PK_GIF_COUNT, PK_GIF_RATE})
GIF_PAGE = 1  # mode byte: 0 = boot animation, 1 = GIF page, 2 = AL80 main page. Only 1 is built.
GIF_MAX_FRAMES = 160
GIF_BANK = 1024

PAGES = {"home": PK_GO_HOME, "picture": PK_TOGGLE_PIC, "gif": PK_GO_GIF}


class ForbiddenCommand(Exception):
    """Raised when something tries to build or send a command outside the allow-list."""


def check_op(op: int) -> None:
    if op in DENIED_OPS:
        raise ForbiddenCommand(f"opcode 0x{op:02X} is a bootloader/DFU command and is never sent")
    if op not in ALLOWED_OPS:
        raise ForbiddenCommand(f"opcode 0x{op:02X} is not on the allow-list (0x40, 0x41, 0x42)")


def crc16_modbus(data: bytes) -> int:
    n = 0xFFFF
    for b in data:
        n ^= b
        for _ in range(8):
            n = (n >> 1) ^ 0xA001 if n & 1 else n >> 1
    return n


def inner(cmd: int, length: int, payload: bytes = b"", *, gif: bool = False) -> bytes:
    """A5 5A <cmd> <len BE> <crc BE> [inline payload]. gif=True is for tx_gif() only."""
    if cmd not in ALLOWED_PK and not (gif and cmd in GIF_PK):
        raise ForbiddenCommand(f"display command 0x{cmd:02X} is not on the allow-list")
    hdr = bytes([cmd, (length >> 8) & 0xFF, length & 0xFF])
    crc = crc16_modbus(hdr)
    return b"\xA5\x5A" + hdr + bytes([crc >> 8, crc & 0xFF]) + bytes(payload)


def frame(op: int, offset: int = 0, payload: bytes = b"", length: int | None = None) -> bytes:
    """One 63-byte outer frame with its additive checksum filled in."""
    check_op(op)
    if len(payload) > CHUNK:
        raise ValueError(f"payload of {len(payload)} bytes does not fit one frame")
    if not 0 <= offset <= 0xFFFF:
        raise ValueError(f"offset {offset} out of range")
    buf = bytearray(FRAME_LEN)
    buf[0] = op
    buf[1] = offset & 0xFF
    buf[2] = offset >> 8
    buf[3] = len(payload) if length is None else length
    buf[HEADER_LEN : HEADER_LEN + len(payload)] = payload
    total = sum(buf) & 0xFFFF
    buf[4] = total & 0xFF
    buf[5] = total >> 8
    return bytes(buf)


@dataclass(frozen=True)
class Step:
    frame: bytes
    label: str
    settle: float = 0.0  # seconds to wait after this frame is acknowledged


def _message(op: int, data: bytes, label: str, settle: float = 0.0) -> list[Step]:
    data = bytes(data)
    count = max(1, -(-len(data) // CHUNK))
    steps = []
    for i in range(count):
        off = i * CHUNK
        tag = label if count == 1 else f"{label} @{off}"
        steps.append(Step(frame(op, off, data[off : off + CHUNK]), tag, settle if i == count - 1 else 0.0))
    return steps


def _finish() -> list[Step]:
    return [Step(frame(OP_FINISH, 0, b"", CHUNK), "finish")]


def tx_time(now: _dt.datetime | None = None, rounds: int = 1) -> list[Step]:
    """Set the home-page clock and date. The vendor app uses rounds=3."""
    now = now or _dt.datetime.now()
    hms = bytes([now.hour, now.minute, now.second])
    ymd = bytes([now.year % 100, now.isoweekday(), now.month, now.day])
    steps: list[Step] = []
    for _ in range(rounds):
        steps += _message(OP_INFO, inner(PK_TIME, 3), "time announce")
        steps += _message(OP_DATA, hms, f"time {now:%H:%M:%S}")
        steps += _finish()
        steps += _message(OP_INFO, inner(PK_DATE, 4), "date announce")
        steps += _message(OP_DATA, ymd, f"date {now:%Y-%m-%d}")
        steps += _finish()
    return steps


def tx_page(page: str) -> list[Step]:
    return _message(OP_INFO, inner(PAGES[page], 0), f"page {page}") + _finish()


def tx_clear_picture() -> list[Step]:
    """Delete the current picture slot (flash write on the display module)."""
    return _message(OP_INFO, inner(PK_DEL_PIC, 0), "delete picture") + _finish()


def tx_picture(pixels: bytes, replace: bool = True) -> list[Step]:
    """Upload one RGB565 big-endian frame to the picture page (flash write)."""
    if len(pixels) != FRAME_BYTES:
        raise ValueError(f"need exactly {FRAME_BYTES} bytes of RGB565, got {len(pixels)}")
    steps: list[Step] = []
    if replace:
        steps += tx_clear_picture()
    steps += _message(OP_INFO, inner(PK_GUI_EVENT, 1, b"\x01"), "picture announce", settle=0.3)
    steps += _message(OP_DATA, inner(PK_ADD_PIC, len(pixels)), "picture length", settle=0.03)
    steps += _message(OP_DATA, pixels, "pixels")
    steps += _finish()
    return steps


def tx_gif(frames: list[bytes], fps: int) -> list[Step]:
    """Upload an animation to the keyboard's GIF page (a large flash write: 30,720 bytes a frame).

    Follows the AL80 notes and yunlcd: announce and set up, then for each frame a header
    [2, mode, index], the frame length, and the pixels in 1,024-byte banks whose offsets
    restart at 0. The device needs time to commit each bank: 30 ms after each, and 3 s after
    the header of frame 0 and of every 16th frame. Sent faster, the GIF shows as garbage bars.
    """
    if not 1 <= len(frames) <= GIF_MAX_FRAMES:
        raise ValueError(f"need 1 to {GIF_MAX_FRAMES} frames, got {len(frames)}")
    if not 1 <= fps <= 60:
        raise ValueError(f"fps must be 1 to 60, got {fps}")
    mode = GIF_PAGE
    steps: list[Step] = []
    steps += _message(OP_INFO, inner(PK_GIF_COUNT, 2, bytes([mode, 0]), gif=True), "gif announce")
    steps += _message(OP_DATA, inner(PK_GIF_RATE, 2, bytes([mode, 0]), gif=True), "gif setup", settle=0.03)
    for i, pixels in enumerate(frames):
        if len(pixels) != FRAME_BYTES:
            raise ValueError(f"frame {i} has {len(pixels)} bytes, need {FRAME_BYTES}")
        steps += _message(OP_DATA, inner(PK_GUI_EVENT, 3, bytes([2, mode, i])), f"gif frame {i + 1} header",
                          settle=3.0 if i % 16 == 0 else 0.03)
        steps += _message(OP_DATA, inner(PK_GIF_LENGTH, len(pixels), gif=True), f"gif frame {i + 1} length")
        for bank in range(0, len(pixels), GIF_BANK):
            steps += _message(OP_DATA, pixels[bank : bank + GIF_BANK], f"gif frame {i + 1} bank {bank // GIF_BANK}",
                              settle=0.03)
    steps += _message(OP_DATA, inner(PK_GIF_COUNT, 2, bytes([mode, len(frames)]), gif=True), "gif frame count",
                      settle=0.03)
    steps += _message(OP_DATA, inner(PK_GIF_RATE, 2, bytes([mode, fps]), gif=True), "gif fps", settle=0.03)
    steps += _finish()
    return steps
