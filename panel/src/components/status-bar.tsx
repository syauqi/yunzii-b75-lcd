import { useState } from "react"
import { PlayIcon, RefreshCwIcon, RotateCwIcon, SquareIcon } from "lucide-react"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { api, type Status } from "@/lib/api"

const since = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

export function StatusBar({ status, onStatus }: { status: Status; onStatus: (s: Status) => void }) {
  const { today, cap } = status.uploads
  const sending = status.gif.state === "running"
  const [resync, setResync] = useState(false)
  // Uploads the rotation may still use today, and how many cards it needs back.
  const reserve = status.settings.push.reserve_for_alerts ?? 20
  const left = Math.max(0, cap - reserve - today)
  const needed = status.rotation.length

  async function act(action: "start" | "stop" | "restart", refresh = false) {
    const labels = { start: "Starting", stop: "Stopping", restart: refresh ? "Resyncing" : "Restarting" }
    const id = toast.loading(`${labels[action]} the daemon`)
    try {
      onStatus(await api.daemon(action, refresh))
      toast.success(action === "stop" ? "Daemon stopped" : refresh ? "Resynced. Cards upload as they come up." : "Daemon running", { id })
    } catch (e) {
      toast.error((e as Error).message, { id })
    }
  }

  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex items-center gap-3">
        <img src="/favicon.svg" alt="" className="size-7" />
        <div className="flex flex-col">
          <h1 className="text-base font-semibold tracking-tight">B75 screen</h1>
          <p className="text-xs text-muted-foreground">YUNZII B75 PRO MAX, 160 × 96</p>
        </div>
      </div>

      <Badge variant={status.running ? "secondary" : "outline"}>
        <span className={status.running ? "size-1.5 rounded-full bg-chart-3" : "size-1.5 rounded-full bg-muted-foreground"} />
        {sending ? "Sending a GIF" : status.running ? "Running" : "Stopped"}
      </Badge>

      <div className="flex min-w-44 flex-1 flex-col gap-1.5 sm:max-w-64">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Uploads today</span>
          <span className="font-mono tabular-nums">
            {today} / {cap}
          </span>
        </div>
        <Progress value={Math.min(100, (today / cap) * 100)} aria-label="Uploads used today" />
        {status.wear && (
          <span className={status.wear.share >= 10 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
            {status.wear.writes.toLocaleString("en-US")} written since {since(status.wear.since)}
          </span>
        )}
      </div>

      <div className="ml-auto flex gap-2">
        {status.running ? (
          <>
            <Button variant="outline" size="sm" disabled={sending} onClick={() => setResync(true)}>
              <RefreshCwIcon data-icon="inline-start" />
              Resync
            </Button>
            <Button variant="outline" size="sm" disabled={sending} onClick={() => act("restart")}>
              <RotateCwIcon data-icon="inline-start" />
              Restart
            </Button>
            <Button variant="ghost" size="sm" disabled={sending} onClick={() => act("stop")}>
              <SquareIcon data-icon="inline-start" />
              Stop
            </Button>
          </>
        ) : (
          <Button size="sm" disabled={sending} onClick={() => act("start")}>
            <PlayIcon data-icon="inline-start" />
            Start
          </Button>
        )}
      </div>

      <AlertDialog open={resync} onOpenChange={setResync}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resync the keyboard?</AlertDialogTitle>
            <AlertDialogDescription>
              Use this when the screen shows a card it should not, for example after sending pictures with the studio or the YUNZII app. It
              deletes every picture stored on the keyboard, then uploads the cards again as they come up, about one upload per card.
              {left < needed
                ? ` Only ${left} upload${left === 1 ? "" : "s"} for cards ${left === 1 ? "is" : "are"} left today, so some cards stay empty until midnight unless you raise the limit under Advanced, Uploads.`
                : ` ${left} uploads are left today, enough for the ${needed} rotation cards.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setResync(false)
                act("restart", true)
              }}
            >
              Resync
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  )
}
