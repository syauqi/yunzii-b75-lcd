import { PlayIcon, RotateCwIcon, SquareIcon } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { api, type Status } from "@/lib/api"

export function StatusBar({ status, onStatus }: { status: Status; onStatus: (s: Status) => void }) {
  const { today, cap } = status.uploads
  const sending = status.gif.state === "running"

  async function act(action: "start" | "stop" | "restart") {
    const labels = { start: "Starting", stop: "Stopping", restart: "Restarting" }
    const id = toast.loading(`${labels[action]} the daemon`)
    try {
      onStatus(await api.daemon(action))
      toast.success(action === "stop" ? "Daemon stopped" : "Daemon running", { id })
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
      </div>

      <div className="ml-auto flex gap-2">
        {status.running ? (
          <>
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
    </header>
  )
}
