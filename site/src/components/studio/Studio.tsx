import { useCallback, useEffect, useRef, useState } from "react"
import { cn } from "cn"
import { Progress } from "@/components/ui/progress"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Keyboard, onUnplug, webHidSupported } from "@/lib/b75/device"
import { txPage, txTime, type Page } from "@/lib/b75/protocol"
import { GifPanel } from "./GifPanel"
import { ImagePanel, TextPanel, type Picked } from "./PicturePanels"
import { Lcd, type PanelProps, type Preview, type Send } from "./parts"

type Row = { id: number; at: string; text: string; ok: boolean; cost: string }
type Job = { doing: string; done: number; total: number }
type Status = { text: string; tone: "ok" | "err" } | null
type Tab = "picture" | "text" | "gif"

const MAX_FILE = 15 * 1024 * 1024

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

const pad = (n: number) => String(n).padStart(2, "0")
const clock = () => new Date().toLocaleTimeString("en-GB", { hour12: false })
const secs = (ms: number) => (ms < 10_000 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)))

const pages: { id: Page; label: string }[] = [
  { id: "home", label: "Clock" },
  { id: "picture", label: "Picture" },
  { id: "gif", label: "GIF" },
]

const tabs: { id: Tab; label: string; caption: string }[] = [
  { id: "picture", label: "Picture", caption: "Goes to the picture page" },
  { id: "text", label: "Text card", caption: "Goes to the picture page" },
  { id: "gif", label: "Animation", caption: "Goes to the GIF page" },
]

export default function Studio() {
  const [support, setSupport] = useState<boolean | null>(null)
  const [kb, setKb] = useState<Keyboard | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [job, setJob] = useState<Job | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [flashKb, setFlashKb] = useState(0)
  const [now, setNow] = useState<Date | null>(null)
  const [tab, setTab] = useState<Tab>("picture")
  const [preview, setPreview] = useState<Preview>({})
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [pictureName, setPictureName] = useState("")
  const [pictureError, setPictureError] = useState("")
  const nextId = useRef(0)
  const sending = job !== null
  const connected = kb !== null
  const ready = connected && !sending

  const note = useCallback((text: string, ok = true, cost = "") => {
    setRows((r) => [{ id: nextId.current++, at: clock(), text, ok, cost }, ...r].slice(0, 40))
  }, [])

  useEffect(() => {
    setSupport(webHidSupported())
    setFlashKb(readFlash())
    setNow(new Date())
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (!kb) return
    return onUnplug((device) => {
      if (device !== kb.device) return
      setKb(null)
      setStatus({ text: "The keyboard was unplugged. Plug it back in and connect again.", tone: "err" })
      note("Keyboard unplugged", false)
    })
  }, [kb, note])

  // Leaving mid-transfer cuts it short; ask first.
  useEffect(() => {
    if (!sending) return
    const stay = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", stay)
    return () => window.removeEventListener("beforeunload", stay)
  }, [sending])

  async function connect() {
    setConnecting(true)
    setStatus(null)
    try {
      const k = await Keyboard.connect()
      if (k) {
        setKb(k)
        note(`Connected to ${k.name}`)
      }
    } catch (e) {
      setStatus({ text: (e as Error).message, tone: "err" })
      note((e as Error).message, false)
    } finally {
      setConnecting(false)
    }
  }

  async function disconnect() {
    await kb?.close().catch(() => undefined)
    setKb(null)
    setStatus(null)
    note("Disconnected")
  }

  const send: Send = async ({ doing, done: finished }, steps, written = 0) => {
    if (!kb || sending) return false
    setJob({ doing, done: 0, total: steps.length })
    setStatus(null)
    const t0 = performance.now()
    try {
      await kb.run(steps, (done, total) => setJob({ doing, done, total }))
      const took = secs(performance.now() - t0)
      note(finished, true, `${steps.length.toLocaleString("en-US")} reports, ${took} s${written ? `, ${written} KB flash` : ""}`)
      setStatus({ text: `${finished} in ${took} s.`, tone: "ok" })
      if (written) setFlashKb(addFlash(written))
      return true
    } catch (e) {
      const text = `${doing} failed. ${(e as Error).message}`
      note(text, false)
      setStatus({ text, tone: "err" })
      return false
    } finally {
      setJob(null)
    }
  }

  async function choosePicture(file: File) {
    setPictureError("")
    if (file.size > MAX_FILE) return setPictureError("That file is larger than 15 MB.")
    try {
      const bmp = await createImageBitmap(file)
      setBitmap((old) => {
        old?.close()
        return bmp
      })
      setPictureName(file.name)
    } catch {
      setPictureError("That file could not be read as a picture.")
    }
  }

  const picked: Picked = { bitmap, name: pictureName, error: pictureError, choose: choosePicture }
  const onPreview = useCallback((p: Preview) => setPreview(p), [])
  const panel = (id: Tab): PanelProps => ({ active: tab === id, onPreview, connected, ready, sending, send })
  const hasPreview = Boolean(preview.image || preview.frames?.length)

  const idleNote =
    support === false
      ? "This browser cannot reach USB devices. Open this page in Chrome or Edge on a computer."
      : sending
        ? "Sending. Keep this tab open and the keyboard plugged in until it finishes."
        : connected
          ? "Ready. Pick what to show below, or switch the keyboard's page."
        : "Plug the keyboard in by cable. Close the YUNZII web configurator and stop b75lcd first, so only this tab writes to the screen."

  return (
    <>
      <div className={cn("studio-bar", connected && "is-on")}>
        <div className="studio-bar__state" aria-live="polite">
          <span className="studio-dot" aria-hidden="true" />
          <div>
            <p className="studio-bar__name">{kb ? `${kb.name} connected` : "No keyboard connected"}</p>
            <p className={cn("studio-bar__note", status?.tone === "err" && "is-err", status?.tone === "ok" && "is-ok")}>{status?.text ?? idleNote}</p>
          </div>
        </div>
        <div className="studio-bar__actions">
          {connected ? (
            <>
              <button type="button" className="btn btn--quiet btn--sm" disabled={!ready} onClick={() => send({ doing: "Setting the clock", done: "Clock set" }, txTime(new Date()))}>
                Set clock to <span className="mono">{now ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "--:--"}</span>
              </button>
              <div className="seg" role="group" aria-label="Show a page on the keyboard">
                <span className="seg__label">Show</span>
                {pages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="seg__btn"
                    disabled={!ready}
                    onClick={() => send({ doing: `Switching to the ${p.label.toLowerCase()} page`, done: `Switched to the ${p.label.toLowerCase()} page` }, txPage(p.id))}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button type="button" className="btn btn--quiet btn--sm" disabled={sending} onClick={disconnect}>
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--primary" disabled={!support || connecting} onClick={connect}>
              {connecting ? "Connecting…" : "Connect keyboard"}
            </button>
          )}
        </div>
        {job && (
          <div className="studio-bar__job">
            <div className="studio-bar__job-head">
              <span>{job.doing}</span>
              <span className="mono">
                {Math.round((job.done / Math.max(1, job.total)) * 100)}%, {job.done.toLocaleString("en-US")} of {job.total.toLocaleString("en-US")} reports
              </span>
            </div>
            <Progress value={(job.done / Math.max(1, job.total)) * 100} aria-label="Sending progress" />
          </div>
        )}
      </div>

      <section className="tool editor" aria-labelledby="editor-h">
        <h2 id="editor-h" className="sr-only">
          Make something for the screen
        </h2>
        <div className="editor__stage">
          <div className="editor__screen">
            <Lcd
              image={preview.image}
              frames={preview.frames}
              fps={preview.fps}
              label={hasPreview ? "The preview, as the keyboard's screen will show it" : "Empty screen"}
            />
            <p className="editor__caption">
              {hasPreview ? (
                <>
                  <span>{tabs.find((t) => t.id === tab)?.caption}</span>
                  <span className="mono">160 × 96, colours as the screen shows them</span>
                </>
              ) : (
                <span>{tab === "gif" ? "Choose an animation to see it here." : "Choose a picture to see it here."}</span>
              )}
            </p>
          </div>
        </div>
        <div className="editor__side">
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            <TabsList className="w-full">
              {tabs.map((t) => (
                <TabsTrigger key={t.id} value={t.id}>
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="editor__panel" hidden={tab !== "picture"}>
            <ImagePanel {...panel("picture")} picked={picked} />
          </div>
          <div className="editor__panel" hidden={tab !== "text"}>
            <TextPanel {...panel("text")} picked={picked} />
          </div>
          <div className="editor__panel" hidden={tab !== "gif"}>
            <GifPanel {...panel("gif")} />
          </div>
        </div>
      </section>

      <section className="tool hue-green activity" aria-labelledby="log-h">
        <div className="activity__head">
          <div>
            <h2 id="log-h" className="tool__title">
              Activity
            </h2>
            <p className="tool__desc">What this tab sent, newest first.</p>
          </div>
          <span className="chip chip--orange" title="Kept in this browser, starts again each day">
            {flashKb.toLocaleString("en-US")} KB of flash written today
          </span>
        </div>
        <div className="activity__panel">
          <div className="float logwin studio-log">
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
              <p className="studio-log__empty">Nothing sent yet. Connect the keyboard and send something to see it here.</p>
            )}
          </div>
        </div>
      </section>
    </>
  )
}
