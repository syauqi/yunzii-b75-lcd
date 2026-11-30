"""The WhatsApp card reads Windows' notification store: from the desktop app, and from
WhatsApp Web, whose notifications arrive through the browser."""

import sqlite3
import tempfile
import time
import unittest
from pathlib import Path

from b75lcd import providers


def filetime(t: float) -> int:
    return int((t + 11644473600) * 1e7)


def toast(*texts: str, attribution: str = "", launch: str = "") -> str:
    lines = "".join(f"<text>{t}</text>" for t in texts)
    if attribution:
        lines += f'<text placement="attribution">{attribution}</text>'
    return f'<toast launch="{launch}"><visual><binding template="ToastGeneric">{lines}</binding></visual></toast>'


class WhatsAppCard(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.db = Path(self.dir.name) / "wpndatabase.db"
        con = sqlite3.connect(self.db)
        con.execute("create table NotificationHandler (RecordId integer primary key, PrimaryId text)")
        con.execute("create table Notification (Id integer primary key, HandlerId integer, Type text, Payload blob, ArrivalTime integer)")
        con.executemany("insert into NotificationHandler values (?, ?)",
                        [(1, "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"), (2, "Chrome"), (3, "com.squirrel.slack.slack")])
        con.commit()
        con.close()
        self.old = providers._WPN
        providers._WPN = str(self.db)

    def tearDown(self):
        providers._WPN = self.old
        self.dir.cleanup()

    def add(self, handler: int, payload: str, age_s: float = 10):
        con = sqlite3.connect(self.db)
        con.execute("insert into Notification (HandlerId, Type, Payload, ArrivalTime) values (?, 'toast', ?, ?)",
                    (handler, payload.encode("utf-8"), filetime(time.time() - age_s)))
        con.commit()
        con.close()

    def card(self, sender="Sayang"):
        return providers.whatsapp({"whatsapp": {"sender": sender, "minutes": 5}})

    def test_desktop_app(self):
        self.add(1, toast("Sayang", "On my way!"))
        spec = self.card()
        self.assertIsNotNone(spec)
        self.assertEqual((spec.primary, spec.secondary), ("Sayang", "On my way!"))

    def test_whatsapp_web_through_chrome(self):
        self.add(2, toast("Sayang", "Aamiin", attribution="web.whatsapp.com", launch="0|1|Default|Chrome|0|https://web.whatsapp.com/"))
        spec = self.card()
        self.assertIsNotNone(spec)
        self.assertEqual(spec.secondary, "Aamiin")  # the attribution line is not part of the message

    def test_other_contact_and_other_apps_are_ignored(self):
        self.add(2, toast("Someone else", "hi", attribution="web.whatsapp.com"))
        self.add(3, toast("Sayang", "slack message"))
        self.add(2, toast("Sayang", "a web page that is not WhatsApp", attribution="example.com"))
        self.assertIsNone(self.card())

    def test_old_messages_expire(self):
        self.add(2, toast("Sayang", "old", attribution="web.whatsapp.com"), age_s=600)
        self.assertIsNone(self.card())

    def test_counts_several_messages(self):
        self.add(2, toast("Sayang", "one", attribution="web.whatsapp.com"), age_s=30)
        self.add(2, toast("Sayang", "two", attribution="web.whatsapp.com"), age_s=5)
        spec = self.card()
        self.assertEqual(spec.secondary, "two")
        self.assertEqual(spec.tertiary, "2 new messages")


if __name__ == "__main__":
    unittest.main()
