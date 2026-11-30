import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { cn } from "cn"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { asShown, B75_SIZE, type Size } from "@/lib/b75/image"
import type { Step } from "@/lib/b75/protocol"

/** What a sequence is, while it sends and once it is done. */
export type Label = { doing: string; done: string }
/** Sends one sequence to the keyboard. flashKb is how much of its flash the sequence writes. */
export type Send = (label: Label, steps: Step[], flashKb?: number) => Promise<boolean>

export type Preview = { image?: ImageData | null; frames?: ImageData[]; fps?: number }

/** What every editor panel gets from the page. */
export type PanelProps = {
  /** This panel's tab is the one open: it owns the preview. */
  active: boolean
  /** Show this on the big screen. */
  onPreview: (p: Preview) => void
  connected: boolean
  /** Connected and nothing sending. */
  ready: boolean
  sending: boolean
  send: Send
  /** The connected keyboard's screen, or the B75 PRO MAX's before one is connected. */
  size: Size
}

/** KB of flash one picture takes on a screen of this size. */
export const frameKb = (size: Size) => Math.round((size.width * size.height * 2) / 1024)

/** The keyboard's screen at its own size, colours cut to what the LCD can show. Plays frames at fps. */
export function Lcd({
  image,
  frames,
  fps = 10,
  label,
  size = B75_SIZE,
  className,
}: {
  image?: ImageData | null
  frames?: ImageData[]
  fps?: number
  label: string
  size?: Size
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const shown = useMemo(
    () => (frames?.length ? frames : image ? [image] : []).filter((f) => f.width === size.width && f.height === size.height).map(asShown),
    [image, frames, size.width, size.height]
  )

  useEffect(() => {
    const ctx = ref.current?.getContext("2d")
    if (!ctx) return
    if (!shown.length) {
      ctx.fillStyle = "#000"
      ctx.fillRect(0, 0, size.width, size.height)
      return
    }
    let i = 0
    ctx.putImageData(shown[0], 0, 0)
    if (shown.length < 2) return
    const t = setInterval(() => {
      i = (i + 1) % shown.length
      ctx.putImageData(shown[i], 0, 0)
    }, 1000 / fps)
    return () => clearInterval(t)
  }, [shown, fps, size.width, size.height])

  return (
    // About 320 pixels tall at most, so a square or tall screen does not fill the page.
    <div className={cn("screen studio-lcd", className)} style={{ width: `min(100%, ${Math.round((320 * size.width) / size.height)}px)` }}>
      <canvas
        ref={ref}
        width={size.width}
        height={size.height}
        className="lcd"
        role="img"
        aria-label={label}
        style={{ aspectRatio: `${size.width} / ${size.height}` }}
      />
    </div>
  )
}

/** A file picker that also takes a drop. */
export function Drop({
  id,
  accept,
  onFile,
  disabled,
  children,
}: {
  id: string
  accept: string
  onFile: (file: File) => void
  disabled?: boolean
  children: ReactNode
}) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const take = (file: File | undefined) => {
    if (file && !disabled) onFile(file)
    if (input.current) input.current.value = ""
  }
  return (
    <label
      htmlFor={id}
      className={cn("drop", over && "is-over", disabled && "is-off")}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        take(e.dataTransfer.files[0])
      }}
    >
      <span className="drop__icon" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none">
          <path d="M8 10.5V2.5M4.5 6 8 2.5 11.5 6M2.5 10v2a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="drop__text">{children}</span>
      <input ref={input} id={id} type="file" accept={accept} className="sr-only" disabled={disabled} onChange={(e) => take(e.target.files?.[0])} />
    </label>
  )
}

/** Two to four choices, one always picked. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: T
  options: { value: T; label: string; disabled?: boolean }[]
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <div className="tool__field">
      <span className="tool__label">{label}</span>
      <ToggleGroup
        aria-label={label}
        variant="outline"
        size="sm"
        spacing={1}
        value={[value]}
        disabled={disabled}
        onValueChange={(v) => v[0] && onChange(v[0] as T)}
      >
        {options.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value} disabled={o.disabled} className="px-3">
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

/** The question asked before anything is written to the keyboard's flash. */
export function Confirm({
  open,
  onOpenChange,
  title,
  children,
  action,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
  action: string
  onConfirm: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onConfirm()
              onOpenChange(false)
            }}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Why a send button is off, said once under it. */
export function Hint({ connected, sending }: { connected: boolean; sending: boolean }) {
  if (sending) return <p className="tool__fine">Sending. Keep this tab open until it finishes.</p>
  if (!connected) return <p className="tool__fine">Connect the keyboard above to send.</p>
  return null
}

export const one = (v: number | readonly number[]) => (Array.isArray(v) ? v[0] : (v as number))
