import { useState } from "react"
import { CheckIcon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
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
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Lcd } from "@/components/lcd"
import { api, type Status } from "@/lib/api"

// Themes, each drawn with the card on screen now, so you compare them on real content.
export function ThemePicker({
  status,
  version,
  onStatus,
}: {
  status: Status
  version: number
  onStatus: (s: Status) => void
}) {
  const [picked, setPicked] = useState(status.theme)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const card = status.deck.showing ?? "weather"
  const name = (key: string) => status.themes.find((t) => t.key === key)?.name ?? key
  const resend = Math.max(status.deck.slots.length, 5)
  const left = status.uploads.cap - status.uploads.today
  const changed = picked !== status.theme

  async function apply() {
    setBusy(true)
    const id = toast.loading(`Switching to ${name(picked)}`)
    try {
      await api.config({ theme: picked })
      onStatus(await api.daemon("restart", status.running))
      toast.success(`${name(picked)} is on. Cards are re-sent as they come up.`, { id })
      setConfirm(false)
    } catch (e) {
      toast.error((e as Error).message, { id })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Theme</CardTitle>
        <CardDescription>Every card is drawn in this look.</CardDescription>
        <CardAction>
          <Button size="sm" disabled={!changed || status.gif.state === "running"} onClick={() => setConfirm(true)}>
            Use {name(picked)}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {status.themes.map((t) => {
            const selected = t.key === picked
            return (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setPicked(t.key)}
                className={cn(
                  "pressable group flex flex-col gap-2 rounded-xl p-2 text-left outline-none transition-colors",
                  "focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected ? "bg-accent ring-2 ring-primary" : "ring-1 ring-border hover:bg-muted"
                )}
              >
                <Lcd card={card} theme={t.key} version={version} label={`${t.name} theme`} />
                <span className="flex items-center gap-1.5 px-0.5 text-sm">
                  <span className="font-medium">{t.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{t.key}</span>
                  {t.key === status.theme && (
                    <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
                      <CheckIcon className="size-3.5" aria-hidden="true" />
                      In use
                    </span>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      </CardContent>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch to {name(picked)}?</AlertDialogTitle>
            <AlertDialogDescription>
              The daemon restarts and sends each stored card again in the new look, about {resend} uploads. You have {left}{" "}
              of {status.uploads.cap} uploads left today.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy || left < resend} onClick={apply}>
              Switch theme
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
