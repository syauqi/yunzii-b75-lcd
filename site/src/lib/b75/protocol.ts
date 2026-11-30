// Packet construction for the YUNZII B75 PRO MAX screen, for the browser.
// A line-for-line port of b75lcd/protocol.py, with the same safety rules, and checked
// byte for byte against it (site/scripts/protocol.test.ts). Pure functions, no I/O.

export const VID = 0x28e9
export const PID = 0x31c8
export const USAGE_PAGE = 0xff60
export const USAGE = 0x61

// The B75 PRO MAX screen. Other YUNZII screens are 96x160, 160x80, 128x128 or 240x135.
export const WIDTH = 160
export const HEIGHT = 96
export const FRAME_BYTES = WIDTH * HEIGHT * 2 // RGB565
/** Bytes in one RGB565 frame on each known YUNZII screen. */
const FRAME_SIZES = new Set([160 * 96, 160 * 80, 128 * 128, 240 * 135].map((px) => px * 2))
const frameError = (n: number) => `${n} bytes is not one RGB565 frame for a known YUNZII screen`

export const REPORT_LEN = 64 // bytes on the wire, without the report-ID byte
const FRAME_LEN = 63
const HEADER_LEN = 7
export const CHUNK = FRAME_LEN - HEADER_LEN // 56

export const OP_INFO = 0x40
export const OP_DATA = 0x41
export const OP_FINISH = 0x42

// The only outer opcodes this page may ever send.
const ALLOWED_OPS = new Set([OP_INFO, OP_DATA, OP_FINISH])
// Bootloader / firmware-upgrade opcodes, checked apart from the allow-list so that
// widening it by mistake still cannot reach them.
const DENIED_OPS = new Set([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7])

export const PK_TIME = 0x09
export const PK_DATE = 0x0a
export const PK_GO_HOME = 0x0b
export const PK_ADD_PIC = 0x0c
export const PK_TOGGLE_PIC = 0x0d
export const PK_DEL_PIC = 0x0e
export const PK_GO_GIF = 0x0f
export const PK_GUI_EVENT = 0x10

const ALLOWED_PK = new Set([PK_TIME, PK_DATE, PK_GO_HOME, PK_ADD_PIC, PK_TOGGLE_PIC, PK_DEL_PIC, PK_GO_GIF, PK_GUI_EVENT])

// GIF upload commands: accepted only inside txGif(), which only targets the GIF page.
const PK_GIF_LENGTH = 0x11
const PK_GIF_COUNT = 0x12
const PK_GIF_RATE = 0x13
const GIF_PK = new Set([PK_GIF_LENGTH, PK_GIF_COUNT, PK_GIF_RATE])
export const GIF_PAGE = 1 // mode byte: 0 = boot animation (never built), 1 = GIF page
export const GIF_MAX_FRAMES = 160
const GIF_BANK = 1024

export const PAGES = { home: PK_GO_HOME, picture: PK_TOGGLE_PIC, gif: PK_GO_GIF } as const
export type Page = keyof typeof PAGES

export class ForbiddenCommand extends Error {}

export function checkOp(op: number): void {
  if (DENIED_OPS.has(op)) throw new ForbiddenCommand(`opcode 0x${op.toString(16)} is a bootloader/DFU command and is never sent`)
  if (!ALLOWED_OPS.has(op)) throw new ForbiddenCommand(`opcode 0x${op.toString(16)} is not on the allow-list`)
}

export function crc16Modbus(data: Uint8Array): number {
  let n = 0xffff
  for (const b of data) {
    n ^= b
    for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xa001 : n >>> 1
  }
  return n
}

/** A5 5A <cmd> <len BE> <crc BE> [inline payload]. gif=true is for txGif() only. */
export function inner(cmd: number, length: number, payload: Uint8Array = new Uint8Array(), gif = false): Uint8Array {
  if (!ALLOWED_PK.has(cmd) && !(gif && GIF_PK.has(cmd)))
    throw new ForbiddenCommand(`display command 0x${cmd.toString(16)} is not on the allow-list`)
  const hdr = new Uint8Array([cmd, (length >> 8) & 0xff, length & 0xff])
  const crc = crc16Modbus(hdr)
  const out = new Uint8Array(7 + payload.length)
  out.set([0xa5, 0x5a, ...hdr, crc >> 8, crc & 0xff])
  out.set(payload, 7)
  return out
}

/** One 63-byte outer frame with its additive checksum filled in. */
export function frame(op: number, offset = 0, payload: Uint8Array = new Uint8Array(), length?: number): Uint8Array {
  checkOp(op)
  if (payload.length > CHUNK) throw new Error(`payload of ${payload.length} bytes does not fit one frame`)
  if (offset < 0 || offset > 0xffff) throw new Error(`offset ${offset} out of range`)
  const buf = new Uint8Array(FRAME_LEN)
  buf[0] = op
  buf[1] = offset & 0xff
  buf[2] = offset >> 8
  buf[3] = length ?? payload.length
  buf.set(payload, HEADER_LEN)
  let total = 0
  for (const b of buf) total += b
  total &= 0xffff
  buf[4] = total & 0xff
  buf[5] = total >> 8
  return buf
}

export type Step = { frame: Uint8Array; label: string; settle: number }

function message(op: number, data: Uint8Array, label: string, settle = 0): Step[] {
  const count = Math.max(1, Math.ceil(data.length / CHUNK))
  const steps: Step[] = []
  for (let i = 0; i < count; i++) {
    const off = i * CHUNK
    steps.push({
      frame: frame(op, off, data.subarray(off, off + CHUNK)),
      label: count === 1 ? label : `${label} @${off}`,
      settle: i === count - 1 ? settle : 0,
    })
  }
  return steps
}

const finish = (): Step[] => [{ frame: frame(OP_FINISH, 0, new Uint8Array(), CHUNK), label: "finish", settle: 0 }]

/** Set the home-page clock and date. */
export function txTime(now = new Date(), rounds = 1): Step[] {
  const hms = new Uint8Array([now.getHours(), now.getMinutes(), now.getSeconds()])
  const dow = now.getDay() === 0 ? 7 : now.getDay() // ISO weekday, Monday = 1
  const ymd = new Uint8Array([now.getFullYear() % 100, dow, now.getMonth() + 1, now.getDate()])
  const steps: Step[] = []
  for (let r = 0; r < rounds; r++) {
    steps.push(...message(OP_INFO, inner(PK_TIME, 3), "time announce"))
    steps.push(...message(OP_DATA, hms, "time"))
    steps.push(...finish())
    steps.push(...message(OP_INFO, inner(PK_DATE, 4), "date announce"))
    steps.push(...message(OP_DATA, ymd, "date"))
    steps.push(...finish())
  }
  return steps
}

export const txPage = (page: Page): Step[] => [...message(OP_INFO, inner(PAGES[page], 0), `page ${page}`), ...finish()]

/** Delete the picture on screen (flash write on the display module). */
export const txClearPicture = (): Step[] => [...message(OP_INFO, inner(PK_DEL_PIC, 0), "delete picture"), ...finish()]

/** Upload one RGB565 big-endian frame to the picture page (flash write). */
export function txPicture(pixels: Uint8Array, replace = false): Step[] {
  if (!FRAME_SIZES.has(pixels.length)) throw new Error(frameError(pixels.length))
  const steps: Step[] = []
  if (replace) steps.push(...txClearPicture())
  steps.push(...message(OP_INFO, inner(PK_GUI_EVENT, 1, new Uint8Array([1])), "picture announce", 0.3))
  steps.push(...message(OP_DATA, inner(PK_ADD_PIC, pixels.length), "picture length", 0.03))
  steps.push(...message(OP_DATA, pixels, "pixels"))
  steps.push(...finish())
  return steps
}

/** Upload an animation to the GIF page (30,720 bytes of flash a frame). Same pacing as protocol.py. */
export function txGif(frames: Uint8Array[], fps: number): Step[] {
  if (frames.length < 1 || frames.length > GIF_MAX_FRAMES) throw new Error(`need 1 to ${GIF_MAX_FRAMES} frames, got ${frames.length}`)
  if (fps < 1 || fps > 60) throw new Error(`fps must be 1 to 60, got ${fps}`)
  const mode = GIF_PAGE
  const steps: Step[] = []
  steps.push(...message(OP_INFO, inner(PK_GIF_COUNT, 2, new Uint8Array([mode, 0]), true), "gif announce"))
  steps.push(...message(OP_DATA, inner(PK_GIF_RATE, 2, new Uint8Array([mode, 0]), true), "gif setup", 0.03))
  frames.forEach((pixels, i) => {
    if (!FRAME_SIZES.has(pixels.length) || pixels.length !== frames[0].length) throw new Error(`frame ${i}: ${frameError(pixels.length)}`)
    steps.push(...message(OP_DATA, inner(PK_GUI_EVENT, 3, new Uint8Array([2, mode, i])), `gif frame ${i + 1} header`, i % 16 === 0 ? 3 : 0.03))
    steps.push(...message(OP_DATA, inner(PK_GIF_LENGTH, pixels.length, new Uint8Array(), true), `gif frame ${i + 1} length`))
    for (let bank = 0; bank < pixels.length; bank += GIF_BANK)
      steps.push(...message(OP_DATA, pixels.subarray(bank, bank + GIF_BANK), `gif frame ${i + 1} bank ${bank / GIF_BANK}`, 0.03))
  })
  steps.push(...message(OP_DATA, inner(PK_GIF_COUNT, 2, new Uint8Array([mode, frames.length]), true), "gif frame count", 0.03))
  steps.push(...message(OP_DATA, inner(PK_GIF_RATE, 2, new Uint8Array([mode, fps]), true), "gif fps", 0.03))
  steps.push(...finish())
  return steps
}

/** RGB565 big-endian, row-major from the top-left, from canvas RGBA pixels. */
export function rgb565(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  if (!FRAME_SIZES.has(rgba.length / 2)) throw new Error(frameError(rgba.length / 2))
  const out = new Uint8Array(rgba.length / 2)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 2) {
    const v = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3)
    out[j] = v >> 8
    out[j + 1] = v & 0xff
  }
  return out
}
