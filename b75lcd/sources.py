"""Local card content: a calendar feed and queued alerts. Live sources are in providers.py."""

from __future__ import annotations

import datetime as _dt
import json
import time
import urllib.request
from pathlib import Path

STATE_DIR = Path(__file__).resolve().parent.parent / "state"
ALERTS_FILE = STATE_DIR / "alerts.json"


# --- Calendar (iCalendar feed) ---------------------------------------------
# Reads a .ics file or URL (for Google Calendar: the "secret address in iCal
# format"). Limitation: recurring events (RRULE) are skipped, only one-off
# events are shown.

_ics_cache: dict = {"at": 0.0, "src": None, "events": []}


def _parse_dt(value: str, params: str):
    if len(value) == 8:
        return _dt.datetime.strptime(value, "%Y%m%d"), True
    utc = value.endswith("Z")
    when = _dt.datetime.strptime(value.rstrip("Z"), "%Y%m%dT%H%M%S")
    if utc:
        return when.replace(tzinfo=_dt.timezone.utc).astimezone().replace(tzinfo=None), False
    if "TZID=" in params:
        try:
            from zoneinfo import ZoneInfo

            zone = ZoneInfo(params.split("TZID=")[1].split(";")[0])
            return when.replace(tzinfo=zone).astimezone().replace(tzinfo=None), False
        except Exception:
            pass  # unknown zone: treat as local time
    return when, False


def _parse_ics(text: str) -> list[tuple[_dt.datetime, bool, str]]:
    lines: list[str] = []
    for raw in text.splitlines():
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    events, cur = [], None
    for line in lines:
        if line == "BEGIN:VEVENT":
            cur = {}
        elif line == "END:VEVENT":
            if cur and "start" in cur and not cur.get("rrule"):
                events.append((*cur["start"], cur.get("summary", "(no title)")))
            cur = None
        elif cur is not None and ":" in line:
            key, _, value = line.partition(":")
            name, _, params = key.partition(";")
            if name == "DTSTART":
                try:
                    cur["start"] = _parse_dt(value.strip(), params)
                except ValueError:
                    pass
            elif name == "SUMMARY":
                cur["summary"] = value.replace("\\,", ",").replace("\\;", ";").replace("\\n", " ").strip()
            elif name == "RRULE":
                cur["rrule"] = True
    return events


def next_event(source: str | None, now: _dt.datetime, max_age: float = 600) -> tuple[str, str] | None:
    """(when, summary) for the next one-off event, formatted for the calendar card."""
    if not source:
        return None
    if _ics_cache["src"] != source or time.time() - _ics_cache["at"] > max_age:
        try:
            if source.lower().startswith(("http://", "https://")):
                with urllib.request.urlopen(source, timeout=10) as r:
                    text = r.read().decode("utf-8", "replace")
            else:
                text = Path(source).read_text(encoding="utf-8", errors="replace")
            _ics_cache.update(at=time.time(), src=source, events=_parse_ics(text))
        except Exception as e:
            print(f"calendar: could not load feed ({e}); keeping last copy")
            _ics_cache.update(at=time.time(), src=source)
    upcoming = [
        (start, all_day, summary)
        for start, all_day, summary in _ics_cache["events"]
        if (start.date() >= now.date() if all_day else start >= now)
    ]
    if not upcoming:
        return None
    start, all_day, summary = min(upcoming, key=lambda e: e[0])
    days = (start.date() - now.date()).days
    day = "Today" if days == 0 else "Tomorrow" if days == 1 else start.strftime("%a %d %b")
    return (day if all_day else f"{day} {start:%H:%M}"), summary


# --- Alerts ----------------------------------------------------------------

def add_alert(text: str, ttl: float, level: str = "warn") -> None:
    alerts = [a for a in _load_alerts() if a["expires"] > time.time()]
    alerts.append({"text": text, "level": level, "expires": time.time() + ttl})
    STATE_DIR.mkdir(exist_ok=True)
    ALERTS_FILE.write_text(json.dumps(alerts, indent=1), encoding="utf-8")


def clear_alerts() -> None:
    ALERTS_FILE.unlink(missing_ok=True)


def _load_alerts() -> list[dict]:
    try:
        return json.loads(ALERTS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def active_alert() -> dict | None:
    live = [a for a in _load_alerts() if a.get("expires", 0) > time.time()]
    return live[-1] if live else None
