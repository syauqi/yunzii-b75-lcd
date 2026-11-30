import { useEffect, useMemo, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { fitImage, fontsReady, textCard, toPixels, type Fit } from "@/lib/b75/image"
import { txClearPicture, txPicture } from "@/lib/b75/protocol"
import { Choice, Confirm, Drop, Lcd, type Send } from "./parts"

const accents = [
  { value: "#3b6cf6", name: "Blue" },
  { value: "#e2508c", name: "Pink" },
  { value: "#ef8a34", name: "Orange" },
  { value: "#24a36b", name: "Green" },
  { value: "#8b5cf6", name: "Violet" },
]

const MAX_FILE = 15 * 1024 * 1024

export function PictureTool({ ready, send }: { ready: boolean; send: Send }) {
  const [tab, setTab] = useState<"image" | "text">("image")
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [fileName, setFileName] = useState("")
  const [error, setError] = useState("")
  const [fit, setFit] = useState<Fit>("cover")
  const [card, setCard] = useState({ label: "Status", main: "Back at 3", sub: "In a meeting", accent: accents[0].value })
  const [behind, setBehind] = useState<"colour" | "image">("colour")
  const [fonts, setFonts] = useState(false)
  const [replace, setReplace] = useState<"add" | "replace">("add")
  const [ask, setAsk] = useState<"send" | "delete" | null>(null)

  useEffect(() => {
    fontsReady().then(() => setFonts(true))
  }, [])

  const image = useMemo(() => {
    if (typeof document === "undefined") return null
    if (tab === "image") return bitmap ? fitImage(bitmap, fit) : null
    return textCard({ ...card, background: behind === "image" ? bitmap : null })
    // fonts: draw again once Geist has loaded
  }, [tab, bitmap, fit, card, behind, fonts])

  async function choose(file: File) {
    setError("")
    if (file.size > MAX_FILE) return setError("That file is larger than 15 MB.")
    try {
      const bmp = await createImageBitmap(file)
      bitmap?.close()
      setBitmap(bmp)
      setFileName(file.name)
    } catch {
      setError("That file could not be read as a picture.")
    }
  }

  const edit = (key: keyof typeof card) => (e: React.ChangeEvent<HTMLInputElement>) => setCard((c) => ({ ...c, [key]: e.target.value }))

  return (
    <section className="tool hue-orange" aria-labelledby="picture-h">
      <div className="tool__stage">
        <Lcd image={image} label={image ? "The picture as the screen will show it" : "Empty screen: choose a picture"} />
      </div>
      <div className="tool__body">
        <div>
          <h2 id="picture-h" className="tool__title">
            Picture
          </h2>
          <p className="tool__desc">Fit an image or write a short card, then send it to the picture page. Each send writes 30 KB to the keyboard's flash.</p>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as "image" | "text")}>
          <TabsList className="w-full">
            <TabsTrigger value="image">Image</TabsTrigger>
            <TabsTrigger value="text">Text card</TabsTrigger>
          </TabsList>
        </Tabs>

        {tab === "image" ? (
          <>
            <Drop id="picture-file" accept="image/*" onFile={choose}>
              {fileName ? (
                <span>
                  <b>{fileName}</b>. Drop another or click to change.
                </span>
              ) : (
                <span>
                  <b>Drop an image</b> or click to choose one. It stays on this computer.
                </span>
              )}
            </Drop>
            <Choice label="Shape" value={fit} onChange={setFit} options={[{ value: "cover", label: "Fill the screen" }, { value: "contain", label: "Show it all" }]} />
          </>
        ) : (
          <>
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
                    <input type="radio" name="card-accent" className="sr-only" checked={card.accent === a.value} onChange={() => setCard((c) => ({ ...c, accent: a.value }))} />
                    <span style={{ background: a.value }} />
                    <span className="sr-only">{a.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Choice
              label="Behind the text"
              value={behind}
              onChange={setBehind}
              options={[
                { value: "colour", label: "Colour" },
                { value: "image", label: bitmap ? "Your image" : "Your image (choose one first)", disabled: !bitmap },
              ]}
            />
          </>
        )}

        <Choice label="On the keyboard" value={replace} onChange={setReplace} options={[{ value: "add", label: "Add as a new picture" }, { value: "replace", label: "Replace the one showing" }]} />
        {error && <p className="tool__error" role="alert">{error}</p>}

        <div className="tool__actions">
          <button type="button" className="btn btn--primary btn--sm" disabled={!ready || !image} onClick={() => setAsk("send")}>
            Send to the keyboard
          </button>
          <button type="button" className="btn btn--quiet btn--sm" disabled={!ready} onClick={() => setAsk("delete")}>
            Delete the picture showing
          </button>
        </div>
      </div>

      <Confirm
        open={ask === "send"}
        onOpenChange={(o) => !o && setAsk(null)}
        title="Send this picture?"
        action="Send"
        onConfirm={() =>
          image &&
          send(
            replace === "replace" ? { doing: "Replacing the picture", done: "Picture replaced" } : { doing: "Adding the picture", done: "Picture added" },
            txPicture(toPixels(image), replace === "replace"),
            30
          )
        }
      >
        {replace === "replace" ? "It takes the place of the picture showing now" : "It goes on the picture page as a new picture"} and writes 30 KB to the keyboard's flash. Sending takes a few seconds.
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
    </section>
  )
}
