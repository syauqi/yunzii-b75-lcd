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
import { Button } from "@/components/ui/button"
import { cardById, type CardId } from "@/data/site"
import "./keyboard-demo.css"

// The hero: the keyboard's top-right corner, drawn in CSS, with the screen
// running the same rules as the daemon. The deck rotates on its own; the
// Ctrl+Alt+arrow keycaps (on the page or on a real keyboard) flip, pin and
// switch pages; an interrupt card cuts in ahead of everything but a pin.
// Card changes are instant, as they are on the device.

const ROTATION: CardId[] = ["weather", "crypto", "prayer", "football", "daily"]
const DECK: CardId[] = [...ROTATION, "music", "game"]
const INTERRUPTS: CardId[] = ["whatsapp", "claude", "alert"]
const PAGES = ["pictures", "gif", "clock"] as const

const ROTATE_MS = 3600
const INTERRUPT_MS = 5000
const RESUME_MS = 12000

type Mode = "rotation" | "picked" | "pinned"
type Page = (typeof PAGES)[number]

type KeyDef = { row: number; right: number; width: number; label?: string }

// Offsets from the case's right edge, in cqw of the picture's width.
const KEYS: KeyDef[] = [
  { row: 0, right: 88.5, width: 30 },
  { row: 1, right: 3.5, width: 30, label: "Del" },
  { row: 1, right: 35.5, width: 51, label: "Backspace" },
  { row: 1, right: 88.5, width: 30 },
  { row: 2, right: 3.5, width: 30, label: "PgUp" },
  { row: 2, right: 35.5, width: 46, label: "\\" },
  { row: 2, right: 83.5, width: 30 },
  { row: 3, right: 3.5, width: 30 },
  { row: 3, right: 35.5, width: 69.5 },
  { row: 3, right: 107, width: 30 },
]

export default function KeyboardDemo() {
  const root = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const [mode, setMode] = useState<Mode>("rotation")
  const [page, setPage] = useState<Page>("pictures")
  const [interrupt, setInterrupt] = useState<CardId | null>(null)
  const [paused, setPaused] = useState(false)
  const [inView, setInView] = useState(true)
  const [said, setSaid] = useState("")
  const state = useRef({ index: 0, mode: "rotation" as Mode, page: "pictures" as Page })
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
      setIndex((i) => (ROTATION.includes(DECK[i]) ? (i + 1) % ROTATION.length : 0))
    }, ROTATE_MS)
    return () => window.clearInterval(id)
  }, [rotating])

  const resumeLater = useCallback(() => {
    window.clearTimeout(resumeTimer.current)
    resumeTimer.current = window.setTimeout(() => setMode((m) => (m === "picked" ? "rotation" : m)), RESUME_MS)
  }, [])

  const step = useCallback(
    (by: number) => {
      const next = (state.current.index + by + DECK.length) % DECK.length
      setPage("pictures")
      setMode("picked")
      setIndex(next)
      setSaid(`${cardById[DECK[next]].name} card, picked with a hotkey`)
      resumeLater()
    },
    [resumeLater],
  )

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
  const shown: CardId = pinned || !interrupt ? DECK[index] : interrupt
  const card = cardById[shown]

  let why = "Rotating. Every 30 s on the keyboard."
  if (page === "gif") why = "The keyboard's own GIF page."
  else if (page === "clock") why = "The keyboard's own clock."
  else if (pinned) why = interrupt ? "Pinned. The alert waits." : "Pinned. Nothing replaces it."
  else if (interrupt) why = "Cut in ahead of the deck."
  else if (mode === "picked") why = "Picked with a hotkey."
  else if (paused) why = "Rotation paused."

  const title = page === "pictures" ? card.name : page === "gif" ? "GIF page" : "Clock"

  return (
    <div
      ref={root}
      className="kbd ui ui-kbd tw"
      style={{ "--glow": card.c3 } as CSSProperties}
      data-page={page}
    >
      <div className="kbd__shot" role="img" aria-label={`The keyboard's top-right corner. Its screen shows: ${page === "pictures" ? card.alt : title}.`}>
        <div className="kbd__case">
          {KEYS.map((k, i) => (
            <div
              key={i}
              className="kbd__key"
              style={{ top: `${3.5 + k.row * 32}cqw`, right: `${k.right}cqw`, width: `${k.width}cqw` }}
            >
              {k.label && <span>{k.label}</span>}
            </div>
          ))}
          <div className="kbd__screen">
            <div className="kbd__glass">
              {page === "pictures" ? (
                <LcdCard card={shown} described={false} />
              ) : (
                <div className="kbd__own">{title}</div>
              )}
            </div>
          </div>
          <div className="kbd__knob">
            <div className="kbd__knob-cap" />
          </div>
        </div>
      </div>

      <div className="kbd__panel" role="group" aria-label="Hotkeys: try the deck">
        <div className="kbd__status">
          <span className="kbd__title">{title}</span>
          <span className="kbd__why">{why}</span>
        </div>
        <div className="kbd__keys">
          <kbd className="kbd__cap kbd__cap--mod">Ctrl</kbd>
          <kbd className="kbd__cap kbd__cap--mod">Alt</kbd>
          <button type="button" className="kbd__cap" onClick={() => step(-1)} aria-label="Ctrl Alt Left: previous card">
            <ArrowLeftIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            className="kbd__cap"
            onClick={pin}
            aria-pressed={pinned}
            aria-label="Ctrl Alt Down: pin the card"
          >
            <ArrowDownIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            className="kbd__cap"
            onClick={flipPage}
            aria-label="Ctrl Alt Up: switch between pictures, the GIF page and the clock"
          >
            <ArrowUpIcon aria-hidden="true" />
          </button>
          <button type="button" className="kbd__cap" onClick={() => step(1)} aria-label="Ctrl Alt Right: next card">
            <ArrowRightIcon aria-hidden="true" />
          </button>
        </div>
        <div className="kbd__actions">
          <Button variant="secondary" size="sm" className="kbd__action" onClick={cutIn}>
            <BellRingIcon data-icon="inline-start" aria-hidden="true" />
            Send an alert
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="kbd__action kbd__action--icon"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Play the rotation" : "Pause the rotation"}
          >
            {paused ? <PlayIcon aria-hidden="true" /> : <PauseIcon aria-hidden="true" />}
          </Button>
        </div>
        <span className="kbd__sr" role="status" aria-live="polite">
          {said}
        </span>
      </div>
    </div>
  )
}
