import { useEffect, useState } from "react"
import { fontsReady, textCard, type Size } from "@/lib/b75/image"
import { Lcd } from "./parts"
import { templates } from "./templates"

// The studio's social preview: real text cards drawn by the studio's own code, on a wide
// B75 PRO MAX screen and a tall AL80 screen, with the templates underneath.

const WIDE: Size = { width: 160, height: 96 }
const TALL: Size = { width: 96, height: 160 }
const byId = (id: string) => templates.find((t) => t.id === id)!

export default function StudioArt() {
  const [cards, setCards] = useState<{ wide: ImageData; tall: ImageData; thumbs: ImageData[] } | null>(null)

  useEffect(() => {
    fontsReady().then(() =>
      setCards({
        wide: textCard(byId("air"), WIDE),
        tall: textCard(byId("busy"), TALL),
        thumbs: ["focus", "away", "name", "ship"].map((id) => textCard(byId(id), WIDE)),
      })
    )
  }, [])

  return (
    <div className="float studio-art">
      <div className="win__bar">
        <span className="win__name">Studio</span>
        <span className="chip chip--green">Keyboard connected</span>
      </div>
      <div className="studio-art__screens">
        <figure>
          <Lcd image={cards?.wide} size={WIDE} label="An On air sign card on a B75 PRO MAX screen" />
          <figcaption>
            <b>B75 PRO MAX</b>
            <span className="mono">160 × 96</span>
          </figcaption>
        </figure>
        <figure>
          <Lcd image={cards?.tall} size={TALL} label="A Busy status card on an AL80 screen" />
          <figcaption>
            <b>AL80</b>
            <span className="mono">96 × 160</span>
          </figcaption>
        </figure>
      </div>
      <div className="studio-art__thumbs">
        {(cards?.thumbs ?? [null, null, null, null]).map((t, i) => (
          <Lcd key={i} image={t} size={WIDE} label="" className="screen--sm" />
        ))}
      </div>
    </div>
  )
}
