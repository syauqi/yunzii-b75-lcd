import { useEffect, useState } from "react"
import { txPage, txTime, type Page } from "@/lib/b75/protocol"
import type { Send } from "./parts"

const pages: { id: Page; label: string }[] = [
  { id: "home", label: "Clock" },
  { id: "picture", label: "Picture" },
  { id: "gif", label: "GIF" },
]

const pad = (n: number) => String(n).padStart(2, "0")

export function ClockTool({ ready, send }: { ready: boolean; send: Send }) {
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    setNow(new Date())
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  return (
    <section className="tool hue-sky" aria-labelledby="clock-h">
      <div className="tool__stage">
        <div className="float clock-card">
          <span className="clock-card__label">This computer</span>
          <b className="mono">{now ? `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}` : "--:--:--"}</b>
          <span>{now ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : " "}</span>
        </div>
      </div>
      <div className="tool__body">
        <div>
          <h2 id="clock-h" className="tool__title">
            Clock and pages
          </h2>
          <p className="tool__desc">Set the keyboard's clock to this computer's time, or switch the screen's page. Neither writes to flash.</p>
        </div>
        <div className="tool__field">
          <span className="tool__label">Show</span>
          <div className="seg">
            {pages.map((p) => (
              <button key={p.id} type="button" className="btn btn--quiet btn--sm" disabled={!ready} onClick={() => send({ doing: `Switching to the ${p.label.toLowerCase()} page`, done: `Switched to the ${p.label.toLowerCase()} page` }, txPage(p.id))}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="tool__actions">
          <button type="button" className="btn btn--primary btn--sm" disabled={!ready} onClick={() => send({ doing: "Setting the clock", done: "Clock set to this computer's time" }, txTime(new Date()))}>
            Sync the clock
          </button>
        </div>
      </div>
    </section>
  )
}
