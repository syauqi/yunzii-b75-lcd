import { useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { fitImage, fontsReady, textCard, toPixels, type Fit, type Size } from "@/lib/b75/image"
import { txClearPicture, txPicture } from "@/lib/b75/protocol"
import { Choice, Confirm, Drop, frameKb, Hint, type PanelProps } from "./parts"
import { accents, templates, variants, type Card } from "./templates"

export type Picked = { bitmap: ImageBitmap | null; name: string; error: string; choose: (file: File) => void }

/** Send to the picture page, add or replace, and delete what is showing. Shared by both picture tabs. */
function PictureSend({ image, connected, ready, sending, send, size }: Omit<PanelProps, "active" | "onPreview"> & { image: ImageData | null }) {
  const kb = frameKb(size)
  const [dest, setDest] = useState<"add" | "replace">("add")
  const [ask, setAsk] = useState<"send" | "delete" | null>(null)
  const replace = dest === "replace"
  return (
    <div className="editor__foot">
      <Choice
        label="On the keyboard"
        value={dest}
        onChange={setDest}
        options={[
          { value: "add", label: "Add as a new picture" },
          { value: "replace", label: "Replace the one showing" },
        ]}
      />
      <div className="tool__actions">
        <button type="button" className="btn btn--primary btn--sm" disabled={!ready || !image} onClick={() => setAsk("send")}>
          {sending ? "Sending…" : "Send to the picture page"}
        </button>
        <button type="button" className="btn btn--sm btn--danger" disabled={!ready} onClick={() => setAsk("delete")}>
          Delete the picture showing
        </button>
      </div>
      <Hint connected={connected} sending={sending} />

      <Confirm
        open={ask === "send"}
        onOpenChange={(o) => !o && setAsk(null)}
        title={replace ? "Replace the picture showing?" : "Add this picture?"}
        action={replace ? "Replace" : "Add"}
        onConfirm={() =>
          image &&
          send(replace ? { doing: "Replacing the picture", done: "Picture replaced" } : { doing: "Adding the picture", done: "Picture added" }, txPicture(toPixels(image), replace), kb)
        }
      >
        {replace ? "It takes the place of the picture the keyboard shows now" : "It goes on the picture page as a new picture"} and writes {kb} KB to the
        keyboard's flash. Sending takes a few seconds.
      </Confirm>
      <Confirm
        open={ask === "delete"}
        onOpenChange={(o) => !o && setAsk(null)}
        title="Delete the picture showing?"
        action="Delete"
        onConfirm={() => send({ doing: "Deleting the picture", done: "Picture deleted" }, txClearPicture())}
      >
        The keyboard removes the picture its picture page shows now. This page has no copy of it, so it cannot be put back from here.
      </Confirm>
    </div>
  )
}

/** A picture from a file, fitted to the screen. */
export function ImagePanel({ picked, ...props }: PanelProps & { picked: Picked }) {
  const [fit, setFit] = useState<Fit>("cover")
  const { active, onPreview, size } = props
  const image = useMemo(() => (picked.bitmap ? fitImage(picked.bitmap, fit, size) : null), [picked.bitmap, fit, size])

  useEffect(() => {
    if (active) onPreview({ image })
  }, [active, image, onPreview])

  return (
    <>
      <div className="editor__body">
        <Drop id="picture-file" accept="image/*" onFile={picked.choose}>
          {picked.name ? (
            <>
              <b>{picked.name}</b>
              <span>Drop another or click to change.</span>
            </>
          ) : (
            <>
              <b>Drop an image or click to choose one</b>
              <span>PNG, JPEG, WebP or GIF. It stays on this computer.</span>
            </>
          )}
        </Drop>
        {picked.error && (
          <p className="tool__error" role="alert">
            {picked.error}
          </p>
        )}
        <Choice
          label="Fit"
          value={fit}
          onChange={setFit}
          disabled={!picked.bitmap}
          options={[
            { value: "cover", label: "Fill the screen" },
            { value: "contain", label: "Show all of it" },
          ]}
        />
      </div>
      <PictureSend image={image} {...props} />
    </>
  )
}

/** One template, drawn small. */
function Thumb({ card, fonts, size }: { card: Card; fonts: boolean; size: Size }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    ref.current?.getContext("2d")?.putImageData(textCard(card, size), 0, 0)
  }, [card, fonts, size])
  return <canvas ref={ref} width={size.width} height={size.height} style={{ aspectRatio: `${size.width} / ${size.height}` }} aria-hidden="true" />
}

/** A card written here, from a template or from scratch. */
export function TextPanel({ picked, ...props }: PanelProps & { picked: Picked }) {
  const [card, setCard] = useState<Card>(templates[0])
  const [from, setFrom] = useState<string | null>(templates[0].id)
  const [behind, setBehind] = useState<"colour" | "picture">("colour")
  const [fonts, setFonts] = useState(false)
  const { active, onPreview, size } = props

  useEffect(() => {
    fontsReady().then(() => setFonts(true))
  }, [])

  const image = useMemo(
    () => (typeof document === "undefined" ? null : textCard({ ...card, background: card.variant === "poster" && behind === "picture" ? picked.bitmap : null }, size)),
    // fonts: draw again once Geist has loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [card, behind, picked.bitmap, fonts, size]
  )

  useEffect(() => {
    if (active) onPreview({ image })
  }, [active, image, onPreview])

  const change = (patch: Partial<Card>) => {
    setCard((c) => ({ ...c, ...patch }))
    setFrom(null)
  }
  const edit = (key: "label" | "main" | "sub") => (e: React.ChangeEvent<HTMLInputElement>) => change({ [key]: e.target.value })

  return (
    <>
      <div className="editor__body">
        <div className="tool__field">
          <span className="tool__label" id="tpl-label">
            Start from
          </span>
          <div className={cn("templates", size.height > size.width && "is-tall")} role="group" aria-labelledby="tpl-label">
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                className={cn("template", from === t.id && "is-on")}
                aria-pressed={from === t.id}
                onClick={() => {
                  setCard({ variant: t.variant, label: t.label, main: t.main, sub: t.sub, accent: t.accent })
                  setFrom(t.id)
                }}
              >
                <span className="template__screen">
                  <Thumb card={t} fonts={fonts} size={size} />
                </span>
                <span className="template__name">{t.name}</span>
              </button>
            ))}
          </div>
        </div>

        <Choice label="Style" value={card.variant} onChange={(variant) => change({ variant })} options={variants} />

        <div className="tool__fields">
          <div className="tool__field">
            <Label htmlFor="card-label">Label</Label>
            <Input id="card-label" maxLength={18} value={card.label} onChange={edit("label")} />
          </div>
          <div className="tool__field">
            <Label htmlFor="card-main">Main line</Label>
            <Input id="card-main" maxLength={24} value={card.main} onChange={edit("main")} />
          </div>
          <div className="tool__field tool__field--wide">
            <Label htmlFor="card-sub">Second line</Label>
            <Input id="card-sub" maxLength={32} value={card.sub} onChange={edit("sub")} />
          </div>
        </div>

        <fieldset className="tool__field">
          <legend className="tool__label">Colour</legend>
          <div className="swatches">
            {accents.map((a) => (
              <label key={a.value} title={a.name}>
                <input type="radio" name="card-accent" className="sr-only" checked={card.accent === a.value} onChange={() => change({ accent: a.value })} />
                <span style={{ background: a.value }} />
                <span className="sr-only">{a.name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {card.variant === "poster" && (
          <div className="tool__field">
            <Choice
              label="Behind the text"
              value={behind}
              onChange={setBehind}
              options={[
                { value: "colour", label: "Colour" },
                { value: "picture", label: "A picture", disabled: !picked.bitmap },
              ]}
            />
            {!picked.bitmap ? (
              <Drop id="card-picture" accept="image/*" onFile={(f) => (picked.choose(f), setBehind("picture"))}>
                <b>Add a picture behind the text</b>
                <span>Drop one or click to choose. It stays on this computer.</span>
              </Drop>
            ) : (
              <p className="tool__fine">Uses {picked.name}, the picture on the Picture tab.</p>
            )}
          </div>
        )}
      </div>
      <PictureSend image={image} {...props} />
    </>
  )
}
