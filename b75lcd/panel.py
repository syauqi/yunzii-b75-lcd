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

from . import daemon, providers, sources, themes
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


def start_daemon() -> None:
    if daemon_running():
        return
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
        "deck": _deck(),
        "whatsapp_sender": providers.plain((cfg.get("whatsapp") or {}).get("sender", "")),
        "cards": [
            {"id": cid, "name": name, "group": group, "in_rotation": cid in rotation,
             "background": backgrounds.get(KIND.get(cid, cid))}
            for cid, (name, group) in CARDS.items()
        ],
        "log": _log_tail(),
    }


# --- previews -------------------------------------------------------------

_spec_cache: dict[str, tuple[float, Spec | None]] = {}
_spec_lock = threading.Lock()


def live_spec(card: str) -> tuple[Spec, bool]:
    """The card's current content, or a sample when it has none. Returns (spec, is_sample)."""
    fn, ttl = providers.PROVIDERS.get(card, (None, 0))
    spec = None
    if fn:
        with _spec_lock:
            at, cached = _spec_cache.get(card, (0.0, None))
        if time.time() - at < max(ttl, 60):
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
        if not given and self.command == "GET" and urlparse(self.path).path == "/api/preview":
            given = (parse_qs(urlparse(self.path).query).get("t") or [""])[0]  # <img> cannot send headers
        if not secrets.compare_digest(given, TOKEN):
            self._error(401, "missing or wrong token: reload the page")
            return False
        return True

    def do_GET(self):
        url = urlparse(self.path)
        if url.path.startswith("/api/"):
            if not self._api_ok():
                return
            q = parse_qs(url.query)
            if url.path == "/api/status":
                return self._json(status())
            if url.path == "/api/preview":
                card = (q.get("card") or ["media"])[0]
                theme = (q.get("theme") or [_theme_key(read_config())])[0].upper()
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
        q = parse_qs(url.query)
        try:
            if url.path == "/api/background":
                card = (q.get("card") or [""])[0]
                rel = save_background(card, self._body())
                return self._json({"ok": True, "background": rel})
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
                        cfg["theme"] = key
                    if "rotation" in data:
                        rot = [c for c in data["rotation"] if CARDS.get(c, ("", ""))[1] == "rotation"]
                        if not rot:
                            raise ValueError("keep at least one card in the rotation")
                        cfg["rotation"] = rot
                    if "rotate_seconds" in data:
                        cfg["rotate_seconds"] = max(10, min(600, int(data["rotate_seconds"])))
                    if "whatsapp_sender" in data:
                        cfg.setdefault("whatsapp", {})["sender"] = str(data["whatsapp_sender"])[:80]
                write_config(update)
                return self._json(status())
            if url.path == "/api/alert":
                text = str(data.get("text", "")).strip()[:120]
                if not text:
                    raise ValueError("type a message first")
                minutes = max(1, min(120, int(data.get("minutes", 5))))
                sources.add_alert(text, minutes * 60)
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


def serve(port: int = PORT, open_browser: bool = False, with_daemon: bool = True) -> None:
    try:
        server = ThreadingHTTPServer((HOST, port), Handler)
    except OSError:
        # Already running (the login shortcut started it): just open it.
        if open_browser:
            webbrowser.open(f"http://{HOST}:{port}/")
        raise SystemExit(f"the panel is already running on http://{HOST}:{port}/")
    server.daemon_threads = True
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
