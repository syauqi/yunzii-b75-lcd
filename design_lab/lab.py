"""Design lab: render every card type in every theme, for picking. No device access.

    python design_lab/lab.py     ->  design_lab/sheet-<card>.png (3x) and design_lab/out/*.png (real size)
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))

from b75lcd.themes import THEMES, H, W, Spec, font  # noqa: E402

# Sample content only: nothing here is read from your PC or your config.

OUT = ROOT / "out"

SPECS = [
    Spec("music", "NOW PLAYING", "Midnight Drive", "Neon Harbor", "spotify", (30, 215, 96)),
    Spec("weather", "WEATHER", "27°", "Heavy rain", "cloud-showers-heavy", (86, 168, 255), tertiary="H 31°  L 24°", numeric=True),
    Spec("crypto", "BTC", "97,420", "+2.4%", "bitcoin", (247, 147, 26), tertiary="ETH 3,512   SOL 214",
         data=[91, 90, 92, 91, 93, 92, 94, 96, 95, 94, 96, 97, 96, 98, 97.4], numeric=True),
    Spec("claude", "CLAUDE CODE", "Needs input", "B75PROMAX", "robot", (217, 119, 87), tertiary="waiting 2 min"),
    Spec("whatsapp", "WHATSAPP", "Widya", "Have you eaten yet?", "whatsapp", (37, 211, 102), tertiary="2 new messages"),
    Spec("daily", "MON 30 NOV", "Soba stand", "Daily card", "sun", (255, 200, 87)),
]


def sheet(spec, cols=4, scale=3, pad=14, cap=22):
    rows = -(-len(THEMES) // cols)
    cw, ch = W * scale, H * scale
    out = Image.new("RGB", (pad + cols * (cw + pad), pad + rows * (ch + cap + pad)), (28, 28, 30))
    d = ImageDraw.Draw(out)
    for i, (key, name, fn) in enumerate(THEMES):
        card = fn(spec).convert("RGB")
        card.save(OUT / f"{spec.kind}-{key}.png")
        x = pad + (i % cols) * (cw + pad)
        y = pad + (i // cols) * (ch + cap + pad)
        out.paste(card.resize((cw, ch), Image.Resampling.NEAREST), (x, y + cap))
        d.text((x, y), f"{key}  {name}", font=font("segoeuib.ttf", 16), fill=(235, 235, 235))
    return out


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for spec in SPECS:
        path = ROOT / f"sheet-{spec.kind}.png"
        sheet(spec).save(path)
        print(path)
