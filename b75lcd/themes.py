"""Card themes: turn a Spec (what to say) into a 160x96 picture (how it looks).

Nine interchangeable looks, keyed A-I. Set "theme" in config.json to switch,
either one letter for everything or a per-card map like {"default": "A", "claude": "E"}.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

W, H = 160, 96
ROOT = Path(__file__).resolve().parent.parent
USER_FONTS = Path(os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Fonts"))
WIN_FONTS = Path(r"C:\Windows\Fonts")

# Optional pictures behind the cards: scene or card kind -> image file.
# Filled from "backgrounds" in config.json. Anything not listed gets a generated backdrop.
BACKGROUNDS: dict[str, str] = {}


@dataclass
class Spec:
    kind: str
    label: str
    primary: str
    secondary: str = ""
    icon: str = "circle"
    accent: tuple = (255, 255, 255)
    image: Image.Image | None = None  # album art, video thumbnail, game banner
    scene: str | None = None          # backdrop name when it differs from the kind, e.g. "rain"
    tertiary: str = ""
    data: list = field(default_factory=list)
    numeric: bool = False             # primary is a number: themes may set it very large


def set_backgrounds(mapping: dict | None) -> None:
    BACKGROUNDS.clear()
    BACKGROUNDS.update(mapping or {})
    _picture.cache_clear()


@lru_cache(maxsize=64)
def _picture(path: str) -> Image.Image:
    p = Path(path)
    im = Image.open(p if p.is_absolute() else ROOT / p)
    im.seek(0)
    return im.convert("RGB")


# Generated backdrops: (top-left colour, bottom-right colour, glow colour)
PALETTES = {
    "music": ((24, 20, 52), (10, 60, 44), (30, 215, 96)),
    "weather": ((30, 70, 140), (12, 24, 60), (120, 190, 255)),
    "clear-day": ((60, 150, 235), (20, 70, 160), (255, 220, 120)),
    "clear-night": ((14, 18, 54), (4, 6, 20), (150, 160, 255)),
    "cloudy": ((70, 90, 120), (26, 34, 52), (190, 205, 225)),
    "cloudy-night": ((30, 36, 60), (8, 10, 22), (120, 130, 170)),
    "fog": ((96, 104, 116), (40, 44, 52), (210, 214, 220)),
    "rain": ((28, 52, 92), (8, 14, 34), (90, 150, 230)),
    "storm": ((40, 30, 70), (8, 6, 20), (200, 170, 255)),
    "crypto": ((46, 28, 6), (10, 8, 16), (247, 147, 26)),
    "claude": ((92, 44, 28), (26, 14, 12), (217, 119, 87)),
    "whatsapp": ((8, 70, 48), (4, 20, 18), (37, 211, 102)),
    "prayer": ((20, 60, 70), (8, 14, 34), (120, 220, 170)),
    "football": ((16, 80, 40), (6, 26, 16), (240, 240, 240)),
    "game": ((30, 46, 80), (10, 12, 26), (102, 192, 244)),
    "alert": ((110, 20, 20), (28, 6, 8), (255, 96, 72)),
    "calendar": ((30, 50, 110), (10, 14, 36), (86, 168, 255)),
    "daily": ((150, 70, 40), (40, 16, 40), (255, 200, 87)),
}


@lru_cache(maxsize=64)
def scene(key: str) -> Image.Image:
    """An abstract backdrop drawn from the palette, the same every time for a given name."""
    import random
    import zlib

    c1, c2, glow = PALETTES.get(key, PALETTES["calendar"])
    big = Image.linear_gradient("L").resize((W * 3, W * 3)).rotate(35, resample=Image.Resampling.BICUBIC)
    grad = big.crop((W, W * 3 // 2 - H // 2, W * 2, W * 3 // 2 + H // 2))  # centre of the turned ramp: no empty corners
    img = Image.composite(Image.new("RGB", (W, H), c2), Image.new("RGB", (W, H), c1), grad)
    rng = random.Random(zlib.crc32(key.encode()))
    layer = Image.new("RGB", (W, H), (0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(3):
        cx, cy, r = rng.randint(10, W - 10), rng.randint(0, H // 2 + 10), rng.randint(22, 44)
        tone = tuple(int(v * (0.55 if i else 0.8)) for v in (glow if i < 2 else c1))
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=tone)
    return ImageChops.screen(img, layer.filter(ImageFilter.GaussianBlur(16)))


def pic(s: Spec) -> Image.Image:
    """The picture behind a card: its own image, else a configured file, else a generated backdrop."""
    if s.image is not None:
        return s.image.convert("RGB")
    for key in (s.scene, s.kind):
        if key and BACKGROUNDS.get(key):
            try:
                return _picture(BACKGROUNDS[key])
            except OSError:
                pass
    return scene(s.scene or s.kind)


# --- primitives -------------------------------------------------------------

@lru_cache(maxsize=None)
def font(name: str, size: int, variation: str | None = None):
    path = next((p / name for p in (USER_FONTS, WIN_FONTS) if (p / name).exists()), None)
    try:
        f = ImageFont.truetype(str(path or name), size)
    except OSError:  # face missing on this PC: fall back rather than fail
        try:
            return ImageFont.truetype(str(WIN_FONTS / "segoeui.ttf"), size)
        except OSError:
            return ImageFont.load_default(size)
    if variation:
        try:
            f.set_variation_by_name(variation)
        except (OSError, ValueError):
            pass
    return f


# Card text is set in Segoe UI, which ships with every Windows 10/11.
_SEGOE = {"ExtraBold": "seguibl.ttf", "Bold": "segoeuib.ttf", "SemiBold": "seguisb.ttf", "Medium": "seguisb.ttf",
          "Regular": "segoeui.ttf"}


def sans(size, weight="Bold"):
    if weight == "ExtraBold" and size < 16:
        weight = "Bold"  # the Black cut clogs up at small sizes
    return font(_SEGOE.get(weight, "segoeuib.ttf"), size)


def bahn(size, variation="Bold Condensed"):
    return font("bahnschrift.ttf", size, variation)


@lru_cache(maxsize=None)
def _charmaps():
    """Icon name -> (font file, character), from Font Awesome 6 Free if it is installed. Optional."""
    maps = {}
    for style in ("solid", "brands"):
        for charmap in sorted(USER_FONTS.glob(f"fontawesome6-{style}-webfont-charmap-*.json")):
            ttf = charmap.name.replace("-charmap", "").replace(".json", ".ttf")
            if not (USER_FONTS / ttf).exists():
                continue
            try:
                for k, v in json.loads(charmap.read_text(encoding="utf-8")).items():
                    maps.setdefault(k, (ttf, chr(int(v, 16))))
            except (OSError, ValueError):
                continue
    return maps


def _glyph(name):
    return _charmaps().get(name) or _charmaps().get("circle")


def icon_width(name, size) -> int:
    g = _glyph(name)
    return int(font(g[0], size).getlength(g[1])) if g else size


def icon(d, xy, name, size, fill, anchor="la"):
    g = _glyph(name)
    if g:
        d.text(xy, g[1], font=font(g[0], size), fill=fill, anchor=anchor)
        return
    x, y = xy  # no icon font on this PC: a dot keeps the layout
    x0 = x - size if anchor[0] == "r" else x - size / 2 if anchor[0] == "m" else x
    y0 = y - size / 2 if anchor[1] == "m" else y
    d.ellipse((x0, y0, x0 + size, y0 + size), fill=fill)


def cover(im, w=W, h=H):
    return ImageOps.fit(im, (w, h), Image.Resampling.LANCZOS)


def fit_text(d, text, make_font, max_w, sizes):
    """Largest font from `sizes` that fits max_w; ellipsize at the smallest."""
    for size in sizes:
        f = make_font(size)
        if d.textlength(text, font=f) <= max_w:
            return text, f
    while text and d.textlength(text + "…", font=f) > max_w:
        text = text[:-1]
    return text.rstrip() + "…", f


def wrap(d, text, f, max_w, max_lines):
    words, lines = text.split(), []
    while words and len(lines) < max_lines:
        line = words.pop(0)
        while words and d.textlength(f"{line} {words[0]}", font=f) <= max_w:
            line += " " + words.pop(0)
        lines.append(line)
    if words:
        lines[-1] += " " + " ".join(words)
    out = []
    for ln in lines:
        while d.textlength(ln, font=f) > max_w and len(ln) > 1:
            ln = ln[:-2].rstrip() + "…"
        out.append(ln)
    return out


def vgradient(top, bottom, w=W, h=H):
    g = Image.linear_gradient("L").resize((w, h))
    return Image.composite(Image.new("RGB", (w, h), bottom), Image.new("RGB", (w, h), top), g)


def scrim(im, start=0.25, strength=235):
    """Darken towards the bottom so text stays readable on any picture."""
    mask = Image.new("L", (1, H))
    for y in range(H):
        t = max(0.0, (y / H - start) / (1 - start))
        mask.putpixel((0, y), int(strength * t ** 1.3))
    return Image.composite(Image.new("RGB", im.size, (0, 0, 0)), im, mask.resize(im.size))


def rounded(im, radius):
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius, fill=255)
    return mask


def dominant(im):
    """A saturated, mid-dark colour from the picture, for panels behind text."""
    small = cover(im, 24, 24).quantize(6, kmeans=1).convert("RGB")
    best = max(small.getcolors(), key=lambda c: (max(c[1]) - min(c[1])) * c[0] ** 0.3)[1]
    return tuple(int(v * 0.42) for v in best)


def lum(c):
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]


def spark(d, box, data, fill, width=2):
    x0, y0, x1, y1 = box
    lo, hi = min(data), max(data)
    pts = [(x0 + (x1 - x0) * i / (len(data) - 1), y1 - (y1 - y0) * (v - lo) / (hi - lo or 1)) for i, v in enumerate(data)]
    d.line(pts, fill=fill, width=width, joint="curve")
    return pts


def glow(base, draw_fn, colour, radius=4, boost=1.6):
    """Draw with draw_fn on a black layer, blur it, and add it to base (neon)."""
    layer = Image.new("RGB", base.size, (0, 0, 0))
    draw_fn(ImageDraw.Draw(layer), colour)
    blurred = ImageEnhance.Brightness(layer.filter(ImageFilter.GaussianBlur(radius))).enhance(boost)
    out = ImageChops.add(base, blurred)
    draw_fn(ImageDraw.Draw(out), tuple(min(255, int(c * 0.35 + 165)) for c in colour))
    return out


# --- themes -----------------------------------------------------------------

def poster(s):
    """Full-bleed picture, dark fade, heavy type at the bottom."""
    im = scrim(cover(pic(s)), 0.2 if s.kind != "daily" else 0.55)
    d = ImageDraw.Draw(im, "RGBA")
    iw = icon_width(s.icon, 9)  # icons differ in width: keep the label clear of wide ones
    lw = int(d.textlength(s.label, font=sans(9, "ExtraBold"))) + iw + 14
    d.rounded_rectangle((5, 5, 5 + lw, 19), 7, fill=(0, 0, 0, 150))
    icon(d, (10, 12), s.icon, 9, s.accent, "lm")
    d.text((10 + iw + 4, 12), s.label, font=sans(9, "ExtraBold"), fill=(255, 255, 255), anchor="lm")
    if s.kind == "daily":
        d.text((8, 88), s.primary, font=sans(13, "Bold"), fill=(255, 255, 255), anchor="ls")
        return im
    sizes = (40, 36, 32) if s.numeric else (24, 21, 18, 16)
    text, f = fit_text(d, s.primary, lambda z: sans(z, "ExtraBold"), W - 16, sizes)
    d.text((8, 74), text, font=f, fill=(255, 255, 255), anchor="ls")
    sec, f2 = fit_text(d, s.secondary, lambda z: sans(z, "SemiBold"), W - 16, (12, 11))
    d.text((8, 89), sec, font=f2, fill=s.accent, anchor="ls")
    if s.data:
        spark(d, (104, 8, 152, 26), s.data, s.accent)
    return im


def split(s):
    """Picture tile on the left, text on a colour pulled from the picture."""
    base = dominant(pic(s))
    im = vgradient(tuple(min(255, int(c * 1.25)) for c in base), tuple(int(c * 0.6) for c in base))
    tile = cover(pic(s), 68, 68)
    im.paste(tile, (8, 14), rounded(tile, 9))
    d = ImageDraw.Draw(im, "RGBA")
    d.rounded_rectangle((8, 14, 75, 81), 9, outline=(255, 255, 255, 60))
    x, w = 84, W - 84 - 6
    icon(d, (x, 16), s.icon, 11, s.accent)
    if s.numeric:
        text, f = fit_text(d, s.primary, lambda z: bahn(z), w, (34, 30, 26, 22))
        d.text((x, 60), text, font=f, fill=(255, 255, 255), anchor="ls")
        y = 64
    else:
        f, y = sans(14, "Bold"), 32
        for ln in wrap(d, s.primary, f, w, 2):
            d.text((x, y), ln, font=f, fill=(255, 255, 255))
            y += 16
        y += 2
    for ln in wrap(d, s.secondary, sans(10, "SemiBold"), w, 2 if not s.numeric else 1):
        d.text((x, y), ln, font=sans(10, "SemiBold"), fill=(255, 255, 255, 190))
        y += 12
    return im


PICO = [(0, 0, 0), (29, 43, 83), (126, 37, 83), (0, 135, 81), (171, 82, 54), (95, 87, 79), (194, 195, 199),
        (255, 241, 232), (255, 0, 77), (255, 163, 0), (255, 236, 39), (0, 228, 54), (41, 173, 255),
        (131, 118, 156), (255, 119, 168), (255, 204, 170)]


def _pico(c):
    return min(PICO, key=lambda p: sum((a - b) ** 2 for a, b in zip(p, c)))


PXFONT = ("tahomabd.ttf", 11)


def _vga(text, colour, scale=1):
    """Text with anti-aliasing off, optionally doubled, for hard pixel edges."""
    f = font(*PXFONT)
    m = Image.new("L", (int(f.getlength(text)) + 2, 14), 0)
    dd = ImageDraw.Draw(m)
    dd.fontmode = "1"
    dd.text((0, 0), text, font=f, fill=255)
    m = m.resize((m.width * scale, m.height * scale), Image.Resampling.NEAREST)
    return m, Image.new("RGB", m.size, colour)


def _vga_put(im, xy, text, colour, scale=1, max_w=None):
    while max_w and len(text) > 1 and font(*PXFONT).getlength(text) * scale > max_w:
        text = text[:-1]
    m, fill = _vga(text, colour, scale)
    im.paste(fill, xy, m)


def pixel(s):
    """Retro console: 16-colour palette, chunky bitmap font, pixelated picture."""
    acc = _pico(s.accent)
    im = Image.new("RGB", (W, H), PICO[1])
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, W - 1, H - 1), outline=PICO[7])
    d.rectangle((2, 2, W - 3, H - 3), outline=PICO[13])
    d.rectangle((3, 3, W - 4, 17), fill=acc)
    _vga_put(im, (7, 4), s.label, PICO[0], max_w=W - 14)
    tile = cover(pic(s), 34, 34).quantize(16, dither=Image.Dither.NONE).convert("RGB")
    tile = tile.resize((68, 68), Image.Resampling.NEAREST)
    im.paste(tile, (6, 22))
    d.rectangle((5, 21, 74, 90), outline=PICO[0])
    x, w = 80, W - 80 - 6
    if s.numeric or len(s.primary) <= 4:
        _vga_put(im, (x, 24), s.primary, PICO[7], 2, w + 4)
        y = 52
    else:
        words, y = s.primary.split(), 24
        for ln in (words[:2] if len(words) > 1 else [s.primary]):
            _vga_put(im, (x, y), ln, PICO[7], 1, w)
            y += 13
        y += 3
    for ln in wrap(d, s.secondary, font(*PXFONT), w, 2):
        _vga_put(im, (x, y), ln, PICO[10], 1, w)
        y += 13
    return im


def terminal(s):
    """Green phosphor CRT: monospace, prompt lines, scanlines, glow."""
    g, dim = (96, 255, 140), (40, 140, 70)
    mono = lambda z, b=False: font("consolab.ttf" if b else "consola.ttf", z)
    im = Image.new("RGB", (W, H), (4, 10, 6))
    d = ImageDraw.Draw(im)
    d.text((6, 4), f"$ {s.label.lower().replace(' ', '-')}", font=mono(10), fill=dim)
    text, f = fit_text(d, s.primary, lambda z: mono(z, True), W - 12, (30, 26) if s.numeric else (17, 15, 13))
    d.text((6, 20), text, font=f, fill=g)
    y = 20 + f.size + 6
    sec, f2 = fit_text(d, "> " + s.secondary, mono, W - 12, (11, 10))
    d.text((6, y), sec, font=f2, fill=g)
    if s.data:
        lo, hi = min(s.data), max(s.data)
        bars = "".join("▁▂▃▄▅▆▇█"[int(7 * (v - lo) / (hi - lo))] for v in s.data)
        d.text((6, H - 17), bars, font=mono(11), fill=dim)
    else:
        tail = s.tertiary or "[" + "#" * 9 + "-" * 9 + "]"
        d.text((6, H - 17), tail[:24], font=mono(10), fill=dim)
    d.rectangle((W - 13, H - 16, W - 7, H - 6), fill=g)  # cursor block
    im = ImageChops.add(im, ImageEnhance.Brightness(im.filter(ImageFilter.GaussianBlur(2))).enhance(0.4))
    lines = Image.new("L", (W, H), 255)
    ld = ImageDraw.Draw(lines)
    for yy in range(0, H, 2):
        ld.line((0, yy, W, yy), fill=175)
    return ImageChops.multiply(im, Image.merge("RGB", (lines,) * 3))


def bigtype(s):
    """One flat colour, one enormous word or number. No picture."""
    bg = s.accent
    ink = (12, 12, 12) if lum(bg) > 110 else (255, 255, 255)
    im = Image.new("RGB", (W, H), bg)
    d = ImageDraw.Draw(im)
    d.text((8, 7), s.label, font=bahn(12, "Bold"), fill=ink)
    icon(d, (W - 8, 7), s.icon, 14, ink, "ra")
    sizes = (56, 50, 44, 38) if s.numeric else (40, 36, 32, 28, 24)
    text, f = fit_text(d, s.primary.upper() if not s.numeric else s.primary, bahn, W - 14, sizes)
    d.text((7, 67), text, font=f, fill=ink, anchor="ls")
    d.rectangle((8, 77, W - 9, 78), fill=ink)
    sec, f2 = fit_text(d, s.secondary, lambda z: bahn(z, "SemiBold"), W - 16, (13, 12, 11))
    d.text((8, 80), sec, font=f2, fill=ink)
    return im


def glass(s):
    """Blurred picture behind a frosted, rounded panel."""
    bg = ImageEnhance.Color(cover(pic(s)).filter(ImageFilter.GaussianBlur(9))).enhance(1.5)
    bg = ImageEnhance.Brightness(bg).enhance(0.8)
    im = bg.convert("RGBA")
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.rounded_rectangle((6, 6, W - 7, H - 7), 14, fill=(255, 255, 255, 46), outline=(255, 255, 255, 110))
    im = Image.alpha_composite(im, layer)
    d = ImageDraw.Draw(im, "RGBA")
    if s.kind in ("music", "daily"):
        tile = cover(pic(s), 46, 46)
        im.paste(tile, (14, 14), rounded(tile, 10))
        x = 68
    else:
        d.ellipse((14, 14, 42, 42), fill=s.accent + (255,))
        icon(d, (28, 28), s.icon, 14, (255, 255, 255), "mm")
        x = 50
    d.text((x, 16), s.label, font=sans(8, "ExtraBold"), fill=(255, 255, 255, 200))
    w = W - x - 14
    text, f = fit_text(d, s.primary, lambda z: sans(z, "Bold"), w, (26, 22, 18, 15, 13) if s.numeric else (16, 14, 13))
    d.text((x, 27), text, font=f, fill=(255, 255, 255))
    sec, f2 = fit_text(d, s.secondary, lambda z: sans(z, "SemiBold"), W - 28, (12, 11))
    d.text((14, 66), sec, font=f2, fill=(255, 255, 255, 235))
    if s.data:
        spark(d, (78, 64, W - 16, 78), s.data, (255, 255, 255, 255), 2)
    return im.convert("RGB")


def eink(s):
    """Newspaper: 1-bit dithered picture, paper and ink, serif type."""
    paper, ink = (238, 233, 220), (22, 20, 18)
    im = Image.new("RGB", (W, H), paper)
    d = ImageDraw.Draw(im)
    g = ImageOps.equalize(cover(pic(s), 62, 70).convert("L"))
    bit = g.convert("1", dither=Image.Dither.FLOYDSTEINBERG)
    im.paste(ImageOps.colorize(bit.convert("L"), ink, paper), (6, 20))
    d.rectangle((6, 20, 67, 89), outline=ink)
    d.text((6, 4), s.label, font=font("georgiab.ttf", 10), fill=ink)
    d.line((6, 16, W - 7, 16), fill=ink, width=2)
    x, w = 74, W - 74 - 6
    if s.numeric:
        text, f = fit_text(d, s.primary, lambda z: font("georgiab.ttf", z), w, (34, 30, 26, 22, 18))
        d.text((x, 20), text, font=f, fill=ink)
        y = 20 + f.size + 6
    else:
        f, y = font("georgiab.ttf", 15), 21
        for ln in wrap(d, s.primary, f, w, 2):
            d.text((x, y), ln, font=f, fill=ink)
            y += 17
        y += 2
    for ln in wrap(d, s.secondary, font("georgiai.ttf", 11), w, 2):
        d.text((x, y), ln, font=font("georgiai.ttf", 11), fill=ink)
        y += 13
    return im


def neon(s):
    """Night city sign: dark navy, glowing outlines and type, duotone picture."""
    a = s.accent
    im = Image.new("RGB", (W, H), (9, 7, 26))
    d = ImageDraw.Draw(im)
    for xx in range(0, W, 16):
        d.line((xx, 0, xx, H), fill=(20, 16, 48))
    for yy in range(0, H, 16):
        d.line((0, yy, W, yy), fill=(20, 16, 48))
    duo = ImageOps.colorize(ImageOps.autocontrast(cover(pic(s), 58, 58).convert("L")), (14, 8, 40), a, mid=(120, 30, 140))
    im.paste(duo, (9, 28), rounded(duo, 6))
    im = glow(im, lambda dd, c: dd.rounded_rectangle((8, 27, 67, 86), 7, outline=c, width=1), a, 3)
    im = glow(im, lambda dd, c: dd.rounded_rectangle((3, 3, W - 4, H - 4), 9, outline=c, width=1), (255, 60, 190), 3, 1.2)
    im = glow(im, lambda dd, c: dd.text((10, 8), s.label, font=bahn(12, "Bold"), fill=c), a, 3, 1.3)
    x, w = 75, W - 75 - 8
    dm = ImageDraw.Draw(im)
    text, f = fit_text(dm, s.primary, lambda z: bahn(z, "Bold Condensed"), w, (40, 34, 28) if s.numeric else (24, 21, 18, 16))
    im = glow(im, lambda dd, c: dd.text((x, 28), text, font=f, fill=c), (255, 255, 255), 3, 0.9)
    y = 28 + f.size + 4
    dm = ImageDraw.Draw(im)
    for ln in wrap(dm, s.secondary, bahn(13, "SemiBold SemiCondensed"), w, 2):
        dm.text((x, y), ln, font=bahn(13, "SemiBold SemiCondensed"), fill=(255, 120, 215))
        y += 14
    return im


def _mix(c, t, base=(255, 255, 255)):
    """Colour c mixed into base by t (0 to 1)."""
    return tuple(int(b + (v - b) * t) for v, b in zip(c, base))


def _real_pic(s):
    """The card's own picture or a configured file, never a generated backdrop."""
    if s.image is not None:
        return s.image.convert("RGB")
    for key in (s.scene, s.kind):
        if key and BACKGROUNDS.get(key):
            try:
                return _picture(BACKGROUNDS[key])
            except OSError:
                pass
    return None


def canvas(s):
    """The project website's look: a pale panel in the card's colour, a white card standing on
    the bottom edge, a tinted chip and dark type. A light theme for a desk in daylight."""
    a = s.accent
    ink, ink3 = (29, 32, 40), (104, 110, 124)
    deep = tuple(int(v * 0.55) for v in a)  # the accent, dark enough to read on white
    im = Image.new("RGB", (W, H), _mix(a, 0.10))
    bloom = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bloom).ellipse((86, -56, 214, 44), fill=120)
    im = Image.composite(Image.new("RGB", (W, H), _mix(a, 0.32)), im, bloom.filter(ImageFilter.GaussianBlur(20)))
    shadow = Image.new("L", (W, H), 0)
    ImageDraw.Draw(shadow).rounded_rectangle((7, 10, W - 8, H + 20), 9, fill=46)
    im = Image.composite(Image.new("RGB", (W, H), (36, 44, 64)), im, shadow.filter(ImageFilter.GaussianBlur(4)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((6, 7, W - 7, H + 12), 9, fill=(255, 255, 255), outline=_mix(ink, 0.09))

    f = sans(8, "Bold")
    iw = icon_width(s.icon, 8)
    lw = int(d.textlength(s.label, font=f)) + iw + 12
    d.rounded_rectangle((13, 14, 13 + lw, 26), 6, fill=_mix(a, 0.16), outline=_mix(a, 0.32))
    icon(d, (18, 20), s.icon, 8, deep, "lm")
    d.text((18 + iw + 3, 20), s.label, font=f, fill=deep, anchor="lm")

    photo = _real_pic(s) or (pic(s) if s.kind == "daily" else None)
    if photo is not None:
        thumb = cover(photo, 34, 34)
        im.paste(thumb, (W - 13 - 34, 13), rounded(thumb, 6))
        d.rounded_rectangle((W - 13 - 34, 13, W - 14, 46), 6, outline=_mix(ink, 0.12))
    elif s.data:
        spark(d, (W - 13 - 42, 15, W - 13, 29), s.data, deep)

    w = W - 26 if photo is None or not s.numeric else W - 26 - 40
    sizes = (36, 32, 28, 24) if s.numeric else (20, 18, 16, 14)
    text, f1 = fit_text(d, s.primary, lambda z: sans(z, "SemiBold"), w, sizes)
    d.text((12, 70), text, font=f1, fill=ink, anchor="ls")
    if s.secondary:
        sec, f2 = fit_text(d, s.secondary, lambda z: sans(z, "SemiBold"), W - 26, (11, 10))
        d.text((13, 86), sec, font=f2, fill=deep if s.numeric else ink3, anchor="ls")
    return im


THEMES = [("A", "Poster", poster), ("B", "Split", split), ("C", "Pixel", pixel), ("D", "Terminal", terminal),
          ("E", "Big type", bigtype), ("F", "Glass", glass), ("G", "E-ink", eink), ("H", "Neon", neon),
          ("I", "Canvas", canvas)]


BY_KEY = {key: fn for key, _, fn in THEMES}

def render(spec: Spec, theme="A") -> Image.Image:
    key = theme.get(spec.kind, theme.get("default", "A")) if isinstance(theme, dict) else theme
    return BY_KEY.get(str(key).upper(), poster)(spec).convert("RGB")
