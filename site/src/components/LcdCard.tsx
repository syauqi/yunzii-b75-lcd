import type { CSSProperties } from "react"
import {
  BitcoinIcon,
  BotIcon,
  CloudRainIcon,
  Gamepad2Icon,
  ImageIcon,
  MessageCircleIcon,
  MoonStarIcon,
  MusicIcon,
  TriangleAlertIcon,
  TrophyIcon,
  type LucideIcon,
} from "lucide-react"
import { cardById, themes, type CardId, type ThemeId } from "@/data/site"
import { withBase } from "@/lib/base"
import "./lcd-card.css"

// One keyboard card, drawn in HTML and CSS so it stays sharp at any size.
// The outer box is a size container with the screen's 5:3 ratio; everything
// inside is measured in cqw, so the same card works at 200px and at 900px.
// data-theme picks one of the eight themes; A (Poster) is the device default.

const icons: Record<CardId, LucideIcon> = {
  music: MusicIcon,
  weather: CloudRainIcon,
  crypto: BitcoinIcon,
  prayer: MoonStarIcon,
  football: TrophyIcon,
  claude: BotIcon,
  whatsapp: MessageCircleIcon,
  game: Gamepad2Icon,
  alert: TriangleAlertIcon,
  daily: ImageIcon,
}

// The picture tile of the Pixel theme: a 6 by 6 mosaic, lighter toward the
// top-left corner where the Poster backdrop keeps its glow.
const MOSAIC = Array.from({ length: 36 }, (_, i) => {
  const x = i % 6
  const y = Math.floor(i / 6)
  const d = Math.hypot(x - 1.2, y - 1.4)
  return Math.max(0, Math.min(1, 1 - d / 5.2))
})

type Props = {
  card: CardId
  theme?: ThemeId
  className?: string
  /** Set false when a parent already describes the card to assistive tech. */
  described?: boolean
}

export function LcdCard({ card, theme = "A", className, described = true }: Props) {
  const c = cardById[card]
  const Icon = icons[card]
  const look = themes.find((t) => t.id === theme)
  const label = theme === "A" ? c.alt : `${c.alt}, in the ${look?.name} theme: ${look?.look}`
  const style = {
    "--c1": c.c1,
    "--c2": c.c2,
    "--c3": c.c3,
    "--lcd-size": `${c.size}cqw`,
    ...(c.photo ? { "--photo": `url("${withBase(`photos/${c.photo}`)}")` } : {}),
  } as CSSProperties

  return (
    <div
      className={className ? `lcd ui ui-lcd ${className}` : "lcd ui ui-lcd"}
      data-theme={theme}
      data-card={card}
      data-photo={c.photo ? "" : undefined}
      style={style}
      role={described ? "img" : undefined}
      aria-label={described ? label : undefined}
      aria-hidden={described ? undefined : true}
    >
      <div className="lcd__face" aria-hidden="true">
        <div className="lcd__bg" />
        <div className="lcd__tile">
          {theme === "C" && MOSAIC.map((v, i) => <i key={i} style={{ "--v": v.toFixed(2) } as CSSProperties} />)}
        </div>
        <div className="lcd__pill">
          <Icon className="lcd__icon" strokeWidth={2.4} />
          <span className="lcd__label">{c.label}</span>
        </div>
        {c.spark && (
          <svg className="lcd__spark" viewBox="0 0 60 24" fill="none">
            <polyline points="1,20 6,17 10,19 15,13 19,15 24,10 28,12 33,7 38,10 43,5 48,8 53,3 59,4" />
          </svg>
        )}
        <div className="lcd__text">
          <span className="lcd__main">{c.main}</span>
          {c.sub && <span className="lcd__sub">{c.sub}</span>}
        </div>
      </div>
    </div>
  )
}

export default LcdCard
