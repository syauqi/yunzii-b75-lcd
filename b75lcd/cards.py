"""Image helpers: fit a picture to the panel and convert it to the panel's pixel format."""

from __future__ import annotations

import hashlib

from PIL import Image

from .protocol import HEIGHT, WIDTH

BG = (0, 0, 0)


def solid(colour: tuple[int, int, int]) -> Image.Image:
    return Image.new("RGB", (WIDTH, HEIGHT), colour)


def fit(img: Image.Image) -> Image.Image:
    """Letterbox any image onto the panel size."""
    img = img.convert("RGB")
    scale = min(WIDTH / img.width, HEIGHT / img.height)
    size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
    out = Image.new("RGB", (WIDTH, HEIGHT), BG)
    out.paste(img.resize(size, Image.Resampling.LANCZOS), ((WIDTH - size[0]) // 2, (HEIGHT - size[1]) // 2))
    return out


def to_rgb565(img: Image.Image) -> bytes:
    """RGB565, big-endian, row-major from the top-left."""
    if img.size != (WIDTH, HEIGHT):
        raise ValueError(f"image must be {WIDTH}x{HEIGHT}, got {img.size}")
    raw = img.convert("RGB").tobytes()
    out = bytearray(WIDTH * HEIGHT * 2)
    j = 0
    for i in range(0, len(raw), 3):
        v = ((raw[i] >> 3) << 11) | ((raw[i + 1] >> 2) << 5) | (raw[i + 2] >> 3)
        out[j] = v >> 8
        out[j + 1] = v & 0xFF
        j += 2
    return bytes(out)


def digest(pixels: bytes) -> str:
    return hashlib.sha1(pixels).hexdigest()


def gif_frames(source, max_frames: int = 40) -> tuple[list[Image.Image], int, int]:
    """An animation fitted to the screen: (frames, fps, frames in the source).

    Frames are composited the way a browser draws a GIF, then letterboxed to 160x96. Longer
    animations are thinned evenly to max_frames, keeping the same total length, so the fps
    goes down instead of the animation speeding up.
    """
    from PIL import ImageSequence

    im = Image.open(source)
    canvas = Image.new("RGBA", im.size, (0, 0, 0, 255))
    frames, durations = [], []
    for frame in ImageSequence.Iterator(im):
        canvas.alpha_composite(frame.convert("RGBA"))
        frames.append(fit(canvas.convert("RGB")))
        durations.append(frame.info.get("duration") or 100)
    total = len(frames)
    keep = max(1, min(max_frames, total))
    if keep < total:
        picks = [round(i * (total - 1) / max(1, keep - 1)) for i in range(keep)]
        frames = [frames[i] for i in picks]
    length_ms = max(1, sum(durations))
    fps = max(1, min(60, round(keep * 1000 / length_ms)))
    return frames, fps, total
