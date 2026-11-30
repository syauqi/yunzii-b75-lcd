"""Capture the README pictures and the social preview from the website.

The pictures are pages under site/src/pages/art, drawn with the site's own
components. Build and serve the site first, then run this:

    npm --prefix site run build
    npm --prefix site run preview -- --port 4321 --host 127.0.0.1
    .venv\\Scripts\\python tools\\export_readme_art.py

Writes docs/readme/hero.png, cards.png, how.png and the 1200x630 social previews
to docs/og.png and site/public/og.png (home page) and site/public/og-studio.png
(studio page). It also starts the control panel in demo mode (sample data only) on
port 7576 and captures it to docs/readme/panel.png and site/public/panel.png.
Needs Chrome or Edge.

Name pictures to make only those: export_readme_art.py studio
"""

import os
import shutil
import socket
import time
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get("ART_BASE", "http://127.0.0.1:4321/yunzii-b75-lcd/art/")
SCALE = 2
README_WIDTH = 1760  # GitHub shows a README picture at most about 880 px wide: keep it sharp at 2x


def browser() -> str:
    candidates = [
        os.environ.get("CHROME", ""),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome") or "",
        shutil.which("google-chrome") or "",
    ]
    for c in candidates:
        if c and Path(c).exists():
            return c
    sys.exit("Chrome or Edge not found. Set CHROME to its path.")


def capture(shot: str, width: int, height: int, profile: str, url: str | None = None) -> Image.Image:
    out = Path(profile) / f"{shot}.png"
    subprocess.run(
        [browser(), "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={profile}",
         f"--window-size={width},{height}", f"--force-device-scale-factor={SCALE}",
         "--virtual-time-budget=6000", f"--screenshot={out}", url or f"{BASE}{shot}/"],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
    )
    return Image.open(out).convert("RGB")


def trim(im: Image.Image, pad: int) -> Image.Image:
    """Cut the empty canvas under the content, keeping `pad` px of it."""
    bg = Image.new("RGB", im.size, im.getpixel((2, im.height - 2)))
    box = ImageChops.difference(im, bg).convert("L").point(lambda v: 255 if v > 6 else 0).getbbox()
    if not box:
        return im
    return im.crop((0, 0, im.width, min(im.height, box[3] + pad)))


def save(im: Image.Image, path: Path, width: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if im.width != width:
        im = im.resize((width, round(im.height * width / im.width)), Image.Resampling.LANCZOS)
    im.save(path, optimize=True)
    print(f"{path.relative_to(ROOT)}  {im.width}x{im.height}  {path.stat().st_size // 1024} KB")


def capture_panel(profile: str) -> Image.Image:
    """The control panel with sample data, from a demo instance that can change nothing."""
    port = 7576
    proc = subprocess.Popen([sys.executable, "-m", "b75lcd", "panel", "--demo", "--port", str(port)], cwd=ROOT,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            with socket.socket() as sock:
                if sock.connect_ex(("127.0.0.1", port)) == 0:
                    break
            time.sleep(0.25)
        return capture("panel", 1440, 2300, profile, f"http://127.0.0.1:{port}/")
    finally:
        proc.terminate()


def main() -> None:
    wanted = set(sys.argv[1:]) or {"panel", "hero", "cards", "how", "og", "studio"}
    with tempfile.TemporaryDirectory() as profile:
        if "panel" in wanted:
            panel = trim(capture_panel(profile), 40 * SCALE)
            for path in (ROOT / "docs" / "readme" / "panel.png", ROOT / "site" / "public" / "panel.png"):
                save(panel, path, README_WIDTH)
        for shot, height in (("hero", 900), ("cards", 1500), ("how", 1400)):
            if shot in wanted:
                save(trim(capture(shot, 1280, height, profile), 48 * SCALE), ROOT / "docs" / "readme" / f"{shot}.png", README_WIDTH)
        if "og" in wanted:
            og = capture("og", 1200, 630, profile).resize((1200, 630), Image.Resampling.LANCZOS)
            for path in (ROOT / "docs" / "og.png", ROOT / "site" / "public" / "og.png"):
                save(og, path, 1200)
        if "studio" in wanted:
            og = capture("studio", 1200, 630, profile).resize((1200, 630), Image.Resampling.LANCZOS)
            save(og, ROOT / "site" / "public" / "og-studio.png", 1200)


if __name__ == "__main__":
    main()
