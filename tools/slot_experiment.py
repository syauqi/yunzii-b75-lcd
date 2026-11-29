"""Find out how the keyboard's picture slots behave. Interactive: run it in a terminal.

It does one step at a time on the keyboard, then asks what you see on the screen.
Answers go to state/slot-experiment.json.

What it sends: delete-picture x16 (wipes all pictures stored on the keyboard),
3 solid-colour uploads (3 flash writes), page-toggle x7, delete-picture x1.

    .venv\\Scripts\\python tools\\slot_experiment.py
"""

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from b75lcd import cards, daemon, sources  # noqa: E402
from b75lcd.device import Device  # noqa: E402
from b75lcd.protocol import tx_clear_picture, tx_page, tx_picture  # noqa: E402

RESULTS = sources.STATE_DIR / "slot-experiment.json"
COLOURS = {"RED": (255, 0, 0), "GREEN": (0, 200, 0), "BLUE": (0, 0, 255)}
PROMPT = "   What is on the screen?  r=red  g=green  b=blue  c=clock  a=your GIF  k=black  o=other  > "


def upload(colour):
    return tx_picture(cards.to_rgb565(cards.solid(COLOURS[colour])), replace=False)


STEPS = [("delete all pictures (x16)", lambda: [tx_clear_picture()] * 16)]
STEPS += [(f"upload {c}", lambda c=c: [upload(c)]) for c in COLOURS]
STEPS += [(f"toggle #{i}", lambda: [tx_page("picture")]) for i in range(1, 5)]
STEPS += [("delete the picture now showing (x1)", lambda: [tx_clear_picture()])]
STEPS += [(f"toggle #{i}", lambda: [tx_page("picture")]) for i in range(5, 8)]


def main() -> None:
    lock = None
    while lock is None:
        try:
            lock = daemon._single_instance()
        except SystemExit:
            print("The b75lcd daemon is still running. Press Ctrl+C in its terminal tab. Waiting...", flush=True)
            time.sleep(3)
    print(__doc__)
    input(f"{len(STEPS)} steps. Keyboard on the USB cable, yunzii-game.com tab closed. Press Enter to start, Ctrl+C to cancel. ")
    results = []
    for n, (label, build) in enumerate(STEPS, 1):
        print(f"\n[{n}/{len(STEPS)}] {label} ...", flush=True)
        entry = {"step": n, "action": label}
        try:
            with Device(armed=True) as dev:
                for seq in build():
                    dev.run(seq)
                    time.sleep(0.2)
            entry["echo_bytes"] = {f"0x{b:02X}": c for b, c in dev.ack_bytes.items()}
            entry["resends"] = dev.resends
        except Exception as e:
            entry["error"] = f"{type(e).__name__}: {e}"
            print(f"   device error: {entry['error']}")
        time.sleep(1.0)
        entry["seen"] = input(PROMPT).strip().lower()
        results.append(entry)
        RESULTS.write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"\nDone. Saved to {RESULTS}. You can restart the daemon now.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\ncancelled")
