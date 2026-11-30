"""Which card is chosen: priorities, rotation, and hotkey picks."""

import unittest

from b75lcd.daemon import Selector

CFG = {"rotation": ["weather", "crypto", "daily"], "rotate_seconds": 30}
ALL = {"weather", "crypto", "daily"}


class SelectorTest(unittest.TestCase):
    def test_rotation_advances_each_period(self):
        s = Selector(CFG)
        t = s.rot_at
        self.assertEqual(s.choose(ALL, t + 1), "weather")
        self.assertEqual(s.choose(ALL, t + 31), "crypto")
        self.assertEqual(s.choose(ALL, t + 62), "daily")
        self.assertEqual(s.choose(ALL, t + 93), "weather")

    def test_interrupt_beats_music_beats_rotation(self):
        s = Selector(CFG)
        self.assertEqual(s.choose(ALL | {"media"}, 0), "media")
        self.assertEqual(s.choose(ALL | {"media", "claude"}, 0), "claude")

    def test_hotkey_moves_past_an_active_interrupt(self):
        # Regression: with the Claude card up, "next" picked media but the Claude card stayed on screen.
        s = Selector(CFG)
        have = ALL | {"media", "claude"}
        current = s.choose(have, 0)
        self.assertEqual(current, "claude")
        picked = s.step(1, have, current, 0)
        self.assertEqual(picked, "media")
        self.assertEqual(s.choose(have, 1), "media")
        self.assertEqual(s.step(1, have, "media", 2), "weather")
        self.assertEqual(s.choose(have, 3), "weather")

    def test_new_interrupt_still_breaks_in_after_a_pick(self):
        s = Selector(CFG)
        have = ALL | {"claude"}
        s.step(1, have, s.choose(have, 0), 0)
        self.assertEqual(s.choose(have, 1), "weather")
        self.assertEqual(s.choose(have | {"whatsapp"}, 2), "whatsapp")

    def test_dismissed_interrupt_returns_if_it_ends_and_fires_again(self):
        s = Selector(CFG)
        have = ALL | {"claude"}
        s.step(1, have, "claude", 0)
        self.assertEqual(s.choose(have, 1), "weather")
        s.choose(ALL, 2)  # Claude card ended
        self.assertEqual(s.choose(have, 3), "claude")

    def test_hand_pick_expires_after_ten_minutes(self):
        s = Selector(CFG)
        have = ALL | {"media"}
        s.step(1, have, "media", 0)
        self.assertEqual(s.choose(have, 599), "weather")
        self.assertEqual(s.choose(have, 601), "media")

    def test_pin_holds_against_interrupts(self):
        s = Selector(CFG)
        s.pinned = "crypto"
        self.assertEqual(s.choose(ALL | {"claude", "media"}, 0), "crypto")


    def test_panel_show_holds_the_card_past_music_and_interrupts(self):
        s = Selector(CFG)
        have = ALL | {"media", "claude"}
        self.assertEqual(s.show("crypto", have, 0), "crypto")
        self.assertEqual(s.choose(have, 1), "crypto")  # the Claude card on screen is dismissed
        self.assertEqual(s.choose(have | {"alert"}, 2), "alert")  # a new interrupt still breaks in
        self.assertEqual(s.choose(have, 601), "media")  # after ten minutes; the dismissed Claude card stays dismissed

    def test_panel_show_ignores_a_card_with_nothing_to_show(self):
        s = Selector(CFG)
        self.assertIsNone(s.show("whatsapp", ALL, 0))
        self.assertEqual(s.choose(ALL, 1), "weather")


if __name__ == "__main__":
    unittest.main()
