import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"

// The daemon's log, running. Every few seconds the next event arrives at the
// foot and the oldest scrolls away; uploads add to the day's count. The
// messages are the daemon's own; the times, order and counts are an example.
// Paused off screen and under reduced motion, where it rests on the first
// six lines.

type Kind = "upload" | "toggle" | "hotkey" | "clock"
type Line = { id: number; t: string; kind: Kind; msg: string; cost: string }
type Event = { dt: number; kind: Kind; msg: string; upload?: boolean }

const chip = { upload: "orange", toggle: "sky", hotkey: "violet", clock: "gray" } as const
const label = { upload: "Upload", toggle: "Toggle", hotkey: "Hotkey", clock: "Clock" } as const

const START = 9 * 3600
const FIRST: Event[] = [
  { dt: 0, kind: "clock", msg: "clock synced" },
  { dt: 2, kind: "upload", msg: "uploaded weather card in 1.4s", upload: true },
  { dt: 30, kind: "toggle", msg: "switched to crypto" },
  { dt: 30, kind: "toggle", msg: "switched to prayer" },
  { dt: 12, kind: "upload", msg: "uploaded whatsapp card in 1.5s", upload: true },
  { dt: 6, kind: "hotkey", msg: "hotkey next: football" },
]
// What follows, in a loop: the rotation runs on, a song starts, the hour's
// weather changes.
const MORE: Event[] = [
  { dt: 600, kind: "toggle", msg: "switched to daily" },
  { dt: 30, kind: "toggle", msg: "switched to weather" },
  { dt: 25, kind: "upload", msg: "uploaded music card in 1.5s", upload: true },
  { dt: 214, kind: "toggle", msg: "switched to crypto" },
  { dt: 30, kind: "toggle", msg: "switched to prayer" },
  { dt: 4, kind: "hotkey", msg: "hotkey previous: crypto" },
  { dt: 1500, kind: "upload", msg: "uploaded weather card in 1.4s", upload: true },
  { dt: 30, kind: "toggle", msg: "switched to football" },
]

const STEP_MS = 2600
const VISIBLE = 6

const clock = (s: number) =>
  [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, "0")).join(":")

function build(events: Event[], from: { at: number; uploads: number; id: number }) {
  let { at, uploads, id } = from
  const lines = events.map((e) => {
    at += e.dt
    if (e.upload) uploads += 1
    id += 1
    return { id, t: clock(at), kind: e.kind, msg: e.msg, cost: e.upload ? `${uploads}/200 today` : e.kind === "clock" ? "no picture" : "no upload" }
  })
  return { lines, at, uploads, id }
}

const first = build(FIRST, { at: START, uploads: 0, id: 0 })

export default function HowLog() {
  const [lines, setLines] = useState<Line[]>(first.lines)
  const [uploads, setUploads] = useState(first.uploads)
  const [newest, setNewest] = useState<number | null>(null)
  const state = useRef({ at: first.at, uploads: first.uploads, id: first.id, next: 0 })
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const shift = useRef(0)

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const el = root.current
    if (!el) return
    let timer: number | undefined
    const tick = () => {
      const s = state.current
      const event = MORE[s.next % MORE.length]
      s.next += 1
      const made = build([event], s)
      Object.assign(s, { at: made.at, uploads: made.uploads, id: made.id })
      shift.current = (list.current?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
      setLines((ls) => [...ls, ...made.lines].slice(-VISIBLE))
      setUploads(made.uploads)
      setNewest(made.id)
    }
    const io = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer)
      if (entry.isIntersecting) timer = window.setInterval(tick, STEP_MS)
    }, { threshold: 0.35 })
    io.observe(el)
    return () => {
      io.disconnect()
      window.clearInterval(timer)
    }
  }, [])

  // The list keeps its place for one frame, then slides up by the row that
  // left, so the rows move instead of jumping.
  useLayoutEffect(() => {
    const ol = list.current
    if (!ol || !shift.current) return
    ol.style.transition = "none"
    ol.style.transform = `translateY(${shift.current}px)`
    ol.getBoundingClientRect()
    ol.style.transition = "transform 520ms cubic-bezier(0.23, 1, 0.32, 1)"
    ol.style.transform = ""
    shift.current = 0
  }, [lines])

  return (
    <div ref={root} className="float logwin">
      <div className="win__bar">
        <span className="win__lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="win__name mono">b75lcd daemon --verbose</span>
        <span className="chip chip--gray">Example</span>
      </div>
      <div className="log__view">
        <ol ref={list} className="log" aria-label="An example of the daemon's log">
          {lines.map((line, i) => (
            <li key={line.id} className={line.id === newest ? "is-new" : undefined} style={{ "--i": i } as CSSProperties}>
              <span className="log__t mono">{line.t}</span>
              <span className={`chip chip--${chip[line.kind]} log__kind`}>{label[line.kind]}</span>
              <span className="log__msg mono">{line.msg}</span>
              <span className={line.kind === "upload" ? "log__cost is-up" : "log__cost"}>{line.cost}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="log__foot">
        <span>Uploads today</span>
        <span className="meter" aria-hidden="true">
          <i style={{ "--v": uploads / 200 } as CSSProperties} />
        </span>
        <span className="mono">{uploads} / 200</span>
      </div>
    </div>
  )
}
