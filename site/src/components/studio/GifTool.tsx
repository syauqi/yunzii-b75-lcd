import { useEffect, useState } from "react"
import { Slider } from "@/components/ui/slider"
import { animationFrames, gifSupported, toPixels, type Animation, type Fit } from "@/lib/b75/image"
import { GIF_MAX_FRAMES, txGif } from "@/lib/b75/protocol"
import { Choice, Confirm, Drop, Lcd, one, type Send } from "./parts"

const MAX_FILE = 15 * 1024 * 1024

// About 2.6 s a frame (570 reports, 30 ms after each 1 KB bank) and a 3 s pause every
// 16 frames for the display module. The same figure the control panel shows.
const seconds = (frames: number) => Math.round(frames * 2.6 + 3 * Math.ceil(frames / 16) + 2)
const duration = (s: number) => (s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`)

export function GifTool({ ready, send }: { ready: boolean; send: Send }) {
  const [supported, setSupported] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [anim, setAnim] = useState<Animation | null>(null)
  const [frames, setFrames] = useState(40)
  const [fps, setFps] = useState(10)
  const [fit, setFit] = useState<Fit>("cover")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [ask, setAsk] = useState(false)

  useEffect(() => setSupported(gifSupported()), [])

  async function decode(f: File, n: number, how: Fit) {
    setBusy(true)
    setError("")
    try {
      const a = await animationFrames(f, n, how)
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
    setFile(f)
    decode(f, 40, fit)
  }

  const n = anim?.frames.length ?? 0
  const most = Math.min(GIF_MAX_FRAMES, anim?.sourceFrames ?? GIF_MAX_FRAMES)

  return (
    <section className="tool hue-pink" aria-labelledby="gif-h">
      <div className="tool__stage">
        <Lcd frames={anim?.frames} fps={fps} label={anim ? "The animation as the GIF page will play it" : "Empty screen: choose an animation"} />
      </div>
      <div className="tool__body">
        <div>
          <h2 id="gif-h" className="tool__title">
            Animation
          </h2>
          <p className="tool__desc">Send a GIF to the keyboard's GIF page. It replaces the animation stored there and writes 30 KB of flash a frame.</p>
        </div>

        {!supported ? (
          <p className="tool__error">This browser cannot read animations. Use Chrome or Edge.</p>
        ) : (
          <Drop id="gif-file" accept="image/gif,image/webp,image/png" onFile={choose} disabled={busy}>
            {busy ? (
              <span>Reading frames…</span>
            ) : file ? (
              <span>
                <b>{file.name}</b>, {anim?.sourceFrames ?? 0} frames. Drop another or click to change.
              </span>
            ) : (
              <span>
                <b>Drop a GIF</b> or click to choose one. Animated WebP and PNG work too.
              </span>
            )}
          </Drop>
        )}

        {anim && file && (
          <>
            <div className="tool__field">
              <div className="tool__field-head">
                <label className="tool__label" htmlFor="gif-frames">
                  Frames
                </label>
                <span className="mono">
                  {frames} of {anim.sourceFrames}
                </span>
              </div>
              <Slider
                id="gif-frames"
                min={1}
                max={most}
                value={frames}
                disabled={busy || most < 2}
                onValueChange={(v) => setFrames(one(v))}
                onValueCommitted={(v) => decode(file, one(v), fit)}
              />
              <p className="tool__fine">Longer animations are thinned evenly and keep their length.</p>
            </div>
            <div className="tool__field">
              <div className="tool__field-head">
                <label className="tool__label" htmlFor="gif-fps">
                  Speed
                </label>
                <span className="mono">{fps} fps</span>
              </div>
              <Slider id="gif-fps" min={1} max={60} value={fps} onValueChange={(v) => setFps(one(v))} />
            </div>
            <Choice
              label="Shape"
              value={fit}
              disabled={busy}
              onChange={(v) => {
                setFit(v)
                decode(file, frames, v)
              }}
              options={[
                { value: "cover", label: "Fill the screen" },
                { value: "contain", label: "Show it all" },
              ]}
            />
            <p className="tool__fine">
              Sending {n} frames takes about {duration(seconds(n))} and writes {(n * 30).toLocaleString("en-US")} KB.
            </p>
          </>
        )}
        {error && (
          <p className="tool__error" role="alert">
            {error}
          </p>
        )}

        <div className="tool__actions">
          <button type="button" className="btn btn--primary btn--sm" disabled={!ready || !anim || busy} onClick={() => setAsk(true)}>
            Send to the GIF page
          </button>
        </div>
      </div>

      <Confirm
        open={ask}
        onOpenChange={setAsk}
        title={`Send ${n} frames to the GIF page?`}
        action="Send"
        onConfirm={() =>
          anim && send({ doing: `Sending ${n} frames to the GIF page`, done: `GIF sent, ${n} frames at ${fps} fps` }, txGif(anim.frames.map(toPixels), fps), n * 30)
        }
      >
        This replaces the animation stored on the keyboard and writes {(n * 30).toLocaleString("en-US")} KB to its flash. It takes about {duration(seconds(n))}. Keep this tab open and the keyboard plugged in until it finishes.
      </Confirm>
    </section>
  )
}
