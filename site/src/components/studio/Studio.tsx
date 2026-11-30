import { useCallback, useEffect, useRef, useState } from "react"
import { cn } from "cn"
import { Progress } from "@/components/ui/progress"
import { Keyboard, onUnplug, webHidSupported } from "@/lib/b75/device"
import { ClockTool } from "./ClockTool"
import { GifTool } from "./GifTool"
import { PictureTool } from "./PictureTool"
import type { Send } from "./parts"

type Row = { id: number; at: string; text: string; ok: boolean; cost: string }
type Job = { doing: string; done: number; total: number }

// Flash written today, kept in this browser only.
const FLASH_KEY = "b75-studio-flash"
const today = () => new Date().toISOString().slice(0, 10)
function readFlash(): number {
  try {
    const v = JSON.parse(localStorage.getItem(FLASH_KEY) ?? "null")
    return v?.day === today() ? Number(v.kb) || 0 : 0
  } catch {
    return 0
  }
}
function addFlash(kb: number): number {
  const total = readFlash() + kb
  try {
    localStorage.setItem(FLASH_KEY, JSON.stringify({ day: today(), kb: total }))
  } catch {
    /* private window: the count lives for this visit only */
  }
  return total
}

const clock = () => new Date().toLocaleTimeString("en-GB", { hour12: false })
const secs = (ms: number) => (ms < 10_000 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)))

export default function Studio() {
  const [support, setSupport] = useState<boolean | null>(null)
  const [kb, setKb] = useState<Keyboard | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [job, setJob] = useState<Job | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [flashKb, setFlashKb] = useState(0)
  const nextId = useRef(0)
  const working = job !== null

  const note = useCallback((text: string, ok = true, cost = "") => {
    setRows((r) => [{ id: nextId.current++, at: clock(), text, ok, cost }, ...r].slice(0, 40))
  }, [])

  useEffect(() => {
    setSupport(webHidSupported())
    setFlashKb(readFlash())
  }, [])

  useEffect(() => {
    if (!kb) return
    return onUnplug((device) => {
      if (device !== kb.device) return
      setKb(null)
      note("Keyboard unplugged", false)
    })
  }, [kb, note])

  // Leaving mid-transfer cuts it short; ask first.
  useEffect(() => {
    if (!working) return
    const stay = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", stay)
    return () => window.removeEventListener("beforeunload", stay)
  }, [working])

  async function connect() {
    setConnecting(true)
    try {
      const k = await Keyboard.connect()
      if (k) {
        setKb(k)
        note(`Connected to ${k.name}`)
      }
    } catch (e) {
      note((e as Error).message, false)
    } finally {
      setConnecting(false)
    }
  }

  async function disconnect() {
    await kb?.close().catch(() => undefined)
    setKb(null)
    note("Disconnected")
  }

  const send: Send = async ({ doing, done: finished }, steps, written = 0) => {
    if (!kb || working) return false
    setJob({ doing, done: 0, total: steps.length })
    const t0 = performance.now()
    try {
      await kb.run(steps, (done, total) => setJob({ doing, done, total }))
      note(finished, true, `${steps.length.toLocaleString("en-US")} reports, ${secs(performance.now() - t0)} s${written ? `, ${written} KB flash` : ""}`)
      if (written) setFlashKb(addFlash(written))
      return true
    } catch (e) {
      note(`${doing} failed. ${(e as Error).message}`, false)
      return false
    } finally {
      setJob(null)
    }
  }

  const ready = Boolean(kb) && !working

  return (
    <>
      <div className={cn("studio-bar", kb && "is-on")} aria-live="polite">
        <div className="studio-bar__state">
          <span className="studio-dot" aria-hidden="true" />
          <div>
            <p className="studio-bar__name">{kb ? `${kb.name} connected` : "No keyboard connected"}</p>
            <p className="studio-bar__note">
              {support === false
                ? "This browser cannot reach USB devices. Open this page in Chrome or Edge on a computer."
                : kb
                  ? "USB ID 28E9:31C8, screen interface FF60. Stay on this page while something is sending."
                  : "Plug the keyboard in by cable. Close the YUNZII web configurator and stop b75lcd first, so only this tab writes to the screen."}
            </p>
          </div>
        </div>
        {kb ? (
          <button type="button" className="btn btn--quiet btn--sm" disabled={working} onClick={disconnect}>
            Disconnect
          </button>
        ) : (
          <button type="button" className="btn btn--primary" disabled={!support || connecting} onClick={connect}>
            {connecting ? "Connecting…" : "Connect keyboard"}
          </button>
        )}
        {job && (
          <div className="studio-bar__job">
            <div className="studio-bar__job-head">
              <span>{job.doing}</span>
              <span className="mono">
                {job.done.toLocaleString("en-US")} of {job.total.toLocaleString("en-US")}
              </span>
            </div>
            <Progress value={(job.done / Math.max(1, job.total)) * 100} aria-label="Sending progress" />
          </div>
        )}
      </div>

      <div className="studio-grid">
        <ClockTool ready={ready} send={send} />

        <section className="tool hue-green" aria-labelledby="log-h">
          <div className="tool__stage tool__stage--log">
            <div className="float logwin studio-log">
              <div className="win__bar">
                <span className="win__name">Sent from this tab</span>
                <span className="chip chip--orange">{flashKb.toLocaleString("en-US")} KB flash today</span>
              </div>
              {rows.length ? (
                <ol className="log">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <span className="log__t mono">{r.at}</span>
                      <span className={cn("chip log__kind", r.ok ? "chip--green" : "chip--pink")}>{r.ok ? "Done" : "Error"}</span>
                      <span className="log__msg">{r.text}</span>
                      <span className="log__cost">{r.cost}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="studio-log__empty">Nothing sent yet.</p>
              )}
            </div>
          </div>
          <div className="tool__body">
            <div>
              <h2 id="log-h" className="tool__title">
                Activity
              </h2>
              <p className="tool__desc">What this tab sent, newest first. The flash count is kept in this browser and starts again each day.</p>
            </div>
          </div>
        </section>

        <PictureTool ready={ready} send={send} />
        <GifTool ready={ready} send={send} />
      </div>
    </>
  )
}
