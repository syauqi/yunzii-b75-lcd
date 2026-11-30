"""Render the demo pictures used in the README and on the website.

Sample content, the free photos in docs/photos (see CREDITS.md there) and generated
backdrops only: nothing is read from config.json, from art/ or from the keyboard,
so the output is safe to publish.

    .venv\\Scripts\\python tools\\export_demo.py   ->  docs/cards/*.png, docs/cards.png, docs/themes.png
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from b75lcd import themes  # noqa: E402
from b75lcd.themes import THEMES, H, W, Spec, font  # noqa: E402

OUT = ROOT / "docs"
PHOTOS = OUT / "photos"


def photo(name):
    return Image.open(PHOTOS / f"{name}.jpg").convert("RGB")


SAMPLES = [
    Spec("music", "NOW PLAYING", "Midnight Drive", "Neon Harbor", "spotify", (30, 215, 96), image=photo("music")),
    Spec("weather", "JAKARTA", "29°", "Rain", "cloud-rain", (86, 168, 255), scene="rain", tertiary="H 31°  L 24°", numeric=True),
    Spec("crypto", "BTC · USD", "97,420", "+2.4% 24h", "bitcoin", (247, 147, 26),
         data=[91, 90, 92, 91, 93, 92, 94, 96, 95, 94, 96, 97, 96, 98, 97.4], numeric=True),
    Spec("prayer", "NEXT PRAYER", "17:51", "Maghrib", "mosque", (120, 220, 170), numeric=True),
    Spec("football", "NEXT MATCH", "NEW v MAN", "Sat 22:00", "futbol", (240, 240, 240)),
    Spec("claude", "CLAUDE CODE", "Needs input", "my-project", "robot", (217, 119, 87)),
    Spec("whatsapp", "WHATSAPP", "Widya", "On my way!", "whatsapp", (37, 211, 102)),
    Spec("game", "PLAYING", "Hollow Garden", "Steam", "steam", (102, 192, 244), image=photo("game")),
    Spec("alert", "ALERT", "Build failed", "main · 3 tests red", "triangle-exclamation", (255, 96, 72)),
    Spec("daily", "MON 30 NOV", "Monday", "", "image", (255, 200, 87)),
]


def sheet(tiles, cols, scale=3, pad=12, cap=20):
    """tiles: list of (caption, image)."""
    rows = -(-len(tiles) // cols)
    cw, ch = W * scale, H * scale
    out = Image.new("RGB", (pad + cols * (cw + pad), pad + rows * (ch + cap + pad)), (17, 17, 19))
    d = ImageDraw.Draw(out)
    for i, (caption, img) in enumerate(tiles):
        x, y = pad + (i % cols) * (cw + pad), pad + (i // cols) * (ch + cap + pad)
        d.text((x, y + 1), caption, font=font("seguisb.ttf", 14), fill=(200, 200, 205))
        out.paste(img.resize((cw, ch), Image.Resampling.NEAREST), (x, y + cap))
    return out


def main() -> None:
    # Only the published sample photos, never the private pictures in art/.
    themes.set_backgrounds({k: str(PHOTOS / f"{k}.jpg") for k in ("weather", "football", "prayer", "daily")})
    (OUT / "cards").mkdir(parents=True, exist_ok=True)
    tiles = []
    for spec in SAMPLES:
        img = themes.render(spec, "A")
        img.save(OUT / "cards" / f"{spec.kind}.png")
        tiles.append((spec.kind, img))
    sheet(tiles, 5).save(OUT / "cards.png")
    sheet([(f"{key}  {name}", fn(SAMPLES[0]).convert("RGB")) for key, name, fn in THEMES], 3).save(OUT / "themes.png")
    for key, _, fn in THEMES:
        fn(SAMPLES[2]).convert("RGB").save(OUT / "cards" / f"theme-{key}.png")
    print(OUT / "cards.png")
    print(OUT / "themes.png")


if __name__ == "__main__":
    main()
