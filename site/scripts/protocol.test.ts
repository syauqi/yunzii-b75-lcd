// Checks the browser protocol (src/lib/b75/protocol.ts) byte for byte against the Python
// one, through vectors that b75lcd/protocol.py produced (protocol-vectors.json), and checks
// the same safety refusals. Run: node scripts/protocol.test.ts (Node 22.18 or newer).
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import * as p from "../src/lib/b75/protocol.ts"

const vec = JSON.parse(readFileSync(new URL("./protocol-vectors.json", import.meta.url), "utf8"))
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex")

function digest(steps: p.Step[]) {
  const h = createHash("sha256")
  for (const s of steps) h.update(s.frame)
  return {
    count: steps.length,
    sha256: h.digest("hex"),
    settle: Math.round(steps.reduce((t, s) => t + s.settle, 0) * 1000) / 1000,
    first: hex(steps[0].frame),
    last: hex(steps[steps.length - 1].frame),
  }
}

let passed = 0
function same(name: string, steps: p.Step[]) {
  const want = { ...vec[name] }
  delete want.iso
  assert.deepEqual(digest(steps), want, name)
  passed++
}

const when = new Date(2026, 10, 29, 21, 7, 5) // 2026-11-29 21:07:05 local, a Sunday
const pix = Uint8Array.from({ length: p.FRAME_BYTES }, (_, i) => (i * 7) % 256)

same("time", p.txTime(when))
same("time3", p.txTime(when, 3))
same("page_home", p.txPage("home"))
same("page_gif", p.txPage("gif"))
same("page_picture", p.txPage("picture"))
same("clear", p.txClearPicture())
same("picture_append", p.txPicture(pix, false))
same("picture_replace", p.txPicture(pix, true))
same("gif17", p.txGif(Array.from({ length: 17 }, (_, i) => new Uint8Array(p.FRAME_BYTES).fill(i)), 12))

const rgba = new Uint8Array(p.WIDTH * p.HEIGHT * 4)
for (let y = 0; y < p.HEIGHT; y++)
  for (let x = 0; x < p.WIDTH; x++) {
    const i = (y * p.WIDTH + x) * 4
    rgba.set([(x * 3) % 256, (y * 5) % 256, (x + y) % 256, 255], i)
  }
assert.equal(createHash("sha256").update(p.rgb565(rgba)).digest("hex"), vec.rgb565, "rgb565")
passed++

// Safety: the same refusals as the Python side.
for (const op of [0xb0, 0xb3, 0xb7]) assert.throws(() => p.frame(op), p.ForbiddenCommand, `bootloader 0x${op.toString(16)}`)
for (const op of [0x13, 0x20, 0x31]) assert.throws(() => p.frame(op), p.ForbiddenCommand, `opcode 0x${op.toString(16)}`)
for (const cmd of [0x11, 0x12, 0x13]) assert.throws(() => p.inner(cmd, 0), p.ForbiddenCommand, `gif cmd 0x${cmd.toString(16)} outside txGif`)
assert.throws(() => p.inner(0x20, 0, new Uint8Array(), true), p.ForbiddenCommand, "gif flag opens only the gif commands")
assert.throws(() => p.txGif([], 12))
assert.throws(() => p.txPicture(new Uint8Array(10)))
assert.throws(() => p.txGif([new Uint8Array(p.FRAME_BYTES), new Uint8Array(128 * 128 * 2)], 12), "frames of one size")
// Other YUNZII screens: same messages, their own frame length.
assert.equal(p.txPicture(new Uint8Array(240 * 135 * 2)).length, 3 + Math.ceil((240 * 135 * 2) / p.CHUNK))
passed += 8

console.log(`protocol.ts matches protocol.py: ${passed} checks passed`)
