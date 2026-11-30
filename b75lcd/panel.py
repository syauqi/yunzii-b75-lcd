"""Local control panel for the keyboard screen: http://127.0.0.1:7575

    .venv\\Scripts\\python -m b75lcd panel

Serves the built web app (b75lcd/web) and a small JSON API. It starts, stops and
restarts the daemon, changes config.json, renders card previews, sends alerts and
stores card pictures. It listens on 127.0.0.1 only. Every API call needs the
token that is written into the page when it is served, and requests from other
sites are refused, so a web page you visit cannot drive the keyboard.
"""

from __future__ import annotations

import io
import json
import mimetypes
import os
import secrets
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image

from . import cards, daemon, providers, sources, themes, wear
from .device import Device
from .protocol import GIF_MAX_FRAMES, tx_gif
from .themes import THEMES, Spec

ROOT = Path(__file__).resolve().parent.parent
WEB = Path(__file__).resolve().parent / "web"
ART = ROOT / "art"
HOST, PORT = "127.0.0.1", 7575
TOKEN = secrets.token_urlsafe(24)
MAX_UPLOAD = 15 * 1024 * 1024

# What the panel calls each card, and which ones can sit in the rotation.
CARDS = {
    "media": ("Now playing", "live"),
    "game": ("Steam game", "live"),
    "match": ("Live match", "live"),
    "alert": ("Alert", "interrupt"),
    "whatsapp": ("WhatsApp", "interrupt"),
    "claude": ("Claude Code", "interrupt"),
    "weather": ("Weather", "rotation"),
    "crypto": ("Crypto price", "rotation"),
    "prayer": ("Prayer time", "rotation"),
    "football": ("Football", "rotation"),
    "daily": ("Daily picture", "rotation"),
    "calendar": ("Calendar", "rotation"),
}
# Background keys in config.json use the card kind; the music card's kind is "music".
KIND = {"media": "music", "match": "football"}

# Shown when a card has nothing live to say (no song playing, no message yet).
SAMPLES = {
    "media": Spec("music", "NOW PLAYING", "Midnight Drive", "Neon Harbor", "spotify", (30, 215, 96)),
    "game": Spec("game", "PLAYING", "Hollow Garden", "Steam", "steam", (102, 192, 244)),
    "match": Spec("football", "LIVE 67'", "MUN 2-1 NEW", "Old Trafford", "futbol", (240, 240, 240)),
    "alert": Spec("alert", "ALERT", "Build failed", "main · 3 tests red", "triangle-exclamation", (255, 96, 72)),
    "whatsapp": Spec("whatsapp", "WHATSAPP", "Widya", "On my way!", "whatsapp", (37, 211, 102)),
    "claude": Spec("claude", "CLAUDE CODE", "Needs input", "my-project", "robot", (217, 119, 87)),
    "weather": Spec("weather", "JAKARTA", "29°", "Rain", "cloud-rain", (86, 168, 255), scene="rain", numeric=True),
    "crypto": Spec("crypto", "BTC · USD", "97,420", "+2.4% 24h", "bitcoin", (247, 147, 26),
                   data=[91, 90, 92, 91, 93, 92, 94, 96, 95, 94, 96, 97, 96, 98, 97.4], numeric=True),
    "prayer": Spec("prayer", "NEXT PRAYER", "17:51", "Maghrib", "mosque", (120, 220, 170), numeric=True),
    "football": Spec("football", "NEXT MATCH", "NEW v MAN", "Sat 22:00", "futbol", (240, 240, 240)),
    "daily": Spec("daily", time.strftime("%a %d %b").upper(), time.strftime("%A"), "", "image", (255, 200, 87)),
    "calendar": Spec("calendar", "NEXT", "Stand-up", "in 15 min", "calendar", (86, 168, 255)),
}


# --- demo mode -------------------------------------------------------------
# `panel --demo` shows sample cards (with the free photos in docs/photos) and a made-up
# status, reads config.example.json, and refuses every change. It is for screenshots of
# the panel that contain nothing from your own setup.

DEMO = False
PHOTOS = ROOT / "docs" / "photos"


def _demo_setup() -> None:
    global DEMO
    DEMO = True
    themes.set_backgrounds({k: str(PHOTOS / f"{k}.jpg") for k in ("weather", "football", "prayer", "daily")})
    for card, photo in (("media", "music"), ("game", "game")):
        try:
            SAMPLES[card].image = Image.open(PHOTOS / f"{photo}.jpg").convert("RGB")
        except OSError:
            pass


def _demo_status() -> dict:
    cfg = json.loads((ROOT / "config.example.json").read_text(encoding="utf-8"))
    slots = ["weather", "crypto", "prayer", "football", "daily", "media"]
    log = [
        "[2026-11-30 09:00:00] daemon start: WRITING to keyboard, theme A, gap 3s, cap 200/day (36 used)",
        "[2026-11-30 09:00:01] clock synced",
        "[2026-11-30 09:00:03] uploaded weather card in 1.6s (37/200 today, 1 slots in use)",
        "[2026-11-30 09:12:40] panel show: media",
        "[2026-11-30 09:12:41] hotkey next: weather",
    ]
    return {
        "running": True, "theme": "A", "themes": [{"key": k, "name": n} for k, n, _ in THEMES],
        "rotation": cfg["rotation"], "rotate_seconds": cfg.get("rotate_seconds", 30),
        "refresh_minutes": cfg.get("refresh_minutes", 60), "uploads": {"today": 37, "cap": 200},
        "wear": {"since": "2026-11-01", "pictures": 1840, "gif_frames": 40, "deletes": 310, "kb": 56400,
                 "writes": 1880, "rated": wear.RATED, "share": 1.88},
        "deck": {"slots": slots, "showing": "media"}, "whatsapp_sender": "Widya",
        "cards": [{"id": cid, "name": name, "group": group, "in_rotation": cid in cfg["rotation"], "background": None}
                  for cid, (name, group) in CARDS.items()],
        "log": log,
        "now": {"current": "media", "page": "picture", "pinned": None, "picked": None, "picked_for": 0,
                "available": ["media", "weather", "crypto", "prayer", "football", "daily", "whatsapp", "game"]},
        "theme_overrides": {},
        "settings": {"location": cfg["location"], "crypto": cfg["crypto"], "football": cfg.get("football") or
                     {"league": "eng.1", "team_id": 360, "name": "Manchester United"},
                     "whatsapp": {"sender": "Widya", "minutes": 5, "show_message": True},
                     "push": cfg["push"], "refresh_minutes": cfg.get("refresh_minutes", 60)},
        "gif": {"state": "idle", "done": 0, "total": 0, "message": ""},
    }


# --- daemon control -------------------------------------------------------

def _python_alive(pid: int) -> bool:
    """True if `pid` is a running Python process. Asks Windows, never signals the process."""
    import ctypes
    from ctypes import wintypes

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.OpenProcess.restype = wintypes.HANDLE
    handle = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return False
    try:
        code = wintypes.DWORD()
        if not k32.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:  # STILL_ACTIVE
            return False
        size = wintypes.DWORD(1024)
        name = ctypes.create_unicode_buffer(1024)
        if not k32.QueryFullProcessImageNameW(handle, 0, name, ctypes.byref(size)):
            return False
        return "python" in Path(name.value).name.lower()
    finally:
        k32.CloseHandle(handle)


def daemon_running() -> bool:
    """The writing daemon records its PID in state/daemon.pid while it runs."""
    try:
        pid = int(daemon.PID_FILE.read_text())
    except (OSError, ValueError):
        return False
    return _python_alive(pid)


_device_busy = threading.Event()  # set while a GIF upload has the keyboard open


def _not_busy() -> None:
    if _device_busy.is_set():
        raise ValueError("a GIF upload is using the keyboard; wait for it to finish")


def start_daemon() -> None:
    _not_busy()
    if daemon_running():
        return
    daemon.log("panel: starting the daemon")
    exe = Path(sys.executable)
    windowless = exe.with_name("pythonw.exe")
    flags = 0x00000008 | 0x00000200 | 0x08000000  # DETACHED_PROCESS, NEW_PROCESS_GROUP, NO_WINDOW
    subprocess.Popen([str(windowless if windowless.exists() else exe), "-m", "b75lcd", "--write", "daemon"],
                     cwd=ROOT, creationflags=flags, close_fds=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        if daemon_running():
            return
        time.sleep(0.25)


def stop_daemon() -> None:
    _not_busy()
    daemon.log("panel: stopping the daemon")
    daemon.stop_running()
    for _ in range(40):
        if not daemon_running():
            return
        time.sleep(0.25)


def restart_daemon(refresh: bool) -> None:
    """refresh: forget what is stored on the keyboard, so every card is uploaded again in the
    new look straight away (about one upload per card), instead of within the hour."""
    stop_daemon()
    if refresh:
        deck = sources.STATE_DIR / "deck.json"
        if deck.exists():
            deck.replace(deck.with_suffix(".json.before-refresh"))
    start_daemon()


# --- config ---------------------------------------------------------------

_config_lock = threading.Lock()


def read_config() -> dict:
    return daemon.load_config()


def write_config(update) -> dict:
    with _config_lock:
        cfg = read_config()
        update(cfg)
        tmp = daemon.CONFIG_FILE.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(daemon.CONFIG_FILE)
        themes.set_backgrounds(cfg.get("backgrounds"))
        return cfg


def _theme_key(cfg) -> str:
    t = cfg.get("theme", "A")
    return (t.get("default", "A") if isinstance(t, dict) else str(t)).upper()


def _theme_overrides(cfg) -> dict:
    t = cfg.get("theme", "A")
    return {k: str(v).upper() for k, v in t.items() if k != "default"} if isinstance(t, dict) else {}


def _set_theme(cfg, default: str | None = None, overrides: dict | None = None) -> None:
    default = default or _theme_key(cfg)
    overrides = _theme_overrides(cfg) if overrides is None else overrides
    cfg["theme"] = {"default": default, **overrides} if overrides else default


def _now() -> dict:
    try:
        return json.loads(daemon.NOW_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def send_command(cmd: str, **extra) -> None:
    """Hand a command to the daemon; it is read on its next tick, like a hotkey."""
    daemon.COMMAND_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{time.time_ns()}-{secrets.token_hex(3)}.json"
    tmp = daemon.COMMAND_DIR / (name + ".tmp")
    tmp.write_text(json.dumps({"cmd": cmd, **extra}), encoding="utf-8")
    tmp.replace(daemon.COMMAND_DIR / name)


def _uploads(cfg) -> dict:
    cap = int((cfg.get("push") or {}).get("daily_cap", 200))
    try:
        st = json.loads((sources.STATE_DIR / "state.json").read_text(encoding="utf-8"))
        today = st.get("count", 0) if st.get("day") == time.strftime("%Y-%m-%d") else 0
    except (OSError, ValueError):
        today = 0
    return {"today": today, "cap": cap}


def _deck() -> dict:
    try:
        d = json.loads((sources.STATE_DIR / "deck.json").read_text(encoding="utf-8"))
        slots = [s["name"] for s in d.get("slots", [])]
        cur = d.get("cursor")
        return {"slots": slots, "showing": slots[cur] if isinstance(cur, int) and 0 <= cur < len(slots) else None}
    except (OSError, ValueError, KeyError):
        return {"slots": [], "showing": None}


def _log_tail(n=60) -> list[str]:
    try:
        lines = daemon.LOG_FILE.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    return lines[-n:]


def status() -> dict:
    if DEMO:
        return _demo_status()
    cfg = read_config()
    backgrounds = cfg.get("backgrounds") or {}
    rotation = list(cfg.get("rotation", []))
    return {
        "running": daemon_running(),
        "theme": _theme_key(cfg),
        "themes": [{"key": k, "name": n} for k, n, _ in THEMES],
        "rotation": rotation,
        "rotate_seconds": cfg.get("rotate_seconds", 30),
        "refresh_minutes": cfg.get("refresh_minutes", 60),
        "uploads": _uploads(cfg),
        "wear": wear.summary(),
        "deck": _deck(),
        "whatsapp_sender": providers.plain((cfg.get("whatsapp") or {}).get("sender", "")),
        "cards": [
            {"id": cid, "name": name, "group": group, "in_rotation": cid in rotation,
             "background": backgrounds.get(KIND.get(cid, cid))}
            for cid, (name, group) in CARDS.items()
        ],
        "log": _log_tail(),
        "now": _now() if daemon_running() else {},
        "theme_overrides": {cid: _theme_overrides(cfg)[KIND.get(cid, cid)] for cid in CARDS
                            if KIND.get(cid, cid) in _theme_overrides(cfg)},
        "settings": {
            "location": cfg.get("location") or {},
            "crypto": cfg.get("crypto") or {},
            "football": cfg.get("football") or {},
            "whatsapp": {k: (cfg.get("whatsapp") or {}).get(k) for k in ("sender", "minutes", "show_message")},
            "push": cfg.get("push") or {},
            "refresh_minutes": cfg.get("refresh_minutes", 60),
        },
        "gif": dict(_gif),
    }


# --- previews -------------------------------------------------------------

_spec_cache: dict[str, tuple[float, Spec | None]] = {}
_spec_lock = threading.Lock()


def live_spec(card: str) -> tuple[Spec, bool]:
    """The card's current content, or a sample when it has none. Returns (spec, is_sample)."""
    if DEMO:
        return SAMPLES.get(card, SAMPLES["media"]), True
    fn, ttl = providers.PROVIDERS.get(card, (None, 0))
    spec = None
    if fn:
        with _spec_lock:
            at, cached = _spec_cache.get(card, (0.0, None))
        keep = 600 if card in ("weather", "crypto", "prayer", "football", "match") else 60
        if time.time() - at < max(ttl, keep):
            spec = cached
        else:
            try:
                spec = fn(read_config())
            except Exception:
                spec = None
            with _spec_lock:
                _spec_cache[card] = (time.time(), spec)
    if spec is None:
        return SAMPLES.get(card, SAMPLES["media"]), True
    return spec, False


def preview_png(card: str, theme: str) -> tuple[bytes, bool]:
    spec, sample = live_spec(card)
    img = themes.render(spec, theme)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue(), sample


# --- pictures -------------------------------------------------------------

def save_background(card: str, data: bytes) -> str:
    if card not in CARDS:
        raise ValueError("unknown card")
    if len(data) > MAX_UPLOAD:
        raise ValueError("the file is larger than 15 MB")
    try:
        img = Image.open(io.BytesIO(data))
        img.seek(0)
        img.load()
    except Exception:
        raise ValueError("that file is not a picture Pillow can read") from None
    ext = {"GIF": ".gif", "PNG": ".png", "WEBP": ".webp", "JPEG": ".jpg"}.get(img.format or "", ".png")
    ART.mkdir(exist_ok=True)
    kind = KIND.get(card, card)
    name = f"{kind}-{time.strftime('%Y%m%d-%H%M%S')}{ext}"
    (ART / name).write_bytes(data)
    rel = f"art/{name}"
    write_config(lambda cfg: cfg.setdefault("backgrounds", {}).__setitem__(kind, rel))
    return rel


def clear_background(card: str) -> None:
    kind = KIND.get(card, card)
    write_config(lambda cfg: (cfg.get("backgrounds") or {}).pop(kind, None))


# --- GIF page ---------------------------------------------------------------

GIF_SOURCE = sources.STATE_DIR / "gif-source"
GIF_PREVIEW = sources.STATE_DIR / "gif-preview.gif"
_gif = {"state": "idle", "done": 0, "total": 0, "message": ""}
_gif_lock = threading.Lock()


def _gif_estimate(frames: int) -> dict:
    # About 2.6 s a frame (570 reports plus 30 ms after each 1 KB bank), and a 3 s pause
    # every 16 frames for the display module to catch up.
    return {"seconds": round(frames * 2.6 + 3 * (-(-frames // 16)) + 2), "flash_kb": frames * 30}


def gif_inspect(data: bytes, max_frames: int) -> dict:
    if len(data) > MAX_UPLOAD:
        raise ValueError("the file is larger than 15 MB")
    max_frames = max(1, min(GIF_MAX_FRAMES, int(max_frames)))
    try:
        frames, fps, total = cards.gif_frames(io.BytesIO(data), max_frames)
    except Exception:
        raise ValueError("that file is not an animation or picture Pillow can read") from None
    sources.STATE_DIR.mkdir(exist_ok=True)
    GIF_SOURCE.write_bytes(data)
    frames[0].save(GIF_PREVIEW, save_all=True, append_images=frames[1:], duration=round(1000 / fps), loop=0)
    return {"frames": len(frames), "source_frames": total, "fps": fps, **_gif_estimate(len(frames))}


def gif_reinspect(max_frames: int) -> dict:
    if not GIF_SOURCE.exists():
        raise ValueError("choose an animation first")
    return gif_inspect(GIF_SOURCE.read_bytes(), max_frames)


def _gif_job(max_frames: int, fps: int | None) -> None:
    was_running = daemon_running()
    try:
        frames, auto_fps, _ = cards.gif_frames(GIF_SOURCE, max_frames)
        steps = tx_gif([cards.to_rgb565(f) for f in frames], fps or auto_fps)
        with _gif_lock:
            _gif.update(state="running", done=0, total=len(steps), message="Pausing the daemon")
        if was_running:
            stop_daemon()
        _device_busy.set()
        if daemon_running():
            raise RuntimeError("the daemon is still running; not sending")
        with _gif_lock:
            _gif["message"] = f"Sending {len(frames)} frames"
        with Device(armed=True) as dev:
            for i in range(0, len(steps), 120):
                dev.run(steps[i : i + 120])
                with _gif_lock:
                    _gif["done"] = min(len(steps), i + 120)
        with _gif_lock:
            _gif.update(state="done", message=f"Sent {len(frames)} frames to the GIF page")
        daemon.log(f"panel: uploaded a {len(frames)}-frame GIF to the GIF page")
        send_command("page", page="gif")  # show it; the daemon pauses card uploads on that page
    except Exception as e:
        with _gif_lock:
            _gif.update(state="error", message=f"{type(e).__name__}: {e}")
        daemon.log(f"panel: GIF upload failed: {e}")
    finally:
        _device_busy.clear()
        if was_running:
            start_daemon()


def gif_send(max_frames: int, fps: int | None) -> None:
    if not GIF_SOURCE.exists():
        raise ValueError("choose an animation first")
    with _gif_lock:
        if _gif["state"] == "running":
            raise ValueError("an upload is already running")
        _gif.update(state="running", done=0, total=0, message="Preparing the frames")
    max_frames = max(1, min(GIF_MAX_FRAMES, int(max_frames)))
    fps = max(1, min(60, int(fps))) if fps else None
    threading.Thread(target=_gif_job, args=(max_frames, fps), daemon=True).start()


# --- advanced settings ------------------------------------------------------

def _num(v, lo, hi, kind=float):
    try:
        n = kind(v)
    except (TypeError, ValueError):
        raise ValueError(f"{v!r} is not a number") from None
    if not lo <= n <= hi:
        raise ValueError(f"{n} is outside {lo} to {hi}")
    return n


def _text(v, limit, pattern=None):
    import re

    t = str(v or "").strip()[:limit]
    if pattern and t and not re.fullmatch(pattern, t):
        raise ValueError(f"{t!r} is not valid here")
    return t


def apply_settings(cfg: dict, data: dict) -> None:
    if "location" in data:
        loc = data["location"] or {}
        cfg["location"] = {"name": _text(loc.get("name"), 40), "lat": _num(loc.get("lat"), -90, 90),
                           "lon": _num(loc.get("lon"), -180, 180)}
    if "crypto" in data:
        c = data["crypto"] or {}
        cfg["crypto"] = {"coin": _text(c.get("coin"), 60, r"[a-z0-9-]+") or "bitcoin",
                         "symbol": _text(c.get("symbol"), 10) or "BTC",
                         "currency": _text(c.get("currency"), 6, r"[a-z]{3,6}") or "usd"}
    if "football" in data:
        f = data["football"] or {}
        cfg["football"] = {"league": _text(f.get("league"), 20, r"[a-z0-9.]+") or "eng.1",
                           "team_id": int(_num(f.get("team_id"), 1, 10_000_000, int)),
                           "name": _text(f.get("name"), 40)}
    if "whatsapp" in data:
        w = data["whatsapp"] or {}
        cur = cfg.setdefault("whatsapp", {})
        if "sender" in w:
            cur["sender"] = _text(w.get("sender"), 80)
        if "minutes" in w:
            cur["minutes"] = int(_num(w.get("minutes"), 1, 60, int))
        if "show_message" in w:
            cur["show_message"] = bool(w.get("show_message"))
    if "push" in data:
        p = data["push"] or {}
        cur = cfg.setdefault("push", {})
        if "daily_cap" in p:
            cur["daily_cap"] = int(_num(p.get("daily_cap"), 10, 1000, int))
        if "reserve_for_alerts" in p:
            cur["reserve_for_alerts"] = int(_num(p.get("reserve_for_alerts"), 0, 100, int))
        if "min_gap_seconds" in p:
            cur["min_gap_seconds"] = _num(p.get("min_gap_seconds"), 2, 600)
    if "refresh_minutes" in data:
        cfg["refresh_minutes"] = int(_num(data["refresh_minutes"], 5, 1440, int))
    if "theme_overrides" in data:
        keys = {k for k, _, _ in THEMES}
        over = {}
        for card, theme in (data["theme_overrides"] or {}).items():
            if card not in CARDS:
                raise ValueError(f"unknown card {card}")
            if theme:
                if str(theme).upper() not in keys:
                    raise ValueError(f"unknown theme {theme}")
                over[KIND.get(card, card)] = str(theme).upper()
        _set_theme(cfg, overrides=over)


# --- HTTP -----------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = "b75lcd-panel"

    def log_message(self, fmt, *args):  # keep the console quiet
        pass

    # Requests from other sites, or to another host name, never reach the API.
    def _allowed(self) -> bool:
        host = self.headers.get("Host", "")
        if host not in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"):
            return False
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://127.0.0.1:{self.server.server_port}",
                                     f"http://localhost:{self.server.server_port}"):
            return False
        return True

    def _send(self, code: int, body: bytes, ctype: str, extra: dict | None = None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, data, code=200):
        self._send(code, json.dumps(data, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _error(self, code: int, message: str):
        self._json({"error": message}, code)

    def _body(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_UPLOAD:
            raise ValueError("request too large")
        return self.rfile.read(n) if n else b""

    def _api_ok(self) -> bool:
        if not self._allowed():
            self._error(403, "not allowed")
            return False
        given = self.headers.get("X-Panel-Token", "")
        if not given and self.command == "GET" and urlparse(self.path).path in ("/api/preview", "/api/gif/preview"):
            given = (parse_qs(urlparse(self.path).query).get("t") or [""])[0]  # <img> cannot send headers
        if not secrets.compare_digest(given, TOKEN):
            self._error(401, "missing or wrong token: reload the page")
            return False
        return True

    def do_GET(self):
        try:
            self._get()
        except Exception as e:
            daemon.log(f"panel: GET {self.path.split('?')[0]} failed: {type(e).__name__}: {e}")
            self._error(500, f"{type(e).__name__}: {e}")

    def _get(self):
        url = urlparse(self.path)
        if url.path.startswith("/api/"):
            if not self._api_ok():
                return
            q = parse_qs(url.query)
            if url.path == "/api/status":
                return self._json(status())
            if url.path == "/api/gif/preview":
                if not GIF_PREVIEW.exists():
                    return self._error(404, "no animation yet")
                return self._send(200, GIF_PREVIEW.read_bytes(), "image/gif")
            if url.path == "/api/preview":
                card = (q.get("card") or ["media"])[0]
                cfg = {"theme": "A"} if DEMO else read_config()
                default = _theme_overrides(cfg).get(KIND.get(card, card), _theme_key(cfg))
                theme = (q.get("theme") or [default])[0].upper()
                if card not in CARDS or theme not in {k for k, _, _ in THEMES}:
                    return self._error(400, "unknown card or theme")
                png, sample = preview_png(card, theme)
                return self._send(200, png, "image/png", {"X-Sample": "1" if sample else "0"})
            return self._error(404, "no such endpoint")
        if not self._allowed():
            return self._error(403, "not allowed")
        self._static(url.path)

    do_HEAD = do_GET

    def do_POST(self):
        url = urlparse(self.path)
        if not self._api_ok():
            return
        if DEMO:
            return self._error(403, "this is the demo panel: nothing can be changed")
        try:
            self._post(url)
        except Exception as e:  # a bug must not drop the connection without an answer
            daemon.log(f"panel: {url.path} failed: {type(e).__name__}: {e}")
            self._error(500, f"{type(e).__name__}: {e}")

    def _post(self, url):
        q = parse_qs(url.query)
        try:
            if url.path == "/api/background":
                card = (q.get("card") or [""])[0]
                rel = save_background(card, self._body())
                return self._json({"ok": True, "background": rel})
            if url.path == "/api/gif/inspect":
                frames = int((q.get("frames") or ["40"])[0])
                return self._json(gif_inspect(self._body(), frames))
            data = json.loads(self._body() or b"{}")
            if url.path == "/api/daemon":
                action = data.get("action")
                if action == "start":
                    start_daemon()
                elif action == "stop":
                    stop_daemon()
                elif action == "restart":
                    restart_daemon(bool(data.get("refresh")))
                else:
                    raise ValueError("action must be start, stop or restart")
                return self._json(status())
            if url.path == "/api/config":
                def update(cfg):
                    if "theme" in data:
                        key = str(data["theme"]).upper()
                        if key not in {k for k, _, _ in THEMES}:
                            raise ValueError("unknown theme")
                        _set_theme(cfg, default=key)
                    if "rotation" in data:
                        rot = [c for c in data["rotation"] if CARDS.get(c, ("", ""))[1] == "rotation"]
                        if not rot:
                            raise ValueError("keep at least one card in the rotation")
                        cfg["rotation"] = rot
                    if "rotate_seconds" in data:
                        cfg["rotate_seconds"] = max(10, min(600, int(data["rotate_seconds"])))
                    if "whatsapp_sender" in data:
                        cfg.setdefault("whatsapp", {})["sender"] = str(data["whatsapp_sender"])[:80]
                    apply_settings(cfg, data)
                write_config(update)
                return self._json(status())
            if url.path == "/api/alert":
                text = str(data.get("text", "")).strip()[:120]
                if not text:
                    raise ValueError("type a message first")
                minutes = max(1, min(120, int(data.get("minutes", 5))))
                sources.add_alert(text, minutes * 60)
                return self._json({"ok": True})
            if url.path == "/api/command":
                _not_busy()
                if not daemon_running():
                    raise ValueError("start the daemon first")
                cmd = data.get("cmd")
                if cmd == "show":
                    card = data.get("card")
                    if card not in CARDS:
                        raise ValueError("unknown card")
                    if _now().get("page", "picture") != "picture":
                        send_command("page", page="picture")
                    send_command("show", card=card)
                elif cmd in ("next", "prev", "pin", "unpin"):
                    send_command(cmd)
                elif cmd == "page" and data.get("page") in daemon.PAGES:
                    send_command("page", page=data["page"])
                else:
                    raise ValueError("unknown command")
                return self._json({"ok": True})
            if url.path == "/api/gif/frames":
                return self._json(gif_reinspect(int(data.get("frames", 40))))
            if url.path == "/api/gif/send":
                gif_send(int(data.get("frames", 40)), data.get("fps"))
                return self._json({"ok": True})
            if url.path == "/api/alert/clear":
                sources.clear_alerts()
                return self._json({"ok": True})
            return self._error(404, "no such endpoint")
        except ValueError as e:
            return self._error(400, str(e))

    def do_DELETE(self):
        url = urlparse(self.path)
        if not self._api_ok():
            return
        if DEMO:
            return self._error(403, "this is the demo panel: nothing can be changed")
        if url.path == "/api/background":
            card = (parse_qs(url.query).get("card") or [""])[0]
            if card not in CARDS:
                return self._error(400, "unknown card")
            clear_background(card)
            return self._json(status())
        self._error(404, "no such endpoint")

    def _static(self, path: str):
        if not WEB.exists():
            return self._send(503, b"The panel is not built. Run: npm --prefix panel run build", "text/plain")
        rel = path.lstrip("/") or "index.html"
        target = (WEB / rel).resolve()
        if WEB.resolve() not in target.parents and target != WEB.resolve() or not target.is_file():
            target = WEB / "index.html"  # single-page app
        body = target.read_bytes()
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if target.name == "index.html":
            body = body.replace(b"%PANEL_TOKEN%", TOKEN.encode())
            ctype = "text/html; charset=utf-8"
        csp = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
               "script-src 'self'; connect-src 'self'; frame-ancestors 'none'")
        self._send(200, body, ctype, {"Content-Security-Policy": csp, "X-Frame-Options": "DENY"})


def serve(port: int = PORT, open_browser: bool = False, with_daemon: bool = True, demo: bool = False) -> None:
    if demo:
        _demo_setup()
        with_daemon = False
    try:
        server = ThreadingHTTPServer((HOST, port), Handler)
    except OSError:
        # Already running (the login shortcut started it): just open it.
        if open_browser:
            webbrowser.open(f"http://{HOST}:{port}/")
        raise SystemExit(f"the panel is already running on http://{HOST}:{port}/")
    server.daemon_threads = True
    daemon._log_to_file = not demo
    if with_daemon:
        start_daemon()
    url = f"http://{HOST}:{port}/"
    print(f"panel on {url}", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
