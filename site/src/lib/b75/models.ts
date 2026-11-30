// YUNZII keyboards with a screen. The USB IDs and screen sizes are the ones YUNZII's own web
// app knows, as collected by snokatt/yunlcd. All of them take the same display commands; only
// the B75 PRO MAX has been tried with this page.

export type Status = "tested" | "confirmed" | "untested"

export type Model = {
  pid: number
  /** The name when it is known; otherwise the keyboard's own USB name is shown. */
  name: string | null
  width: number
  height: number
  status: Status
}

export const VENDOR_IDS = [0x28e9, 0x379a]

export const MODELS: Model[] = [
  { pid: 0x31c8, name: "YUNZII B75 PRO MAX", width: 160, height: 96, status: "tested" },
  { pid: 0x30af, name: "YUNZII AL80", width: 96, height: 160, status: "confirmed" },
  { pid: 0x3101, name: null, width: 160, height: 96, status: "untested" },
  { pid: 0x31aa, name: null, width: 160, height: 96, status: "untested" },
  { pid: 0x3191, name: null, width: 160, height: 80, status: "untested" },
  { pid: 0x0920, name: null, width: 128, height: 128, status: "untested" },
  { pid: 0x3192, name: null, width: 128, height: 128, status: "untested" },
  { pid: 0x31bc, name: null, width: 128, height: 128, status: "untested" },
  { pid: 0x31cd, name: null, width: 128, height: 128, status: "untested" },
  { pid: 0x31b4, name: null, width: 240, height: 135, status: "untested" },
  { pid: 0x31cf, name: null, width: 240, height: 135, status: "untested" },
]

export const modelFor = (pid: number) => MODELS.find((m) => m.pid === pid)

export const usbId = (vid: number, pid: number) => `${vid.toString(16).toUpperCase().padStart(4, "0")}:${pid.toString(16).toUpperCase().padStart(4, "0")}`
