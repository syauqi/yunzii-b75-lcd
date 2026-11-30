import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BellRingIcon,
  PauseIcon,
  PlayIcon,
} from "lucide-react"
import { LcdCard } from "@/components/LcdCard"
import { cardById, type CardId } from "@/data/site"
import "./keyboard-demo.css"

// The hero picture: the keyboard's top-right corner, drawn in CSS, inside a
// small app window, running the same rules as the daemon. The deck rotates on its own; the
// Ctrl+Alt+arrow keys (on the page or on a real keyboard) flip, pin and
// switch pages; an interrupt card cuts in ahead of everything but a pin.
// Card changes are instant, as they are on the device.

const ROTATION: CardId[] = ["weather", "crypto", "prayer", "football", "daily"]
const DECK: CardId[] = ["music", ...ROTATION, "game"]
const INTERRUPTS: CardId[] = ["whatsapp", "claude", "alert"]
const PAGES = ["pictures", "gif", "clock"] as const

const ROTATE_MS = 3600
const INTERRUPT_MS = 5000
const RESUME_MS = 12000

type Mode = "rotation" | "picked" | "pinned"

// Keycaps around the screen and knob, in cqw from the case's top-right
// corner. Key legends are generic; the geometry is not measured.
const U = 30
const KEYS: { top: number; right: number; width: number; label?: string }[] = [
  { top: 3.5, right: 93, width: U },
  { top: 35.5, right: 3, width: U, label: "Del" },
  { top: 35.5, right: 35, width: 56, label: "Backspace" },
  { top: 35.5, right: 93, width: U },
  { top: 67.5, right: 3, width: U, label: "PgUp" },
  { top: 67.5, right: 35, width: 46, label: "\\" },
  { top: 67.5, right: 83, width: U },
]
type Page = (typeof PAGES)[number]

function Clock() {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    setNow(new Date())
    const id = window.setInterval(() => setNow(new Date()), 10000)
    return () => window.clearInterval(id)
  }, [])
  const hh = now ? String(now.getHours()).padStart(2, "0") : "12"
  const mm = now ? String(now.getMinutes()).padStart(2, "0") : "00"
  return (
    <div className="kb__own">
      <b>
        {hh}:{mm}
      </b>
      <span>The keyboard's clock</span>
    </div>
  )
}

type Props = {
  /** The card on screen at first paint. */
  start?: CardId
}

export default function KeyboardDemo({ start = "weather" }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(Math.max(0, DECK.indexOf(start)))
  const [mode, setMode] = useState<Mode>("rotation")
  const [page, setPage] = useState<Page>("pictures")
  const [interrupt, setInterrupt] = useState<CardId | null>(null)
  const [paused, setPaused] = useState(false)
  const [down, setDown] = useState<number | null>(null)
  const [turn, setTurn] = useState(0)
  const [inView, setInView] = useState(true)
  const [said, setSaid] = useState("")
  const state = useRef({ index: Math.max(0, DECK.indexOf(start)), mode: "rotation" as Mode, page: "pictures" as Page })
  state.current = { index, mode, page }
  const nextInterrupt = useRef(0)
  const interruptTimer = useRef<number | undefined>(undefined)
  const resumeTimer = useRef<number | undefined>(undefined)

  // Rest under reduced motion: nothing turns until the visitor asks.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPaused(true)
  }, [])

  useEffect(() => {
    const el = root.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.2 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(
    () => () => {
      window.clearTimeout(interruptTimer.current)
      window.clearTimeout(resumeTimer.current)
    },
    [],
  )

  // Rotation: only the rotation cards, only while nothing outranks it.
  const rotating = mode === "rotation" && page === "pictures" && !interrupt && !paused && inView
  useEffect(() => {
    if (!rotating) return
    const id = window.setInterval(() => {
      setIndex((i) => {
        const at = ROTATION.indexOf(DECK[i])
        return DECK.indexOf(ROTATION[(at + 1) % ROTATION.length])
      })
    }, ROTATE_MS)
    return () => window.clearInterval(id)
  }, [rotating])

  const resumeLater = useCallback(() => {
    window.clearTimeout(resumeTimer.current)
    resumeTimer.current = window.setTimeout(() => setMode((m) => (m === "picked" ? "rotation" : m)), RESUME_MS)
  }, [])

  const show = useCallback(
    (next: number) => {
      setPage("pictures")
      setMode((m) => (m === "pinned" ? m : "picked"))
      setIndex(next)
      setSaid(`${cardById[DECK[next]].name} card`)
      if (state.current.mode !== "pinned") resumeLater()
    },
    [resumeLater],
  )

  const step = useCallback((by: number) => show((state.current.index + by + DECK.length) % DECK.length), [show])

  const pin = useCallback(() => {
    const next: Mode = state.current.mode === "pinned" ? "picked" : "pinned"
    setPage("pictures")
    setMode(next)
    setSaid(next === "pinned" ? "Card pinned" : "Card unpinned")
    if (next === "picked") resumeLater()
    else window.clearTimeout(resumeTimer.current)
  }, [resumeLater])

  const flipPage = useCallback(() => {
    const next = PAGES[(PAGES.indexOf(state.current.page) + 1) % PAGES.length]
    setPage(next)
    setSaid(next === "pictures" ? "Pictures" : next === "gif" ? "The keyboard's GIF page" : "The keyboard's clock")
  }, [])

  const cutIn = useCallback(() => {
    const card = INTERRUPTS[nextInterrupt.current % INTERRUPTS.length]
    nextInterrupt.current += 1
    setPage("pictures")
    setInterrupt(card)
    setSaid(`${cardById[card].name} card cuts in`)
    window.clearTimeout(interruptTimer.current)
    interruptTimer.current = window.setTimeout(() => setInterrupt(null), INTERRUPT_MS)
  }, [])

  // The real hotkeys work too while the picture is on screen.
  useEffect(() => {
    if (!inView) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.altKey) return
      if (e.key === "ArrowRight") step(1)
      else if (e.key === "ArrowLeft") step(-1)
      else if (e.key === "ArrowDown") pin()
      else if (e.key === "ArrowUp") flipPage()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [inView, step, pin, flipPage])

  const pinned = mode === "pinned"
  const cut = !pinned && interrupt !== null
  const shown: CardId = cut ? interrupt : DECK[index]
  const card = cardById[shown]

  let why = "Rotating, every 30 s on the keyboard"
  if (page === "gif") why = "The keyboard's own GIF page"
  else if (page === "clock") why = "The keyboard's own clock"
  else if (pinned) why = interrupt ? "Pinned, the alert waits" : "Pinned, nothing replaces it"
  else if (cut) why = "Cut in ahead of the deck"
  else if (mode === "picked") why = "Picked with a hotkey"
  else if (paused) why = "Rotation paused"

  const title = page === "pictures" ? card.name : page === "gif" ? "GIF page" : "Clock"

  return (
    <div ref={root} className="dev float">
      <div className="dev__head">
        <span className="dev__name">B75 PRO MAX screen</span>
        <span className="dev__meta mono">160 × 96</span>
        <span className="chip chip--sky">Demo</span>
      </div>

      <div className="kb" style={{ "--glow": card.c3 } as CSSProperties}>
        <div className="kb__case">
          {/* Keycaps press under the pointer; they are part of the drawing. */}
          {KEYS.map((k, i) => (
            <div
              key={i}
              className="kb__key"
              data-down={down === i}
              style={{ top: `${k.top}cqw`, right: `${k.right}cqw`, width: `${k.width}cqw` }}
              aria-hidden="true"
              onPointerDown={() => setDown(i)}
              onPointerUp={() => setDown(null)}
              onPointerLeave={() => setDown((d) => (d === i ? null : d))}
            >
              {k.label && <span>{k.label}</span>}
            </div>
          ))}
          <div className="kb__screen">
            <div
              className="kb__glass"
              role="img"
              aria-label={`The keyboard's screen shows: ${page === "pictures" ? card.alt : title}.`}
            >
              {page === "pictures" ? (
                <LcdCard card={shown} described={false} />
              ) : page === "gif" ? (
                <div className="kb__own">
                  <b>GIF</b>
                  <span>Your own animation, stored on the keyboard</span>
                </div>
              ) : (
                <Clock />
              )}
            </div>
            <button type="button" className="kb__hit" onClick={() => step(1)} aria-label="Show the next stored card" />
          </div>
          <button
            type="button"
            className="kb__knob"
            onClick={() => {
              setTurn((t) => t + 30)
              step(1)
            }}
            aria-label="Turn the knob: next stored card (demo)"
          >
            <span className="kb__knob-cap" style={{ "--turn": `${turn}deg` } as CSSProperties} />
          </button>
        </div>
      </div>

      <div className="dev__status">
        <span className="dev__title">{title}</span>
        <span className="dev__why">{why}</span>
        {pinned && <span className="chip chip--orange">Pinned</span>}
        {cut && <span className="chip chip--pink">Interrupt</span>}
      </div>

      <div className="dev__bar" role="group" aria-label="Hotkeys: try the deck">
        <div className="dev__keys">
          <kbd>Ctrl</kbd>
          <kbd>Alt</kbd>
          <button type="button" className="key" onClick={() => step(-1)} aria-label="Ctrl Alt Left: previous card">
            <ArrowLeftIcon aria-hidden="true" />
          </button>
          <button type="button" className="key" onClick={pin} aria-pressed={pinned} aria-label="Ctrl Alt Down: pin the card">
            <ArrowDownIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            className="key"
            onClick={flipPage}
            aria-label="Ctrl Alt Up: switch between pictures, the GIF page and the clock"
          >
            <ArrowUpIcon aria-hidden="true" />
          </button>
          <button type="button" className="key" onClick={() => step(1)} aria-label="Ctrl Alt Right: next card">
            <ArrowRightIcon aria-hidden="true" />
          </button>
        </div>
        <div className="dev__actions">
          <button type="button" className="btn btn--quiet btn--sm" onClick={cutIn}>
            <BellRingIcon aria-hidden="true" />
            Send an alert
          </button>
          <button
            type="button"
            className="btn btn--quiet btn--sm dev__pause"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Play the rotation" : "Pause the rotation"}
          >
            {paused ? <PlayIcon aria-hidden="true" /> : <PauseIcon aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className="dev__deck">
        <p className="dev__label">
          Stored on the keyboard <span>{DECK.length} slots</span>
        </p>
        <div className="dev__slots">
          {DECK.map((id, i) => (
            <button
              key={id}
              type="button"
              className="dev__slot screen screen--sm"
              data-on={page === "pictures" && !cut && i === index}
              aria-label={`Show the ${cardById[id].name} card`}
              onClick={() => show(i)}
            >
              <LcdCard card={id} described={false} />
            </button>
          ))}
        </div>
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </div>
  )
}
