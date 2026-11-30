import { useCallback, useEffect, useRef, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Toaster } from "@/components/ui/sonner"
import { AdvancedCard } from "@/components/advanced-card"
import { AlertCard } from "@/components/alert-card"
import { GifCard } from "@/components/gif-card"
import { LogCard } from "@/components/log-card"
import { NowShowing } from "@/components/now-showing"
import { PicturesCard } from "@/components/pictures-card"
import { RotationCard } from "@/components/rotation-card"
import { StatusBar } from "@/components/status-bar"
import { ThemePicker } from "@/components/theme-picker"
import { api, type Status } from "@/lib/api"

const POLL_MS = 3000
const POLL_BUSY_MS = 800

export function App() {
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Bumped when what the cards show may have changed, so previews reload.
  const [version, setVersion] = useState(0)
  const busyRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.status())
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  // Poll while the tab is visible; previews reload every 30 s and on any change.
  useEffect(() => {
    refresh()
    const poll = setInterval(() => document.visibilityState === "visible" && refresh(), POLL_MS)
    const busy = setInterval(() => document.visibilityState === "visible" && busyRef.current && refresh(), POLL_BUSY_MS)
    const previews = setInterval(() => document.visibilityState === "visible" && setVersion((v) => v + 1), 30000)
    return () => {
      clearInterval(poll)
      clearInterval(busy)
      clearInterval(previews)
    }
  }, [refresh])

  // Poll faster while a GIF is uploading, so the progress bar moves.
  busyRef.current = status?.gif.state === "running"
  const showing = status?.now.current ?? status?.deck.showing
  const theme = status?.theme
  useEffect(() => setVersion((v) => v + 1), [showing, theme])

  const update = (s: Status) => {
    setStatus(s)
    setVersion((v) => v + 1)
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-10">
      {status ? (
        <StatusBar status={status} onStatus={update} />
      ) : (
        <Skeleton className="h-12 w-full rounded-xl" />
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTitle>The panel lost its connection</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {status ? (
        <main className="grid gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-7">
            <NowShowing status={status} version={version} />
            <ThemePicker key={status.theme} status={status} version={version} onStatus={update} />
          </div>
          <div className="flex flex-col gap-5 lg:col-span-5">
            <AlertCard />
            <RotationCard status={status} onStatus={update} />
            <GifCard job={status.gif} />
            <PicturesCard status={status} version={version} onStatus={update} onChanged={() => setVersion((v) => v + 1)} />
            <LogCard lines={status.log} />
          </div>
          <div className="lg:col-span-12">
            <AdvancedCard status={status} onStatus={update} />
          </div>
        </main>
      ) : (
        !error && (
          <div className="grid gap-5 lg:grid-cols-12">
            <Skeleton className="h-96 rounded-xl lg:col-span-7" />
            <Skeleton className="h-96 rounded-xl lg:col-span-5" />
          </div>
        )
      )}

      <Toaster theme="light" position="bottom-right" />
    </div>
  )
}

export default App
