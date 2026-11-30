import { useEffect, useState } from "react"
import { Slider } from "@/components/ui/slider"
import { animationFrames, gifSupported, toPixels, type Animation, type Fit } from "@/lib/b75/image"
import { GIF_MAX_FRAMES, txGif } from "@/lib/b75/protocol"
import { Choice, Confirm, Drop, frameKb, Hint, one, type PanelProps } from "./parts"

const MAX_FILE = 15 * 1024 * 1024
const START_FRAMES = 40

// About 2.6 s for a 30 KB frame (570 reports, 30 ms after each 1 KB bank) and a 3 s pause
// every 16 frames for the display module. The same figure the control panel shows.
const seconds = (frames: number, kb: number) => Math.round(frames * 2.6 * (kb / 30) + 3 * Math.ceil(frames / 16) + 2)
const duration = (s: number) => (s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`)

/** An animation for the keyboard's GIF page. */
export function GifPanel({ active, onPreview, connected, ready, sending, send, size }: PanelProps) {
  const [supported, setSupported] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [anim, setAnim] = useState<Animation | null>(null)
  const [frames, setFrames] = useState(START_FRAMES)
  const [fps, setFps] = useState(10)
  const [fit, setFit] = useState<Fit>("cover")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [ask, setAsk] = useState(false)

  useEffect(() => setSupported(gifSupported()), [])

  // A keyboard with another screen size was connected: draw the frames again for it.
  useEffect(() => {
    if (file && anim && (anim.frames[0]?.width !== size.width || anim.frames[0]?.height !== size.height)) decode(file, frames, fit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size])

  useEffect(() => {
    if (active) onPreview({ frames: anim?.frames ?? [], fps })
  }, [active, anim, fps, onPreview])

  async function decode(f: File, n: number, how: Fit) {
    setBusy(true)
    setError("")
    try {
      const a = await animationFrames(f, n, how, size)
      setFile(f)
      setAnim(a)
      setFps(a.fps)
      setFrames(a.frames.length)
    } catch {
      setError("That file could not be read as an animation.")
    } finally {
      setBusy(false)
    }
  }

  function choose(f: File) {
    if (f.size > MAX_FILE) return setError("That file is larger than 15 MB.")
    decode(f, START_FRAMES, fit)
  }

  const n = anim?.frames.length ?? 0
  const most = Math.min(GIF_MAX_FRAMES, anim?.sourceFrames ?? GIF_MAX_FRAMES)
  const perFrame = frameKb(size)
  const kb = (n * perFrame).toLocaleString("en-US")

  return (
    <>
      <div className="editor__body">
        {!supported ? (
          <p className="tool__error">This browser cannot read animations. Use Chrome or Edge.</p>
        ) : (
          <Drop id="gif-file" accept="image/gif,image/webp,image/png" onFile={choose} disabled={busy}>
            {busy ? (
              <b>Reading frames…</b>
            ) : file && anim ? (
              <>
                <b>{file.name}</b>
                <span>{anim.sourceFrames} frames. Drop another or click to change.</span>
              </>
            ) : (
              <>
                <b>Drop a GIF or click to choose one</b>
                <span>Animated WebP and PNG work too. It stays on this computer.</span>
              </>
            )}
          </Drop>
        )}
        {error && (
          <p className="tool__error" role="alert">
            {error}
          </p>
        )}

        <div className="tool__field">
          <div className="tool__field-head">
            <label className="tool__label" htmlFor="gif-frames">
              Frames
            </label>
            <span className="mono">{anim ? `${frames} of ${anim.sourceFrames}` : "None yet"}</span>
          </div>
          <Slider
            id="gif-frames"
            min={1}
            max={most}
            value={frames}
            disabled={!anim || busy || most < 2}
            onValueChange={(v) => setFrames(one(v))}
            onValueCommitted={(v) => file && decode(file, one(v), fit)}
          />
          <p className="tool__fine">Long animations are thinned evenly and keep their length. Up to {GIF_MAX_FRAMES} frames.</p>
        </div>
        <div className="tool__field">
          <div className="tool__field-head">
            <label className="tool__label" htmlFor="gif-fps">
              Speed
            </label>
            <span className="mono">{fps} fps</span>
          </div>
          <Slider id="gif-fps" min={1} max={60} value={fps} disabled={!anim} onValueChange={(v) => setFps(one(v))} />
        </div>
        <Choice
          label="Fit"
          value={fit}
          disabled={!anim || busy}
          onChange={(v) => {
            setFit(v)
            if (file) decode(file, frames, v)
          }}
          options={[
            { value: "cover", label: "Fill the screen" },
            { value: "contain", label: "Show all of it" },
          ]}
        />
      </div>

      <div className="editor__foot">
        <dl className="editor__cost">
          <div>
            <dt>Time to send</dt>
            <dd>{anim ? `About ${duration(seconds(n, perFrame))}` : "None"}</dd>
          </div>
          <div>
            <dt>Flash written</dt>
            <dd>{anim ? `${kb} KB` : "None"}</dd>
          </div>
        </dl>
        <div className="tool__actions">
          <button type="button" className="btn btn--primary btn--sm" disabled={!ready || !anim || busy} onClick={() => setAsk(true)}>
            {sending ? "Sending…" : "Send to the GIF page"}
          </button>
        </div>
        <Hint connected={connected} sending={sending} />
      </div>

      <Confirm
        open={ask}
        onOpenChange={setAsk}
        title={`Send ${n} frames to the GIF page?`}
        action="Send"
        onConfirm={() =>
          anim && send({ doing: `Sending ${n} frames to the GIF page`, done: `GIF sent, ${n} frames at ${fps} fps` }, txGif(anim.frames.map(toPixels), fps), n * perFrame)
        }
      >
        This replaces the animation stored on the keyboard and writes {kb} KB to its flash. It takes about {duration(seconds(n, perFrame))}. Keep this tab open and
        the keyboard plugged in until it finishes.
      </Confirm>
    </>
  )
}
