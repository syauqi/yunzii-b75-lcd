// The keyboard's screen interface over WebHID (Chrome and Edge on desktop).
// Mirrors b75lcd/device.py: one write path that checks every opcode, an echo for each
// report, up to six attempts, a pause when the display module says it is busy.
import { modelFor, MODELS, usbId, VENDOR_IDS, type Model } from "./models"
import { checkOp, REPORT_LEN, type Step, USAGE, USAGE_PAGE } from "./protocol"

// The parts of the WebHID API used here (not in TypeScript's DOM types yet).
type HIDReportInfo = { reportId: number; items?: { reportSize: number; reportCount: number }[] }
type HIDCollection = { usagePage: number; usage: number; outputReports?: HIDReportInfo[] }
type HIDInputReportEvent = Event & { reportId: number; data: DataView; device: HIDDevice }
export type HIDDevice = EventTarget & {
  opened: boolean
  productName: string
  vendorId: number
  productId: number
  collections: HIDCollection[]
  open(): Promise<void>
  close(): Promise<void>
  sendReport(reportId: number, data: BufferSource): Promise<void>
}
type HID = EventTarget & {
  requestDevice(options: { filters: Record<string, number>[] }): Promise<HIDDevice[]>
  getDevices(): Promise<HIDDevice[]>
}

const ACK_BUSY = 0x0f
const ACK_TIMEOUT_MS = 1000
const MAX_ATTEMPTS = 6
const FRAME_LEN = 63
// Every YUNZII keyboard with a screen, on its screen interface only.
const FILTERS = VENDOR_IDS.flatMap((vendorId) => MODELS.map((m) => ({ vendorId, productId: m.pid, usagePage: USAGE_PAGE, usage: USAGE })))

const hid = (): HID | undefined => (navigator as Navigator & { hid?: HID }).hid
// A page in a background tab gets its setTimeout slowed to once a second or less, which
// would stretch a GIF upload from minutes to hours. A worker's timers keep time, so the
// pauses between reports run there.
let clock: Worker | null | undefined
let tick = 0
const due = new Map<number, () => void>()
function sleep(ms: number): Promise<void> {
  if (clock === undefined) {
    try {
      const code = "onmessage = (e) => setTimeout(() => postMessage(e.data[0]), e.data[1])"
      clock = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })))
      clock.onmessage = (e: MessageEvent<number>) => {
        due.get(e.data)?.()
        due.delete(e.data)
      }
    } catch {
      clock = null
    }
  }
  if (!clock) return new Promise((r) => setTimeout(r, ms))
  const id = ++tick
  const worker = clock
  return new Promise((r) => {
    due.set(id, r)
    worker.postMessage([id, ms])
  })
}
const screenOf = (d: HIDDevice) => d.collections.find((c) => c.usagePage === USAGE_PAGE && c.usage === USAGE)
const isScreen = (d: HIDDevice) => VENDOR_IDS.includes(d.vendorId) && Boolean(modelFor(d.productId)) && Boolean(screenOf(d))

/** The screen interface's output report: its ID (0 on most boards, 6 on some) and length. */
function outputReport(d: HIDDevice): { id: number; length: number } {
  const r = screenOf(d)?.outputReports?.[0]
  if (!r) return { id: 0, length: REPORT_LEN }
  const bits = (r.items ?? []).reduce((t, i) => t + i.reportSize * i.reportCount, 0)
  return { id: r.reportId, length: bits ? Math.round(bits / 8) : REPORT_LEN }
}

export const webHidSupported = () => typeof navigator !== "undefined" && Boolean(hid()) && window.isSecureContext

/** Call back when a keyboard is unplugged. Returns the function that stops listening. */
export function onUnplug(cb: (device: HIDDevice) => void): () => void {
  const api = hid()
  if (!api) return () => undefined
  const listener = (e: Event) => cb((e as Event & { device: HIDDevice }).device)
  api.addEventListener("disconnect", listener)
  return () => api.removeEventListener("disconnect", listener)
}

export class Keyboard {
  private replies: Uint8Array[] = []
  private wake: (() => void) | null = null
  private busy: Promise<unknown> = Promise.resolve()
  resends = 0

  readonly model: Model
  readonly size: { width: number; height: number }
  private readonly report: { id: number; length: number }

  private constructor(readonly device: HIDDevice) {
    this.model = modelFor(device.productId)!
    this.size = { width: this.model.width, height: this.model.height }
    this.report = outputReport(device)
    if (this.report.length < FRAME_LEN)
      throw new Error(`This keyboard's screen interface takes ${this.report.length}-byte reports, too short for the display commands.`)
    device.addEventListener("inputreport", this.onReport)
  }

  /** Open the keyboard: the one this site may already use, else through the browser's chooser.
   *  Null when the chooser is closed without a pick. */
  static async connect(): Promise<Keyboard | null> {
    const api = hid()
    if (!api) throw new Error("This browser cannot talk to USB devices. Use Chrome or Edge on a computer.")
    const known = (await api.getDevices()).find(isScreen)
    if (known) return Keyboard.open(known)
    const chosen = (await api.requestDevice({ filters: FILTERS })).find(isScreen)
    return chosen ? Keyboard.open(chosen) : null
  }

  private static async open(device: HIDDevice): Promise<Keyboard> {
    if (!device.opened) {
      try {
        await device.open()
      } catch {
        throw new Error(
          "The keyboard's screen is in use. Close the YUNZII web configurator and stop the b75lcd panel or daemon, then try again."
        )
      }
    }
    return new Keyboard(device)
  }

  /** The model's name, else the keyboard's own USB name. */
  get name() {
    return this.model.name ?? (this.device.productName || "YUNZII keyboard")
  }

  get usbId() {
    return usbId(this.device.vendorId, this.device.productId)
  }


  async close() {
    this.device.removeEventListener("inputreport", this.onReport)
    if (this.device.opened) await this.device.close()
  }

  private onReport = (e: Event) => {
    const { data } = e as HIDInputReportEvent
    this.replies.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    this.wake?.()
  }

  /** The single write path: every byte sent to the keyboard goes through here. */
  private async write(frame: Uint8Array) {
    checkOp(frame[0])
    if (frame.length > this.report.length) throw new Error("frame longer than one HID report")
    const report = new Uint8Array(this.report.length)
    report.set(frame)
    await this.device.sendReport(this.report.id, report)
  }

  private async echo(frame: Uint8Array): Promise<Uint8Array | null> {
    const deadline = performance.now() + ACK_TIMEOUT_MS
    for (;;) {
      while (this.replies.length) {
        const r = this.replies.shift()!
        if (r[0] === frame[0] && r[1] === frame[1] && r[2] === frame[2]) return r
      }
      const left = deadline - performance.now()
      if (left <= 0) return null
      await new Promise<void>((resolve) => {
        this.wake = resolve
        sleep(left).then(resolve)
      })
      this.wake = null
    }
  }

  private async xfer(step: Step) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      this.replies = []
      await this.write(step.frame)
      const reply = await this.echo(step.frame)
      if (reply) {
        if (reply[6] !== ACK_BUSY) return
        await sleep(250)
      }
      this.resends++
    }
    throw new Error(`The keyboard did not answer '${step.label}' after ${MAX_ATTEMPTS} tries. Unplug it, plug it back in and reconnect.`)
  }

  /** Send a sequence, one report at a time, with its pauses. Runs after any sequence already going. */
  run(steps: Step[], onProgress?: (done: number, total: number) => void): Promise<void> {
    const job = this.busy.then(async () => {
      for (let i = 0; i < steps.length; i++) {
        await this.xfer(steps[i])
        if (steps[i].settle) await sleep(steps[i].settle * 1000)
        if (onProgress && (i % 40 === 0 || i === steps.length - 1)) onProgress(i + 1, steps.length)
      }
    })
    this.busy = job.catch(() => undefined)
    return job
  }
}
