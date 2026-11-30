"""Pick which card to show, render it, and push it to the keyboard only when needed.

Which card:
  1. a pinned card (Ctrl+Alt+Down), if it has something to show
  2. interrupts: alert, WhatsApp, Claude Code
  3. a card picked by hand (Ctrl+Alt+Left/Right), for one rotation period
  4. live: music/video playing, Steam game running
  5. otherwise the rotation in config.json, one card per rotate_minutes

Cards live in the keyboard's picture slots (see deck.py). Showing a card that is
already stored is a page toggle and uploads nothing, so rotating and flipping
between cards is free. A flash write happens only when a card's content changed:
  - event cards (music, alerts, WhatsApp, Claude, live match) upload when they change
  - rotation cards upload at most once per refresh_minutes; in between the stored
    version is shown
  - a daily cap (default 200) bounds the total, with the last few kept for interrupts
  - a new card must stay unchanged for a moment first (2 s, or 0.5 s after a hotkey),
    so quick track skips cost one upload
  - while the keyboard is switched to its GIF or home page (Ctrl+Alt+Up) nothing is sent
"""

from __future__ import annotations

import ctypes
import datetime as _dt
import json
import queue
import threading
import time
from ctypes import wintypes
from pathlib import Path

from . import cards, sources, themes
from .deck import Deck
from .device import Device
from .protocol import tx_page, tx_time
from .providers import Refresher

MIN_GAP_FLOOR = 2.0   # seconds; config cannot go below this
SETTLE = 2.0          # seconds a new card must stay unchanged before it is pushed
HOTKEY_SETTLE = 0.5   # same, right after a hotkey: you asked for it, show it fast
RENDER_EVERY = 1.0    # seconds between redraws when nothing was asked for
CONFIG_FILE = Path(__file__).resolve().parent.parent / "config.json"
STATE_FILE = sources.STATE_DIR / "state.json"
DECK_FILE = sources.STATE_DIR / "deck.json"
PREVIEW_FILE = sources.STATE_DIR / "preview.png"

INTERRUPTS = ["alert", "whatsapp", "claude"]
LIVE = ["match", "media", "game"]  # match = football game in progress
EVENT_CARDS = INTERRUPTS + LIVE
GRACE = {"interrupt": 5.0, "live": 120.0}  # seconds an ended event card keeps its slot (pause/resume is not a re-upload)
PAGES = ["picture", "gif", "home"]

# The control panel talks to the daemon through small files: each one is a command, read
# and deleted on the next tick and handled like a hotkey. The daemon answers in NOW_FILE.
COMMAND_DIR = sources.STATE_DIR / "commands"
NOW_FILE = sources.STATE_DIR / "now.json"


def _read_commands() -> list[dict]:
    out = []
    if not COMMAND_DIR.exists():
        return out
    for f in sorted(COMMAND_DIR.glob("*.json")):
        try:
            out.append(json.loads(f.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            pass
        f.unlink(missing_ok=True)
    return out


def load_config() -> dict:
    """Read config.json, creating it from config.example.json on first run."""
    if not CONFIG_FILE.exists():
        example = CONFIG_FILE.with_name("config.example.json")
        CONFIG_FILE.write_text(example.read_text(encoding="utf-8"), encoding="utf-8")
        print(f"created {CONFIG_FILE.name} from the example: edit it to set your city, coin and team")
    cfg = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    themes.set_backgrounds(cfg.get("backgrounds"))
    return cfg


LOG_FILE = sources.STATE_DIR / "daemon.log"
PID_FILE = sources.STATE_DIR / "daemon.pid"
_log_to_file = False  # set for the writing daemon: at login it runs with no console window


def log(msg: str) -> None:
    now = _dt.datetime.now()
    try:
        print(f"[{now:%H:%M:%S}] {msg}", flush=True)
    except Exception:
        pass  # no console (pythonw)
    if _log_to_file:
        try:
            if LOG_FILE.exists() and LOG_FILE.stat().st_size > 1_000_000:
                LOG_FILE.replace(LOG_FILE.with_suffix(".log.1"))
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                f.write(f"[{now:%Y-%m-%d %H:%M:%S}] {msg}\n")
        except OSError:
            pass


def stop_running() -> str:
    """Stop the writing daemon started at login (it has no window to press Ctrl+C in)."""
    import os
    import signal

    try:
        pid = int(PID_FILE.read_text())
    except (OSError, ValueError):
        return "no daemon recorded as running"
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        PID_FILE.unlink(missing_ok=True)
        return f"daemon (pid {pid}) was not running"
    PID_FILE.unlink(missing_ok=True)
    return f"stopped daemon (pid {pid})"


def _single_instance():
    """Hold a lock so two writing daemons cannot both push (each would spend flash writes)."""
    import msvcrt

    sources.STATE_DIR.mkdir(exist_ok=True)
    handle = open(sources.STATE_DIR / "daemon.lock", "a+")
    handle.seek(0)
    try:
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        handle.close()
        raise SystemExit("another b75lcd daemon is already writing to the keyboard; not starting a second one")
    return handle  # the lock lasts as long as this stays open


class PushBudget:
    def __init__(self, cfg: dict, persist: bool):
        p = cfg.get("push", {})
        self.min_gap = max(MIN_GAP_FLOOR, p.get("min_gap_seconds", 3))
        self.daily_cap = p.get("daily_cap", 200)
        self.reserve = p.get("reserve_for_alerts", 20)
        self.ambient_refresh = 60.0 * cfg.get("refresh_minutes", 60)
        self.rotation = set(cfg.get("rotation", []))
        self.persist = persist  # a dry-run must not touch the record of what is really on the screen
        self.state = {"last_push": 0.0, "last_digest": None, "last_kind": None, "day": "", "count": 0}
        if persist:
            try:
                self.state.update(json.loads(STATE_FILE.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                pass

    def count_today(self) -> int:
        return self.state["count"] if self.state["day"] == _dt.date.today().isoformat() else 0

    def blocked(self, now: float, name: str) -> str | None:
        """Reason a push of card `name` is not allowed right now, or None if it is."""
        since = now - self.state["last_push"]
        if since < self.min_gap:
            return f"gap, {self.min_gap - since:.0f}s left"
        used = self.count_today()
        if used >= self.daily_cap:
            return f"daily cap of {self.daily_cap} reached"
        if name not in INTERRUPTS and used >= self.daily_cap - self.reserve:
            return f"last {self.reserve} pushes today are kept for alerts"
        return None

    def record(self, now: float, digest: str, name: str) -> None:
        today = _dt.date.today().isoformat()
        if self.state["day"] != today:
            self.state.update(day=today, count=0)
        self.state.update(last_push=now, last_digest=digest, last_kind=name, count=self.state["count"] + 1)
        if self.persist:
            sources.STATE_DIR.mkdir(exist_ok=True)
            STATE_FILE.write_text(json.dumps(self.state), encoding="utf-8")


class Selector:
    def __init__(self, cfg: dict):
        self.rotation = list(cfg.get("rotation", []))
        self.period = float(cfg.get("rotate_seconds") or 60 * cfg.get("rotate_minutes", 10))
        self.pinned: str | None = None
        self.manual: str | None = None
        self.manual_until = 0.0
        self.rot_index = 0
        self.rot_at = time.monotonic()
        self.forced = False  # the user asked for this card: show it fast
        self.dismissed: set[str] = set()  # interrupts the user moved past with a hotkey

    def order(self, have) -> list[str]:
        return [n for n in INTERRUPTS + LIVE + self.rotation if n in have]

    def choose(self, have, now: float) -> str | None:
        self.dismissed &= set(have)  # an interrupt that ended and comes back counts as new
        if self.pinned in have:
            return self.pinned
        for n in INTERRUPTS:
            if n in have and n not in self.dismissed:
                return n
        if self.manual in have and now < self.manual_until:
            return self.manual
        self.manual = None
        for n in LIVE:
            if n in have:
                return n
        rot = [n for n in self.rotation if n in have]
        if not rot:
            return None
        if now - self.rot_at >= self.period:
            self.rot_index += 1
            self.rot_at = now
        return rot[self.rot_index % len(rot)]

    def show(self, card: str, have, now: float) -> str | None:
        """The user picked this card (from the panel): hold it like a hotkey pick."""
        if card not in have:
            return None
        self.manual = card
        self.manual_until = now + 600
        self.forced = True
        self.dismissed = {n for n in INTERRUPTS if n in have} - {card}
        if self.pinned:
            self.pinned = card
        return card

    def step(self, delta: int, have, current: str | None, now: float) -> str | None:
        order = self.order(have)
        if not order:
            return None
        i = order.index(current) if current in order else -1
        self.manual = order[(i + delta) % len(order)]
        self.manual_until = now + 600
        self.forced = True
        # Picking a card by hand dismisses the interrupts showing right now (a new one still breaks in).
        self.dismissed = {n for n in INTERRUPTS if n in have} - {self.manual}
        if self.pinned:
            self.pinned = self.manual
        return self.manual


_now_last: str | None = None


def _write_now(current, page, selector, have, waiting: str | None = None, showing: str | None = None) -> None:
    """What is on screen and what could be, for the control panel. Written only on change.
    waiting: why `current` cannot be uploaded today; showing: the stored card on screen meanwhile."""
    global _now_last
    left = max(0, int(selector.manual_until - time.monotonic())) if selector.manual else 0
    state = {"current": current, "page": page, "pinned": selector.pinned, "picked": selector.manual,
             "picked_for": left // 30 * 30, "available": sorted(have), "waiting": waiting, "showing": showing}
    text = json.dumps(state)
    if text != _now_last:
        try:
            sources.STATE_DIR.mkdir(exist_ok=True)
            NOW_FILE.write_text(text, encoding="utf-8")
            _now_last = text
        except OSError:
            pass


# --- global hotkeys --------------------------------------------------------------

HOTKEYS = {1: ("next", 0x27), 2: ("prev", 0x25), 3: ("pin", 0x28), 4: ("page", 0x26)}  # Ctrl+Alt + Right/Left/Down/Up


def _hotkey_thread(events: queue.Queue) -> None:
    user32 = ctypes.windll.user32
    for ident, (name, vk) in HOTKEYS.items():
        if not user32.RegisterHotKey(None, ident, 0x0002 | 0x0001 | 0x4000, vk):  # CONTROL | ALT | NOREPEAT
            log(f"hotkey for '{name}' is taken by another program; skipped")
    msg = wintypes.MSG()
    while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
        if msg.message == 0x0312 and msg.wParam in HOTKEYS:  # WM_HOTKEY
            events.put(HOTKEYS[msg.wParam][0])


# --- main loop -------------------------------------------------------------------

def run(*, write: bool, theme: str | None, tick: float, verbose: bool) -> None:
    cfg = load_config()
    theme = theme or cfg.get("theme", "A")
    lock = _single_instance() if write else None  # noqa: F841 (kept open for the lock)
    if write:
        import os

        global _log_to_file
        _log_to_file = True
        PID_FILE.write_text(str(os.getpid()))
    budget = PushBudget(cfg, persist=write)
    selector = Selector(cfg)
    refresher = Refresher(cfg, log)
    refresher.start()
    events: queue.Queue = queue.Queue()
    threading.Thread(target=_hotkey_thread, args=(events,), daemon=True).start()
    log(
        f"daemon start: {'WRITING to keyboard' if write else 'dry-run, previews only'}, theme {theme}, "
        f"gap {budget.min_gap:.0f}s, cap {budget.daily_cap}/day ({budget.count_today()} used), "
        f"rotation {'/'.join(selector.rotation)} every {selector.period:.0f}s, "
        f"rotation cards refresh every {budget.ambient_refresh / 60:.0f} min"
    )
    log("hotkeys: Ctrl+Alt+Right next, Left previous, Down pin, Up keyboard page (picture/GIF/home)")
    if write:
        try:
            with Device(armed=True) as dev:
                dev.run(tx_time())
            log("clock synced")
        except Exception as e:  # at login the keyboard may be on 2.4G or unplugged: keep running
            log(f"clock not synced: {e}")
    refresher.ready.wait(20)

    deck = Deck(DECK_FILE if write else None)
    if not write:
        deck.dirty = False  # dry-run: pretend the keyboard starts empty

    def send(seqs) -> None:
        if not write or not seqs:
            return
        dev = Device(armed=True)
        dev.open()  # fails here when unplugged: nothing was sent, the slot record still holds
        try:
            for seq in seqs:
                dev.run(seq)
                time.sleep(0.15)  # let the screen finish drawing before the next toggle
        except Exception:
            deck.dirty = True  # stopped part-way: the slot record can no longer be trusted
            raise
        finally:
            dev.close()

    gone: dict[str, float] = {}
    waiting: dict[str, str] = {}  # card -> why today's upload budget holds it back
    repush = False
    last_error = None

    page = "picture"
    current: str | None = None
    last_seen, seen_at, announced, rendered_at = None, 0.0, False, 0.0
    while True:
        try:
            have = dict(refresher.cards)
            mono = time.monotonic()
            for c in _read_commands():  # from the control panel
                cmd = c.get("cmd")
                if cmd == "show" and c.get("card") in have:
                    events.put(("show", c["card"]))
                elif cmd in ("next", "prev", "pin", "unpin"):
                    events.put(cmd)
                elif cmd == "page" and c.get("page") in PAGES:
                    events.put(("page", c["page"]))
                elif cmd == "show":
                    log(f"panel: {c.get('card')} card has nothing to show right now")
            while not events.empty():
                ev = events.get()
                if isinstance(ev, tuple) and ev[0] == "show":
                    picked = selector.show(ev[1], have, mono)
                    log(f"panel show: {picked}")
                elif ev == "unpin":
                    selector.pinned = None
                    log("panel: unpinned")
                elif isinstance(ev, tuple) and ev[0] == "page":
                    if ev[1] != page:
                        page = ev[1]
                        if write and page != "picture":
                            with Device(armed=True) as dev:
                                dev.run(tx_page(page))  # page switch: no flash write
                        if page == "picture":
                            repush = True  # back from another page: upload once so the slot on screen is known
                            selector.forced = True
                        log(f"panel page: keyboard on {page} page" + ("" if page == "picture" else ", pushes paused"))
                elif ev in ("next", "prev"):
                    picked = selector.step(1 if ev == "next" else -1, have, current, mono)
                    log(f"hotkey {ev}: {picked}")
                elif ev == "pin":
                    selector.pinned = None if selector.pinned else current
                    log(f"hotkey pin: {'pinned ' + str(selector.pinned) if selector.pinned else 'unpinned'}")
                elif ev == "page":
                    page = PAGES[(PAGES.index(page) + 1) % len(PAGES)]
                    if write and page != "picture":
                        with Device(armed=True) as dev:
                            dev.run(tx_page(page))  # page switch: no flash write
                    if page == "picture":
                        repush = True  # coming back from another page: upload once so the slot on screen is known
                        selector.forced = True
                    log(f"hotkey page: keyboard on {page} page" + ("" if page == "picture" else ", pushes paused"))
            name = selector.choose(have, mono)
            _write_now(name, page, selector, have, waiting.get(name) if name else None, deck.showing())
            if name != current:
                current = name
                if verbose:
                    log(f"card: {current}")
            if name is None or page != "picture" or (not selector.forced and mono - rendered_at < RENDER_EVERY):
                time.sleep(tick)
                continue
            rendered_at = mono
            if deck.dirty:
                deck.reset(send)
                log("picture slots emptied; cards upload as they come up")
            img = themes.render(have[name], theme)
            pixels = cards.to_rgb565(img)
            digest = cards.digest(pixels)
            if digest != last_seen:
                last_seen, seen_at, announced = digest, mono, False
                sources.STATE_DIR.mkdir(exist_ok=True)
                img.save(PREVIEW_FILE)
            now = time.time()
            for old in [x["name"] for x in deck.slots]:  # free the slots of event cards that ended
                if old in have or old not in EVENT_CARDS:
                    gone.pop(old, None)
                elif old != name and now - gone.setdefault(old, now) > GRACE["interrupt" if old in INTERRUPTS else "live"]:
                    deck.remove(old, send)
                    gone.pop(old, None)
                    log(f"removed ended {old} card ({len(deck.slots)} slots in use)")
            slot = deck.get(name)
            stale = slot is None or slot["digest"] != digest
            if stale and slot and name in budget.rotation and now - slot["at"] < budget.ambient_refresh:
                stale = False  # rotation cards: show the stored version until the refresh period is up
            if not (stale or repush):
                waiting.pop(name, None)
            if stale or repush:
                reason = budget.blocked(now, name)
                if reason and not reason.startswith("gap"):
                    waiting[name] = reason
                if reason:
                    if verbose or not announced:
                        log(f"{name} card changed, waiting: {reason}")
                    announced = True
                elif mono - seen_at >= (HOTKEY_SETTLE if selector.forced else SETTLE):
                    started = time.monotonic()
                    deck.put(name, pixels, digest, now, send)
                    budget.record(now, digest, name)
                    waiting.pop(name, None)
                    selector.forced = repush = False
                    slot = None
                    log(f"{'uploaded' if write else 'would upload'} {name} card in {time.monotonic() - started:.1f}s "
                        f"({budget.count_today()}/{budget.daily_cap} today, {len(deck.slots)} slots in use)")
                if slot and deck.showing() != name:
                    deck.show(name, send)  # meanwhile show the stored version
            elif deck.showing() != name:
                deck.show(name, send)
                selector.forced = False
                if verbose:
                    log(f"switched to {name} (no upload)")
        except KeyboardInterrupt:
            raise
        except Exception as e:  # unplugged, web app holding the interface, ...
            text = f"{type(e).__name__}: {e}"
            if text != last_error:  # say it once, not every 5 s while the keyboard is away
                log(f"error: {text}")
                last_error = text
            # The keyboard was away and may have power-cycled: upload once on return so the
            # slot on screen is known again. Only for device trouble, so another kind of
            # error can never turn into an upload loop.
            if write and ("screen interface" in text or isinstance(e, (OSError, TimeoutError))):
                repush = True
            time.sleep(5)
        time.sleep(tick)
