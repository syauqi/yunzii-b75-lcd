"""Command line for the B75 PRO MAX screen.

Every command that would send something to the keyboard is a dry-run that
prints the frames, unless --write is given.
"""

from __future__ import annotations

import argparse
import sys

from . import protocol
from .protocol import Step


def _print_steps(steps: list[Step]) -> None:
    shown_pixels = 0
    for step in steps:
        if step.label.startswith("pixels"):
            shown_pixels += 1
            if shown_pixels > 2:
                continue
        settle = f"  then wait {step.settle * 1000:.0f} ms" if step.settle else ""
        print(f"  {step.frame[:20].hex(' ')} ..  {step.label}{settle}")
    if shown_pixels > 2:
        print(f"  .. {shown_pixels - 2} more pixel frames")


def _execute(steps: list[Step], args, what: str) -> None:
    if not args.write:
        print(f"DRY-RUN ({what}): {len(steps)} HID reports, nothing sent. Add --write to send.")
        _print_steps(steps)
        return
    from .device import Device

    with Device(armed=True, verbose=args.verbose) as dev:
        dev.run(steps)
    acks = ", ".join(f"0x{b:02X} x{n}" for b, n in sorted(dev.ack_bytes.items())) or "none"
    print(f"sent {what}: {len(steps)} reports, echo byte 6 values: {acks}, resends: {dev.resends}")


def _colour(text: str) -> tuple[int, int, int]:
    text = text.lstrip("#")
    if len(text) != 6:
        raise argparse.ArgumentTypeError("colour must be RRGGBB hex")
    return tuple(int(text[i : i + 2], 16) for i in (0, 2, 4))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="b75lcd", description=__doc__)
    ap.add_argument("--write", action="store_true", help="really send to the keyboard (default: dry-run)")
    ap.add_argument("-v", "--verbose", action="store_true", help="show HID traffic")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("info", help="list the screen interface (read-only)")
    sub.add_parser("time", help="set the home-page clock and date")
    p = sub.add_parser("page", help="switch the screen page")
    p.add_argument("page", choices=sorted(protocol.PAGES))
    sub.add_parser("clear-picture", help="delete the current picture (flash write)")
    p = sub.add_parser("solid", help="upload one solid-colour frame (flash write)")
    p.add_argument("colour", type=_colour, help="RRGGBB")
    p.add_argument("--append", action="store_true", help="do not delete the current picture first")
    p = sub.add_parser("image", help="upload an image file (flash write)")
    p.add_argument("file")
    p.add_argument("--append", action="store_true", help="do not delete the current picture first")
    p = sub.add_parser("preview", help="render every live card to PNG files, no device access")
    p.add_argument("--theme", help="theme letter A-I (default: config.json)")
    p = sub.add_parser("alert", help="queue an alert card for the daemon")
    p.add_argument("text", nargs="?")
    p.add_argument("--ttl", type=float, default=300, help="seconds to show it (default 300)")
    p.add_argument("--level", choices=["warn", "error"], default="warn")
    p.add_argument("--clear", action="store_true", help="remove all queued alerts")
    sub.add_parser("stop", help="stop the daemon that was started at login")
    p = sub.add_parser("gif", help="upload an animation to the keyboard's GIF page (flash write)")
    p.add_argument("file")
    p.add_argument("--frames", type=int, default=40, help="most frames to send (default 40, at most 160)")
    p.add_argument("--fps", type=int, help="playback speed (default: from the file)")
    p = sub.add_parser("panel", help="open the control panel on http://127.0.0.1:7575 (starts the daemon)")
    p.add_argument("--port", type=int, default=7575)
    p.add_argument("--open", action="store_true", help="open it in the browser")
    p.add_argument("--no-daemon", action="store_true", help="do not start the daemon")
    p.add_argument("--demo", action="store_true", help="sample data only, nothing can be changed (for screenshots)")
    p = sub.add_parser("daemon", help="keep the screen updated (settings in config.json)")
    p.add_argument("--theme", help="theme letter A-I (default: config.json)")
    p.add_argument("--tick", type=float, default=0.25, help="seconds between checks")

    args = ap.parse_args(argv)

    if args.cmd == "info":
        from .device import find

        devs = find()
        for d in devs:
            print(
                f"{d.get('product_string') or '?'}: VID {d['vendor_id']:04X} PID {d['product_id']:04X}, "
                f"usage page {d['usage_page']:04X} usage {d['usage']:02X}, interface {d.get('interface_number')}"
            )
        if not devs:
            print("no screen interface found (keyboard must be on the USB cable)")
        return 0 if devs else 1

    if args.cmd == "time":
        _execute(protocol.tx_time(), args, "time sync")
    elif args.cmd == "page":
        _execute(protocol.tx_page(args.page), args, f"page {args.page}")
    elif args.cmd == "clear-picture":
        _execute(protocol.tx_clear_picture(), args, "delete picture")
    elif args.cmd in ("solid", "image"):
        from PIL import Image

        from . import cards

        img = cards.solid(args.colour) if args.cmd == "solid" else cards.fit(Image.open(args.file))
        _execute(protocol.tx_picture(cards.to_rgb565(img), replace=not args.append), args, "picture upload")
    elif args.cmd == "preview":
        from PIL import Image

        from . import daemon, providers, sources, themes

        cfg = daemon.load_config()
        theme = args.theme or cfg.get("theme", "A")
        refresher = providers.Refresher(cfg)
        refresher.refresh_once()
        sources.STATE_DIR.mkdir(exist_ok=True)
        names = list(refresher.cards)
        sheet = Image.new("RGB", (10 + 4 * 490, 10 + -(-len(names) // 4) * 298), (28, 28, 30))
        for i, name in enumerate(names):
            img = themes.render(refresher.cards[name], theme)
            img.save(sources.STATE_DIR / f"preview-{name}.png")
            sheet.paste(img.resize((480, 288), Image.Resampling.NEAREST), (10 + (i % 4) * 490, 10 + (i // 4) * 298))
        sheet.save(sources.STATE_DIR / "preview-sheet.png")
        print(f"cards with something to show: {', '.join(names) or 'none'}")
        print(sources.STATE_DIR / "preview-sheet.png")
    elif args.cmd == "alert":
        from . import sources

        if args.clear:
            sources.clear_alerts()
            print("alerts cleared")
        elif args.text:
            sources.add_alert(args.text, args.ttl, args.level)
            print(f"alert queued for {args.ttl:.0f}s")
        else:
            ap.error("alert needs TEXT or --clear")
    elif args.cmd == "daemon":
        from . import daemon

        try:
            daemon.run(write=args.write, theme=args.theme, tick=args.tick, verbose=args.verbose)
        except KeyboardInterrupt:
            print("stopped")
        except Exception:  # started at login there is no console: leave the reason in the log
            import traceback

            daemon.log("daemon crashed:\n" + traceback.format_exc())
            raise
    elif args.cmd == "stop":
        from . import daemon

        print(daemon.stop_running())
    elif args.cmd == "gif":
        from . import cards, panel
        from .device import Device
        from .protocol import GIF_MAX_FRAMES, tx_gif, tx_page

        frames, fps, total = cards.gif_frames(args.file, max(1, min(GIF_MAX_FRAMES, args.frames)))
        fps = args.fps or fps
        est = panel._gif_estimate(len(frames))
        print(f"{len(frames)} of {total} frames at {fps} fps: about {est['seconds']} s and {est['flash_kb']} KB of flash writes")
        if not args.write:
            print("dry run: add --write to send it")
            return 0
        if panel.daemon_running():
            print("the daemon is running: stop it first (python -m b75lcd stop), or upload from the panel")
            return 1
        steps = tx_gif([cards.to_rgb565(f) for f in frames], fps)
        with Device(armed=True) as dev:
            for i in range(0, len(steps), 120):
                dev.run(steps[i : i + 120])
                print(f"  {min(len(steps), i + 120)}/{len(steps)} reports", end="\r", flush=True)
            dev.run(tx_page("gif"))
        print("\nsent to the GIF page")
    elif args.cmd == "panel":
        from . import panel

        panel.serve(args.port, open_browser=args.open, with_daemon=not args.no_daemon, demo=args.demo)
    return 0


if __name__ == "__main__":
    sys.exit(main())
