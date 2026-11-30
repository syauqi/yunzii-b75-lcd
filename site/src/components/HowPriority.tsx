import { useEffect, useRef, useState } from "react"
import { cardById, type CardId } from "@/data/site"

// Who gets the screen, played out. Each step has a cause shown under the
// layers: a message arrives, it ends, the song stops, a new message comes.
// The ring moves to the layer that wins. Paused off screen and under reduced
// motion, where it rests on the first step.

type Layer = { name: string; keys?: string; hue: Partial<Record<CardId, string>> }

const LAYERS: Layer[] = [
  { name: "A pinned card", keys: "Ctrl Alt ↓", hue: {} },
  { name: "Interrupts", hue: { whatsapp: "green" } },
  { name: "A card picked with a hotkey", keys: "Ctrl Alt ← →", hue: {} },
  { name: "Music or a game", hue: { music: "green" } },
  { name: "Rotation, every 30 s", hue: { weather: "sky", crypto: "orange", prayer: "green" } },
]

// Which cards each layer holds at each step.
const STEPS: { cause: string; cards: CardId[][] }[] = [
  { cause: "A WhatsApp message arrives", cards: [[], ["whatsapp"], [], ["music"], ["weather", "crypto", "prayer"]] },
  { cause: "The message card ends after 5 minutes", cards: [[], [], [], ["music"], ["weather", "crypto", "prayer"]] },
  { cause: "The song stops", cards: [[], [], [], [], ["weather", "crypto", "prayer"]] },
  { cause: "A song starts", cards: [[], [], [], ["music"], ["weather", "crypto", "prayer"]] },
]

const STEP_MS = 3000

export default function HowPriority() {
  const [step, setStep] = useState(0)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const el = root.current
    if (!el) return
    let timer: number | undefined
    const io = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer)
      if (entry.isIntersecting) timer = window.setInterval(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS)
    }, { threshold: 0.35 })
    io.observe(el)
    return () => {
      io.disconnect()
      window.clearInterval(timer)
    }
  }, [])

  const now = STEPS[step]
  const winner = now.cards.findIndex((c) => c.length > 0)

  return (
    <div ref={root} className="float">
      <ol className="stack">
        {LAYERS.map((layer, i) => {
          const cards = now.cards[i]
          const state = i === winner ? "on" : cards.length ? "waiting" : "empty"
          return (
            <li key={layer.name} data-state={state}>
              <span className="stack__n">{i + 1}</span>
              <span className="stack__body">
                <span className="stack__name">{layer.name}</span>
                <span className="stack__chips">
                  {layer.keys && <span className="chip chip--gray">{layer.keys}</span>}
                  {(Object.keys(layer.hue) as CardId[]).map((card) => (
                    <span key={card} className={`chip chip--${layer.hue[card]} stack__chip`} data-in={cards.includes(card)}>
                      {cardById[card].name}
                    </span>
                  ))}
                </span>
              </span>
              <span className="stack__state">{state === "on" ? "On screen" : state === "waiting" ? "Waiting" : "Empty"}</span>
            </li>
          )
        })}
      </ol>
      <p className="stack__cause">
        <span key={step}>{now.cause}</span>
      </p>
    </div>
  )
}
