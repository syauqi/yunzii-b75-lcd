"""Claude Code hook: record what Claude is doing so the keyboard screen can show it.

Wired to the UserPromptSubmit, Notification and Stop hooks in ~/.claude/settings.json.
Reads the hook JSON from stdin, writes state/claude.json, prints nothing, never fails.

  working  a prompt was submitted (nothing shown on the keyboard)
  input    Claude is waiting on you: permission prompt or idle question
  done     Claude finished a turn that ran for 2 minutes or more
"""

import json
import os
import sys
import time

STATE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "state", "claude.json")
LONG_TURN = 120  # seconds; shorter turns do not announce "Done" (saves keyboard flash writes)


def main() -> None:
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return
    try:
        with open(STATE, encoding="utf-8") as f:
            prev = json.load(f)
    except (OSError, ValueError):
        prev = {}
    now = time.time()
    name = event.get("hook_event_name", "")
    new = {"project": os.path.basename(event.get("cwd") or "") or prev.get("project", ""), "at": now}
    if name == "UserPromptSubmit":
        new.update(state="working", since=now)
    elif name == "Notification":
        new.update(state="input", since=prev.get("since", now))
    elif name == "Stop":
        ran = now - prev.get("since", now)
        new.update(state="done" if prev.get("state") in ("working", "input") and ran >= LONG_TURN else "idle")
    else:
        return
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    tmp = STATE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(new, f)
    os.replace(tmp, STATE)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
