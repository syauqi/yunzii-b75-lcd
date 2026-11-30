"""Device-free checks: packet bytes against captures in the prior art, and the safety gates."""

import datetime
import unittest

from b75lcd import protocol as p
from b75lcd.device import Device, NotArmed


def hx(s: str) -> bytes:
    return bytes.fromhex(s)


class Frames(unittest.TestCase):
    def test_time_announce_matches_al80_capture(self):
        steps = p.tx_time(datetime.datetime(2026, 7, 1, 17, 4, 9))
        self.assertEqual(steps[0].frame[:14], hx("40 00 00 07 F6 02 00 A5 5A 09 00 03 C3 E1"))
        self.assertEqual(steps[1].frame[:10], hx("41 00 00 03") + bytes([(0x41 + 3 + 17 + 4 + 9) & 0xFF, 0, 0, 17, 4, 9]))
        self.assertEqual(steps[2].frame[:5], hx("42 00 00 38 7A"))

    def test_date_announce_and_payload(self):
        steps = p.tx_time(datetime.datetime(2026, 7, 1, 0, 0, 0))  # a Wednesday
        self.assertEqual(steps[3].frame[7:14], hx("A5 5A 0A 00 04 01 50"))
        self.assertEqual(steps[4].frame[7:11], hx("1A 03 07 01"))

    def test_picture_upload_matches_al80_capture(self):
        steps = p.tx_picture(bytes(p.FRAME_BYTES), replace=False)
        self.assertEqual(steps[0].frame[:15], hx("40 00 00 08 CF 02 00 A5 5A 10 00 01 C5 B1 01"))
        self.assertEqual(steps[0].settle, 0.3)
        self.assertEqual(steps[1].frame[:14], hx("41 00 00 07 21 03 00 A5 5A 0C 78 00 C3 93"))
        pixels = steps[2:-1]
        self.assertEqual(len(pixels), 549)
        self.assertEqual(pixels[0].frame[:7], hx("41 00 00 38 79 00 00"))
        self.assertEqual(pixels[-1].frame[1:4], hx("E0 77 20"))  # offset 0x77E0, 32-byte tail
        self.assertEqual(steps[-1].frame[:5], hx("42 00 00 38 7A"))

    def test_home_page_checksum(self):
        self.assertEqual(p.tx_page("home")[0].frame[:14], hx("40 00 00 07 53 01 00 A5 5A 0B 00 00 02 00"))

    def test_every_frame_is_63_bytes_with_allowed_opcode(self):
        for step in p.tx_picture(bytes(range(256)) * 120) + p.tx_time() + p.tx_clear_picture():
            self.assertEqual(len(step.frame), 63)
            self.assertIn(step.frame[0], p.ALLOWED_OPS)

    def test_picture_size_is_enforced(self):
        with self.assertRaises(ValueError):
            p.tx_picture(bytes(96 * 160 * 2 - 1))


class Safety(unittest.TestCase):
    def test_bootloader_opcodes_refused_when_building(self):
        for op in range(0xB0, 0xB8):
            with self.assertRaises(p.ForbiddenCommand):
                p.frame(op)

    def test_config_and_reset_opcodes_refused(self):
        for op in (0x13, 0x15, 0x18, 0x1A, 0x1C, 0x20, 0x31, 0x55):
            with self.assertRaises(p.ForbiddenCommand):
                p.frame(op)

    def test_gif_commands_refused(self):
        # Outside tx_gif() the GIF upload commands are still refused.
        for cmd in (0x11, 0x12, 0x13):
            with self.assertRaises(p.ForbiddenCommand):
                p.inner(cmd, 0)

    def test_gif_flag_opens_only_the_gif_commands(self):
        with self.assertRaises(p.ForbiddenCommand):
            p.inner(0x20, 0, gif=True)  # factory reset stays refused

    def test_gif_targets_the_gif_page_only(self):
        steps = p.tx_gif([bytes(p.FRAME_BYTES)] * 2, 12)
        inner = [s.frame[7:16] for s in steps if s.frame[7:9] == b"\xA5\x5A" and s.frame[9] in (0x10, 0x12, 0x13)]
        modes = {f[7] for f in inner if f[2] in (0x12, 0x13)} | {f[8] for f in inner if f[2] == 0x10}
        self.assertEqual(modes, {p.GIF_PAGE})  # never 0, the boot animation

    def test_gif_shape_and_pacing(self):
        n = 17
        steps = p.tx_gif([bytes(p.FRAME_BYTES)] * n, 12)
        per_frame = 1 + 1 + 30 * 19  # header, length, 30 banks of 18 x 56 + 1 x 16 bytes
        self.assertEqual(len(steps), 2 + n * per_frame + 3)
        headers = [s for s in steps if s.label.endswith("header")]
        self.assertEqual([h.settle for h in headers].count(3.0), 2)  # frames 1 and 17
        self.assertTrue(all(s.frame[0] in p.ALLOWED_OPS for s in steps))

    def test_gif_limits(self):
        with self.assertRaises(ValueError):
            p.tx_gif([], 12)
        with self.assertRaises(ValueError):
            p.tx_gif([bytes(p.FRAME_BYTES)] * (p.GIF_MAX_FRAMES + 1), 12)
        with self.assertRaises(ValueError):
            p.tx_gif([bytes(10)], 12)

    def test_write_path_refuses_bootloader_even_when_armed(self):
        dev = Device(armed=True)
        for op in range(0xB0, 0xB8):
            with self.assertRaises(p.ForbiddenCommand):
                dev._write_report(bytes([op]) + bytes(62))

    def test_write_path_refuses_when_not_armed(self):
        dev = Device(armed=False)
        with self.assertRaises(NotArmed):
            dev._write_report(p.tx_page("home")[0].frame)


if __name__ == "__main__":
    unittest.main()
