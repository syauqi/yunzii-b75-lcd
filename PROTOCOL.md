# YUNZII B75 PRO MAX screen protocol

What is known about how the screen is driven, and how each fact is known. A row says
**Confirmed on device** only when it was seen on a real B75 PRO MAX; everything else is
taken from the sources below and may differ on your unit.

Sources:

- **Enum**: read-only enumeration of the keyboard on Windows (PnP and `HidP_GetCaps`).
- **Web app**: YUNZII's web configurator bundle, which lists product ID 12744 with a 160x96 screen.
- **yunlcd**: https://codeberg.org/snokatt/yunlcd, a Python CLI tested by its author on an AL80.
- **AL80 KB**: https://github.com/snackdriven/al80-lcd, reverse-engineering notes tested on an AL80.

The b75Pro QMK source that the AL80 notes cite is not public, so every claim that rests
on it is second-hand.

## 1. Device

| Fact | Value | Status |
|---|---|---|
| Wired VID:PID | `28E9:31C8` (PID 12744), "YUNZII B75 PRO MAX Keyboard" | Confirmed on device (Enum) |
| Screen channel | Interface 1, usage page `0xFF60`, usage `0x61` | Confirmed on device (Enum) |
| Report size | 64 bytes in, 64 bytes out, no report ID (send ID `0x00`) | Confirmed on device (Enum); ID 0 also per Web app list `Bc` |
| Other interfaces | boot keyboard, mouse/system/consumer/NKRO, QMK console `0xFF31/0x74` (input only) | Confirmed on device (Enum) |
| 2.4G dongle | `056D:C077`, vendor pages `FF87`, `FF88`, `FF00`, **no** `0xFF60` | Confirmed on device (Enum) |
| Screen over dongle / Bluetooth | Not available | Guess (no `0xFF60` there; AL80 is wired-only) |
| Panel | 160 × 96, 30,720 bytes per frame | **Confirmed on device** (2026-11-29, test card filled the panel exactly) |
| Pixel format | RGB565, big-endian, row-major, origin top-left | **Confirmed on device** (2026-11-29, text upright, blue rendered as blue) |
| Single opener | Only one program can hold `0xFF60` at a time (close the web app tab) | AL80-confirmed; guess for B75 |

Same VID and the same four-interface layout as the AL80 (`28E9:30AF`). The web app
puts both PIDs in the same lists and the same `GamingKeyboard2` opcode profile, and
has no B75-specific branch in the screen code. The only per-PID screen difference
found is that the "save GIF to home page" button is AL80-only.

## 2. Transport (outer frame)

Every HID report is one 63-byte frame, zero-padded to 64 on the wire.

| Byte | Meaning |
|---|---|
| 0 | opcode: `0x40` info/announce, `0x41` data, `0x42` finish |
| 1-2 | byte offset of this chunk within the current message, little-endian |
| 3 | payload length in this frame (0-56); finish uses `0x38` |
| 4-5 | checksum: 16-bit sum of all other frame bytes, little-endian |
| 6 | 0 |
| 7-62 | payload, zero-padded |

Messages longer than 56 bytes are split into 56-byte chunks; the offset restarts
at 0 for each message.

Reply: the keyboard echoes each frame's opcode and offset in an input report.
On the AL80, byte 6 of the echo is `0x55` (ready) or `0x0F` (busy).

Status: **Confirmed on device** (2026-11-29, time sync, 6 reports). The B75
echoed every frame with the same opcode, offset, length and checksum, byte 6 =
`0x55`, payload bytes echoed back, no resends needed. `0x0F` busy has not been
seen on the B75 yet.

```
> 40 00 00 07 f6 02 00 a5 5a 09 00 03 c3 e1
< 40 00 00 07 f6 02 55 a5 5a 09 00 03
> 41 00 00 03 ab 00 00 17 1a 36
< 41 00 00 03 ab 00 55 17 1a 36
> 42 00 00 38 7a 00 00
< 42 00 00 38 7a 00 55
```

The echo comes from the keyboard MCU, so it proves transport, opcode handling
and frame format. It does not by itself prove the display module accepted the
inner command; that needs a look at the screen.

## 3. Inner packet

```
A5 5A  <cmd>  <lenHi> <lenLo>  <crcHi> <crcLo>  [inline payload]
```

CRC is CRC16-MODBUS over the three bytes `cmd, lenHi, lenLo`, stored big-endian.
`len` is either the inline payload size or the size of the raw data that follows
in later `0x41` messages.

The keyboard MCU does not parse this. It forwards the payload over a UART to a
separate display module, which runs the `PK_*` command set (AL80-confirmed by
firmware disassembly; second-hand for the B75).

| cmd | Name | Payload | Writes flash? |
|---|---|---|---|
| `0x09` | PK_TIME | raw `[HH, MM, SS]` in a following data message | Probably not (guess) |
| `0x0A` | PK_DATE | raw `[YY, weekday 1-7, month, day]` | Probably not (guess) |
| `0x0B` | PK_GO_HOME | none | No |
| `0x0C` | PK_ADD_PIC | `len` = pixel byte count; pixels follow | **Yes** |
| `0x0D` | PK_TOGGLE_PIC | none. Advances to the next stored picture | No |
| `0x0E` | PK_DEL_PIC | none. Deletes the current picture | Yes (guess) |
| `0x0F` | PK_GO_GIF | none | No |
| `0x10` | PK_GUI_EVENT | inline `01` = still picture follows | No |
| `0x11`-`0x13` | GIF upload | used only for the GIF page, see GIF page below | Yes |

## 4. Sequences

Time sync (vendor app repeats the whole thing 3×):

```
0x40  A5 5A 09 00 03 C3 E1        → frame: 40 00 00 07 F6 02 00 A5 5A 09 00 03 C3 E1
0x41  HH MM SS
0x42                              → frame: 42 00 00 38 7A
0x40  A5 5A 0A 00 04 01 50
0x41  YY DOW MM DD
0x42
```

Still picture:

```
0x40  A5 5A 10 00 01 C5 B1 01     → frame: 40 00 00 08 CF 02 00 A5 5A 10 00 01 C5 B1 01
      wait ~300 ms
0x41  A5 5A 0C 78 00 C3 93        (0x7800 = 30,720)
      wait ~30 ms
0x41  pixels, 548 × 56 bytes + 1 × 32 bytes, wait for each echo before the next
0x42
```

Do not send `0x0D` afterwards; on the AL80 that skips past the picture just added.
Uploads **append** to a picture list (16 slots on the AL80). To replace instead,
send PK_DEL_PIC (`0x40 A5 5A 0E 00 00 crc`, `0x42`) first.

Status: still-picture upload is **Confirmed on device** (2026-11-29). One
160 × 96 card sent with `--append`: 552 reports, every echo `0x55`, no resends,
about 1.6 s end to end, and the screen switched to the picture by itself with no
page-switch command. The 300 ms and 30 ms waits were used as-is; shorter waits
are untested.

Delete-then-upload (PK_DEL_PIC first) ran once from the daemon on 2026-11-29:
all frames echoed `0x55`, 1.4 s total, no resends. So the keyboard accepts it,
but whether the old picture was really removed from the slot list has not been
checked by eye (cycle with Fn+9 and count the pictures).

### GIF page

**Confirmed on device** (2026-11-30): an 8-frame animation sent with `tx_gif()` played
correctly on the GIF page (right way up, right colours). 4,581 reports, every echo `0x55`,
about 19 s. The sequence follows the AL80 notes and yunlcd, and the bytes match yunlcd's
`upload_animation` exactly:

```
0x40  A5 5A 12 00 02 crc  01 00          announce, mode 1 = GIF page
0x41  A5 5A 13 00 02 crc  01 00          setup                      wait 30 ms
per frame i:
0x41  A5 5A 10 00 03 crc  02 01 i        frame header               wait 3 s if i % 16 == 0, else 30 ms
0x41  A5 5A 11 78 00 crc                 frame length 30,720
0x41  pixels in 1,024-byte banks (18 x 56 + 1 x 16 bytes, offsets restart at 0 each bank)
                                         wait 30 ms after each bank
0x41  A5 5A 12 00 02 crc  01 <count>     frame count               wait 30 ms
0x41  A5 5A 13 00 02 crc  01 <fps>       frames per second         wait 30 ms
0x42
```

Frames are 160 x 96 RGB565 big-endian, the same layout as still pictures. The mode byte
`0` would write the boot animation; this project never builds it (`GIF_PAGE` is fixed to 1).
The display module needs the pauses: the AL80 notes report garbage bars without them.
Each frame is a 30 KB flash write, so the panel shows the size before it sends.

### Picture slots

**Confirmed on device** (2026-11-30, `tools/slot_experiment.py`, colours reported by eye;
answers are saved to `state/slot-experiment.json` when you run it):

| Action | Result |
|---|---|
| Upload (PK_ADD_PIC) | Appends to the end of the picture list and shows the new picture |
| PK_TOGGLE_PIC while on the picture page | Shows the next picture in upload order, wrapping from last to first |
| PK_DEL_PIC | Deletes the picture on screen and shows the one after it; order of the rest is kept |
| PK_DEL_PIC ×16 | Empties the list (three uploads afterwards cycled as exactly three) |

Sequence seen: upload R, G, B → toggles gave R, G, B, R → delete (R on screen) showed G →
toggles gave B, G, B.

Still unknown: what is shown after deleting the **last** picture in the list (first one, by
"shows the next, wrapping", is the working guess); what PK_TOGGLE_PIC does when the screen is
on the home or GIF page; how many slots there are (16 on the AL80); whether a delete erases flash.

This is what `b75lcd/deck.py` relies on: cards are kept in slots and switching between
them is a toggle, which uploads nothing.

## 5. Never send

| Opcode | What it does |
|---|---|
| `0xB0`-`0xB7` | Bootloader / firmware upgrade. Can brick the keyboard |
| `0x13`, `0x15`, `0x18`, `0x1A`, `0x1C`, `0x31`, `0x33`, `0x35` | Write device config, keymap, lighting, macros, profiles |
| `0x20` | Factory reset |

`b75lcd` refuses every outer opcode except `0x40`, `0x41`, `0x42`, and checks the
`0xB0`-`0xB7` deny-list separately, inside the one function that writes to the device.

## 6. Open questions

1. **Flash wear.** Pictures survive a power cycle and yunlcd notes the firmware
   is "busy writing to flash" during uploads, so every picture push is a flash
   write on the display module. The flash part and its endurance are unknown.
   If it is ordinary SPI NOR (~100k erases per sector) and a replaced picture
   always lands in the same sectors, one push a minute around the clock would
   reach that figure in about 70 days. That is an estimate from typical parts,
   not a measurement. Until known: push only on change, at most one per minute,
   with a daily cap.
2. **No known RAM-only draw path.** The AL80 notes mention partial-update and
   "main page" experiments, but those are either unproven or need custom firmware.
3. **Slot behaviour.** What happens when all slots are full, and whether
   DEL + ADD reuses the same slot, is untested on any model.
4. ~~Echo format on the B75~~ Answered 2026-11-29: byte 6 = `0x55`. Still open:
   did the home-page clock actually change (needs eyes on the screen)?
5. ~~Orientation and colour order~~ Answered 2026-11-29: as on the AL80, no
   rotation or byte swap needed.
6. **Time and date**: is the home-page clock kept by the module across unplug?
