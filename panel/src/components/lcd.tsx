import { cn } from "cn"
import { previewUrl } from "@/lib/api"

/** A card as the keyboard draws it: the real 160x96 render, pixels kept square. */
export function Lcd({
  card,
  theme,
  version,
  label,
  className,
}: {
  card: string
  theme?: string
  version: number
  label: string
  className?: string
}) {
  return (
    <div className={cn("lcd-screen", className)}>
      <img src={previewUrl(card, theme, version)} alt={label} width={160} height={96} draggable={false} />
    </div>
  )
}
