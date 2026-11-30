"""The flash write count: what each kind of sequence adds, and that counting never gets in
the way of a write."""

import json
import tempfile
import unittest
from pathlib import Path

from b75lcd import wear
from b75lcd.protocol import FRAME_BYTES, tx_clear_picture, tx_gif, tx_page, tx_picture, tx_time


class Tally(unittest.TestCase):
    def test_each_kind_is_counted_once(self):
        pixels = bytes(FRAME_BYTES)
        self.assertEqual(wear.tally(tx_picture(pixels, replace=False)), (1, 0, 0))
        self.assertEqual(wear.tally(tx_picture(pixels, replace=True)), (1, 0, 1))
        self.assertEqual(wear.tally(tx_gif([pixels] * 5, 10)), (0, 5, 0))
        self.assertEqual(wear.tally(tx_clear_picture()), (0, 0, 1))

    def test_clock_and_pages_write_nothing(self):
        self.assertEqual(wear.tally(tx_time()), (0, 0, 0))
        self.assertEqual(wear.tally(tx_page("picture")), (0, 0, 0))


class Record(unittest.TestCase):
    def test_counts_add_up_in_the_file(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "wear.json"
            pixels = bytes(FRAME_BYTES)
            wear.record(tx_picture(pixels, replace=False), path)
            wear.record(tx_gif([pixels] * 3, 10), path)
            wear.record(tx_time(), path)
            data = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual((data["pictures"], data["gif_frames"], data["kb"]), (1, 3, 120))
            s = wear.summary(path)
            self.assertEqual(s["writes"], 4)
            self.assertEqual(s["rated"], 100_000)

    def test_a_broken_file_starts_over_instead_of_failing(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "wear.json"
            path.write_text("{not json", encoding="utf-8")
            wear.record(tx_picture(bytes(FRAME_BYTES)), path)
            self.assertEqual(wear.read(path)["pictures"], 1)


if __name__ == "__main__":
    unittest.main()
