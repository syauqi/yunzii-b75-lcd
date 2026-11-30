"""Live data for the cards. Each provider returns a themes.Spec, or None when it has nothing to show.

Providers run on a background thread (see Refresher) so a slow website never
stalls the daemon. Nothing here talks to the keyboard.
"""

from __future__ import annotations

import datetime as _dt
import glob
import io
import json
import os
import re
import sqlite3
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET

from PIL import Image

from . import sources
from .themes import ROOT, Spec

ART = ROOT / "art"  # optional: your own pictures for the daily card

CLAUDE_STATE = sources.STATE_DIR / "claude.json"
UA = {"User-Agent": "b75lcd/1.0"}


def _get_json(url: str, timeout: float = 10):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def plain(text: str) -> str:
    """Drop emoji and other symbols the card fonts cannot draw, and fold line breaks and runs of
    spaces into one space: a card line is one line (a multi-line message broke the renderer)."""
    return re.sub(r"\s+", " ", re.sub(r"[\U00010000-\U0010FFFF☀-➿︀-️‍]", "", text or "")).strip()


# --- media: Spotify, Chrome/YouTube, anything using Windows media controls ----

_media_art: dict = {"key": None, "image": None}


async def _media_async():
    from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as Manager
    from winrt.windows.storage.streams import Buffer, InputStreamOptions

    mgr = await Manager.request_async()
    sessions = list(mgr.get_sessions())
    current = mgr.get_current_session()
    if current:
        sessions.sort(key=lambda s: s.source_app_user_model_id != current.source_app_user_model_id)
    for s in sessions:
        if int(s.get_playback_info().playback_status) != 4:  # 4 = playing
            continue
        p = await s.try_get_media_properties_async()
        if not p.title:
            continue
        key = (p.title, p.artist)
        if _media_art["key"] != key:
            image = None
            if p.thumbnail:
                try:
                    stream = await p.thumbnail.open_read_async()
                    buf = Buffer(stream.size)
                    await stream.read_async(buf, stream.size, InputStreamOptions.READ_AHEAD)
                    image = Image.open(io.BytesIO(bytes(memoryview(buf)[: buf.length]))).convert("RGB")
                except Exception:
                    image = None
            _media_art.update(key=key, image=image)
        app = (s.source_app_user_model_id or "").lower()
        spotify = "spotify" in app
        return Spec(
            "music", "NOW PLAYING", plain(p.title), plain(p.artist) or ("Spotify" if spotify else "Browser"),
            "spotify" if spotify else "circle-play", (30, 215, 96) if spotify else (255, 84, 84),
            image=_media_art["image"],
        )
    return None


def media(cfg) -> Spec | None:
    import asyncio

    return asyncio.run(_media_async())


# --- weather (Open-Meteo, no key) ---------------------------------------------

# WMO code -> (text, day icon, night icon, backdrop scene)
_WMO = [
    ((0,), "Clear", "sun", "moon", "clear"),
    ((1, 2), "Partly cloudy", "cloud-sun", "cloud-moon", "cloudy"),
    ((3,), "Cloudy", "cloud", "cloud", "cloudy"),
    ((45, 48), "Fog", "smog", "smog", "fog"),
    ((51, 53, 55, 56, 57), "Drizzle", "cloud-rain", "cloud-rain", "rain"),
    ((61, 63, 66), "Rain", "cloud-rain", "cloud-rain", "rain"),
    ((65, 67, 80, 81, 82), "Heavy rain", "cloud-showers-heavy", "cloud-showers-heavy", "rain"),
    ((95, 96, 99), "Thunderstorm", "cloud-bolt", "cloud-bolt", "storm"),
]


def weather(cfg) -> Spec | None:
    loc = cfg["location"]
    d = _get_json(
        "https://api.open-meteo.com/v1/forecast?"
        f"latitude={loc['lat']}&longitude={loc['lon']}&current=temperature_2m,weather_code,is_day"
        "&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1"
    )
    cur, day = d["current"], d["daily"]
    text, icon_day, icon_night, look = next((r[1:] for r in _WMO if cur["weather_code"] in r[0]), ("Weather", "cloud", "cloud", "cloudy"))
    night = not cur["is_day"]
    if look == "clear":
        look = "clear-night" if night else "clear-day"
    elif look == "cloudy" and night:
        look = "cloudy-night"
    return Spec(
        "weather", loc.get("name", "WEATHER").upper(), f"{round(cur['temperature_2m'])}°", text,
        icon_night if night else icon_day, (86, 168, 255),
        scene=look,
        tertiary=f"H {round(day['temperature_2m_max'][0])}°  L {round(day['temperature_2m_min'][0])}°", numeric=True,
    )


# --- crypto (CoinGecko, no key) -----------------------------------------------

def _money(v: float, currency: str) -> str:
    if currency == "idr":  # Indonesian style: M = miliar, jt = juta
        if v >= 1e9:
            return f"{v / 1e9:.2f}".replace(".", ",") + " M"
        return f"{v / 1e6:.0f} jt"
    return f"{v:,.0f}" if v >= 1000 else f"{v:,.2f}"


def crypto(cfg) -> Spec | None:
    c = cfg["crypto"]
    coin, cur = c["coin"], c["currency"].lower()
    price = _get_json(f"https://api.coingecko.com/api/v3/simple/price?ids={coin}&vs_currencies={cur}&include_24hr_change=true")[coin]
    try:
        chart = _get_json(f"https://api.coingecko.com/api/v3/coins/{coin}/market_chart?vs_currency={cur}&days=1")["prices"]
        data = [p[1] for p in chart[:: max(1, len(chart) // 24)]]
    except Exception:
        data = []
    change = price.get(f"{cur}_24h_change") or 0.0
    return Spec(
        "crypto", f"{c.get('symbol', coin.upper())} · {cur.upper()}", _money(price[cur], cur), f"{change:+.1f}% 24h",
        "bitcoin" if coin == "bitcoin" else "coins", (247, 147, 26) if change >= 0 else (255, 92, 92),
        data=data if len(data) > 2 else [], numeric=True,
    )


# --- prayer times (Aladhan, Kemenag method) -------------------------------------

_PRAYERS = [("Fajr", "Subuh"), ("Dhuhr", "Dzuhur"), ("Asr", "Ashar"), ("Maghrib", "Maghrib"), ("Isha", "Isya")]
_prayer_cache: dict = {"day": None, "timings": None}


def prayer(cfg) -> Spec | None:
    loc, now = cfg["location"], _dt.datetime.now()
    if _prayer_cache["day"] != now.date():
        try:
            d = _get_json(f"https://api.aladhan.com/v1/timings/{now:%d-%m-%Y}?latitude={loc['lat']}&longitude={loc['lon']}&method=20")
            _prayer_cache.update(day=now.date(), timings=d["data"]["timings"])
        except Exception:
            if not _prayer_cache["timings"]:
                raise  # nothing cached yet; otherwise yesterday's times are within a minute or two
    t = _prayer_cache["timings"]
    hhmm = now.strftime("%H:%M")
    key, name = next(((k, n) for k, n in _PRAYERS if t[k][:5] > hhmm), _PRAYERS[0])
    return Spec("prayer", "NEXT PRAYER", t[key][:5], name, "mosque", (120, 220, 170),
                tertiary="tomorrow" if t[key][:5] <= hhmm else "", numeric=True)


# --- WhatsApp: read Windows' own notification store (stays on this PC) ----------
# Only notifications from WhatsApp Desktop are read, and only those whose sender
# matches the configured name. Needs WhatsApp Desktop with notifications on.

_WPN = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db")


def _filetime(v: int) -> float:
    return v / 1e7 - 11644473600


def whatsapp(cfg) -> Spec | None:
    w = cfg.get("whatsapp") or {}
    want = plain(w.get("sender", "")).casefold()
    if not want:
        return None
    # The WhatsApp desktop app posts toasts under its own name. WhatsApp Web posts them through
    # the browser (Chrome, Edge...), with web.whatsapp.com in the launch link and attribution line.
    con = sqlite3.connect(f"file:{_WPN}?mode=ro", uri=True, timeout=2)
    try:
        rows = con.execute(
            "select n.Payload, n.ArrivalTime from Notification n join NotificationHandler h on h.RecordId = n.HandlerId "
            "where n.Type = 'toast' and (h.PrimaryId like '%WhatsApp%' or cast(n.Payload as text) like '%web.whatsapp.com%') "
            "order by n.ArrivalTime desc limit 30"
        ).fetchall()
    finally:
        con.close()
    fresh = time.time() - 60 * w.get("minutes", 5)
    hits = []
    for payload, arrived in rows:
        if _filetime(arrived) < fresh:
            continue
        try:
            root = ET.fromstring(payload if isinstance(payload, str) else bytes(payload).decode("utf-8", "replace"))
        except ET.ParseError:
            continue
        # Title first, then the message. Skip the attribution line ("web.whatsapp.com").
        texts = [e.text or "" for e in root.iter("text") if e.get("placement") != "attribution"]
        if texts and want in plain(texts[0]).casefold():
            hits.append(texts)
    if not hits:
        return None
    sender, message = plain(hits[0][0]), plain(" ".join(hits[0][1:])) or "New message"
    count = f"{len(hits)} new messages" if len(hits) > 1 else "new message"
    return Spec("whatsapp", "WHATSAPP", sender, message if w.get("show_message", True) else count,
                "whatsapp", (37, 211, 102), tertiary=count)


# --- Claude Code status (written by hooks/claude_status.py) --------------------

def claude(cfg) -> Spec | None:
    try:
        st = json.loads(CLAUDE_STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    age = time.time() - st.get("at", 0)
    if st.get("state") == "input" and age < 15 * 60:
        primary = "Needs input"
    elif st.get("state") == "done" and age < 3 * 60:
        primary = "Done"
    else:
        return None
    return Spec("claude", "CLAUDE CODE", primary, plain(st.get("project", "")), "robot", (217, 119, 87))


# --- Steam: game running right now ----------------------------------------------

def steam(cfg) -> Spec | None:
    import winreg

    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
        appid = winreg.QueryValueEx(k, "RunningAppID")[0]
        root = winreg.QueryValueEx(k, "SteamPath")[0]
    if not appid:
        return None
    name = f"App {appid}"
    libs = [root]
    try:
        vdf = open(os.path.join(root, "steamapps", "libraryfolders.vdf"), encoding="utf-8", errors="replace").read()
        libs += [p.replace("\\\\", "\\") for p in re.findall(r'"path"\s+"([^"]+)"', vdf)]
    except OSError:
        pass
    for lib in libs:
        try:
            acf = open(os.path.join(lib, "steamapps", f"appmanifest_{appid}.acf"), encoding="utf-8", errors="replace").read()
            name = re.search(r'"name"\s+"([^"]+)"', acf).group(1)
            break
        except (OSError, AttributeError):
            continue
    image = None
    cache = os.path.join(root, "appcache", "librarycache")
    for pattern in (f"{appid}/library_hero.jpg", f"{appid}/header.jpg", f"{appid}/**/*.jpg", f"{appid}_library_hero.jpg", f"{appid}_header.jpg"):
        found = glob.glob(os.path.join(cache, pattern), recursive=True)
        if found:
            try:
                image = Image.open(max(found, key=os.path.getsize)).convert("RGB")
                break
            except OSError:
                continue
    return Spec("game", "PLAYING", plain(name), "Steam", "steam", (102, 192, 244), image=image)


# --- football (ESPN public scoreboard, no key) ------------------------------------

_fb: dict = {"at": 0.0, "event": None, "image": None}
_FB_RED = (218, 41, 28)


def _fb_event(cfg):
    f = cfg.get("football") or {}
    if not f.get("team_id"):
        return None
    if time.time() - _fb["at"] > 55:
        team = _get_json(f"https://site.api.espn.com/apis/site/v2/sports/soccer/{f.get('league', 'eng.1')}/teams/{f['team_id']}")["team"]
        events = team.get("nextEvent") or []
        _fb.update(at=time.time(), event=events[0] if events else None)
        if _fb["image"] is None:
            try:
                req = urllib.request.Request(team["logos"][0]["href"], headers=UA)
                with urllib.request.urlopen(req, timeout=10) as r:
                    logo = Image.open(io.BytesIO(r.read())).convert("RGBA")
                logo.thumbnail((84, 84), Image.Resampling.LANCZOS)
                bg = Image.new("RGB", (160, 96), (58, 8, 6))
                bg.paste(Image.new("RGB", (160, 40), (96, 14, 10)), (0, 0))
                bg.paste(logo, (160 - logo.width - 6, 4), logo)
                _fb["image"] = bg
            except Exception:
                _fb["image"] = False  # no crest: the card falls back to a picture from art/
    return _fb["event"]


def _fb_score(c) -> str:
    s = c.get("score")
    return str(s.get("displayValue", "0")) if isinstance(s, dict) else str(s or "0")


def _fb_spec(cfg, live: bool) -> Spec | None:
    ev = _fb_event(cfg)
    if not ev:
        return None
    comp = ev["competitions"][0]
    status = comp["status"]["type"]
    home = next(c for c in comp["competitors"] if c["homeAway"] == "home")
    away = next(c for c in comp["competitors"] if c["homeAway"] != "home")
    h, a = home["team"]["abbreviation"], away["team"]["abbreviation"]
    when = _dt.datetime.fromisoformat(ev["date"].replace("Z", "+00:00")).astimezone().replace(tzinfo=None)
    image = _fb["image"] or None
    if status["state"] == "in":  # no minute counter on purpose: it would cost a push every minute
        if not live:
            return None
        return Spec("football", "LIVE", f"{h} {_fb_score(home)}-{_fb_score(away)} {a}", status.get("description", "In play"),
                    "futbol", _FB_RED, image=image)
    if live:
        return None
    if status["state"] == "post":
        return Spec("football", "FULL TIME", f"{h} {_fb_score(home)}-{_fb_score(away)} {a}", when.strftime("%a %d %b"),
                    "futbol", _FB_RED, image=image)
    days = (when.date() - _dt.date.today()).days
    day = "Today" if days == 0 else "Tomorrow" if days == 1 else when.strftime("%a %d %b")
    return Spec("football", "NEXT MATCH", f"{h} v {a}", f"{day} {when:%H:%M}", "futbol", _FB_RED, image=image)


def football(cfg) -> Spec | None:
    return _fb_spec(cfg, live=False)


def match(cfg) -> Spec | None:
    return _fb_spec(cfg, live=True)


# --- daily art, alerts, calendar ---------------------------------------------------

def daily(cfg) -> Spec | None:
    """One picture a day from the art/ folder (put your own images there); a generated backdrop if it is empty."""
    today = _dt.date.today()
    image = None
    pics = sorted(p for p in ART.glob("*") if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".gif") and p.stat().st_size > 5000) if ART.is_dir() else []
    if pics:
        try:
            im = Image.open(pics[today.toordinal() % len(pics)])
            im.seek(0)
            image = im.convert("RGB")
        except OSError:
            image = None
    return Spec("daily", today.strftime("%a %d %b").upper(), today.strftime("%A"), "", "image", (255, 200, 87), image=image)


def alert(cfg) -> Spec | None:
    a = sources.active_alert()
    if not a:
        return None
    return Spec("alert", "ALERT", plain(a["text"]), "", "triangle-exclamation",
                (255, 72, 72) if a.get("level") == "error" else (255, 176, 32))


def calendar(cfg) -> Spec | None:
    ev = sources.next_event(cfg.get("ics"), _dt.datetime.now())
    if not ev:
        return None
    return Spec("calendar", "NEXT UP", plain(ev[1]), ev[0], "calendar", (86, 168, 255))


# name -> (function, seconds between refreshes)
PROVIDERS = {
    "alert": (alert, 2), "whatsapp": (whatsapp, 5), "claude": (claude, 2),
    "match": (match, 60), "media": (media, 2), "game": (steam, 10), "football": (football, 60),
    "weather": (weather, 900), "crypto": (crypto, 600), "prayer": (prayer, 60), "daily": (daily, 300), "calendar": (calendar, 300),
}


class Refresher(threading.Thread):
    """Keeps the latest Spec from every provider, refreshed off the main thread."""

    def __init__(self, cfg, log=print):
        super().__init__(daemon=True)
        self.cfg, self.log = cfg, log
        self.cards: dict[str, Spec] = {}
        self._due = {name: 0.0 for name in PROVIDERS}
        self._failed: set[str] = set()
        self.ready = threading.Event()

    def refresh_once(self) -> None:
        for name, (fn, ttl) in PROVIDERS.items():
            if time.monotonic() < self._due[name]:
                continue
            try:
                spec = fn(self.cfg)
                self._failed.discard(name)
            except Exception as e:
                spec = self.cards.get(name) if ttl >= 30 else None  # web sources: keep the last value through a hiccup
                if name not in self._failed:
                    self.log(f"{name}: {type(e).__name__}: {e}")
                    self._failed.add(name)
                ttl = min(ttl, 120)
            if spec is None:
                self.cards.pop(name, None)
            else:
                self.cards[name] = spec
            self._due[name] = time.monotonic() + ttl
        self.ready.set()

    def run(self) -> None:
        while True:
            self.refresh_once()
            time.sleep(1)
