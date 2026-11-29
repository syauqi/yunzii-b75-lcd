"""Deck model against a simulated keyboard that follows the slot behaviour measured on 2026-11-30."""

import random
import unittest

from b75lcd import deck as deck_mod
from b75lcd import protocol as p
from b75lcd.deck import Deck


class FakeKeyboard:
    """Picture slots as observed on the device: upload appends and shows, toggle shows the
    next (wrapping), delete removes the one on screen and shows the next."""

    def __init__(self):
        self.slots: list[int] = []  # each slot holds the first pixel byte of its picture
        self.cursor = None
        self.uploads = 0

    def send(self, seqs):
        for seq in seqs:
            cmd = seq[0].frame[9]
            if cmd == p.PK_TOGGLE_PIC and self.slots:
                self.cursor = (self.cursor + 1) % len(self.slots)
            elif cmd == p.PK_DEL_PIC and self.slots:
                self.slots.pop(self.cursor)
                if not self.slots:
                    self.cursor = None
                elif self.cursor >= len(self.slots):
                    self.cursor = 0 if deck_mod.DELETE_LAST_SHOWS == "first" else len(self.slots) - 1
            elif cmd == p.PK_GUI_EVENT:
                self.slots.append(seq[2].frame[7])
                self.cursor = len(self.slots) - 1
                self.uploads += 1

    def on_screen(self):
        return self.slots[self.cursor] if self.slots else None


def pixels(tag: int) -> bytes:
    return bytes([tag]) * p.FRAME_BYTES


class DeckTest(unittest.TestCase):
    def test_replays_the_measured_sequence(self):
        kb, deck = FakeKeyboard(), Deck()
        for tag, name in ((1, "red"), (2, "green"), (3, "blue")):
            deck.put(name, pixels(tag), str(tag), 0.0, kb.send)
        seen = []
        for _ in range(4):
            kb.send([p.tx_page("picture")])
            seen.append(kb.on_screen())
        self.assertEqual(seen, [1, 2, 3, 1])
        kb.send([p.tx_clear_picture()])
        self.assertEqual(kb.on_screen(), 2)

    def test_show_costs_no_upload(self):
        kb, deck = FakeKeyboard(), Deck()
        for tag, name in enumerate(["weather", "crypto", "prayer", "daily"], 1):
            deck.put(name, pixels(tag), str(tag), 0.0, kb.send)
        before = kb.uploads
        for name, tag in (("weather", 1), ("daily", 4), ("crypto", 2), ("prayer", 3), ("weather", 1)):
            deck.show(name, kb.send)
            self.assertEqual(kb.on_screen(), tag)
            self.assertEqual(deck.showing(), name)
        self.assertEqual(kb.uploads, before)

    def test_put_replaces_one_card_and_keeps_the_rest(self):
        kb, deck = FakeKeyboard(), Deck()
        for tag, name in enumerate(["weather", "media", "crypto"], 1):
            deck.put(name, pixels(tag), str(tag), 0.0, kb.send)
        deck.put("media", pixels(9), "9", 1.0, kb.send)
        self.assertEqual(kb.on_screen(), 9)
        self.assertEqual(sorted(kb.slots), [1, 3, 9])
        deck.show("weather", kb.send)
        self.assertEqual(kb.on_screen(), 1)

    def test_random_operations_stay_in_step_with_the_keyboard(self):
        rng = random.Random(7)
        names = ["alert", "whatsapp", "media", "weather", "crypto", "prayer", "football", "daily"]
        kb, deck = FakeKeyboard(), Deck()
        content: dict[str, int] = {}
        tag = 0
        for _ in range(600):
            name = rng.choice(names)
            op = rng.choice(["put", "put", "show", "show", "show", "remove"])
            if op == "put":
                tag = tag % 250 + 1
                deck.put(name, pixels(tag), str(tag), float(_), kb.send)
                content[name] = tag
            elif name in content and op == "show":
                deck.show(name, kb.send)
            elif name in content and op == "remove":
                deck.remove(name, kb.send)
                del content[name]
            else:
                continue
            self.assertEqual(len(kb.slots), len(content))
            shown = deck.showing()
            self.assertEqual(kb.on_screen(), content.get(shown) if shown else None)

    def test_full_deck_drops_the_oldest(self):
        kb, deck = FakeKeyboard(), Deck()
        for i in range(deck_mod.MAX_SLOTS + 3):
            deck.put(f"c{i}", pixels(i + 1), str(i), float(i), kb.send)
        self.assertEqual(len(kb.slots), deck_mod.MAX_SLOTS)
        self.assertIsNone(deck.get("c0"))
        self.assertEqual(kb.on_screen(), deck_mod.MAX_SLOTS + 3)


if __name__ == "__main__":
    unittest.main()
