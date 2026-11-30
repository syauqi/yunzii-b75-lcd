import { useEffect, useRef, useState } from "react"
import { FilmIcon, UploadIcon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { Spinner } from "@/components/ui/spinner"
import { api, gifPreviewUrl, type GifInfo, type GifJob } from "@/lib/api"

const one = (v: number | readonly number[]) => (Array.isArray(v) ? v[0] : (v as number))

export function GifCard({ job }: { job: GifJob }) {
  const [info, setInfo] = useState<GifInfo | null>(null)
  const [frames, setFrames] = useState(40)
  const [fps, setFps] = useState(10)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const running = job.state === "running"
  const lastState = useRef(job.state)

  // Say when an upload ends, once.
  useEffect(() => {
    if (lastState.current === "running" && job.state === "done") toast.success(job.message)
    if (lastState.current === "running" && job.state === "error") toast.error(job.message)
    lastState.current = job.state
  }, [job.state, job.message])

  function took(i: GifInfo) {
    setInfo(i)
    setFps(i.fps)
    setVersion((v) => v + 1)
  }

  async function choose(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      took(await api.gifInspect(file, frames))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ""
    }
  }

  async function reframe(n: number) {
    if (!info) return
    setBusy(true)
    try {
      took(await api.gifFrames(n))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function send() {
    try {
      await api.gifSend(frames, fps)
      setConfirm(false)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>GIF page</CardTitle>
        <CardDescription>Send an animation to the keyboard's own GIF page (Fn+0).</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <div className="lcd-screen">
              {info ? (
                <img src={gifPreviewUrl(version)} alt="The animation as it will play, fitted to 160 × 96" />
              ) : (
                <div className="flex aspect-[5/3] items-center justify-center rounded-md bg-black/90 text-white/60">
                  <FilmIcon className="size-6" aria-hidden="true" />
                </div>
              )}
            </div>
            <label
              htmlFor="gif-file"
              onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                choose(e.dataTransfer.files[0])
              }}
              className={cn(
                "pressable flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground transition-colors",
                over ? "border-primary bg-accent" : "border-input hover:bg-muted"
              )}
            >
              {busy ? <Spinner /> : <UploadIcon className="size-5" aria-hidden="true" />}
              <span>{info ? "Drop another or click" : "Drop a GIF or click to choose"}</span>
            </label>
            <input
              ref={input}
              id="gif-file"
              type="file"
              accept="image/gif,image/webp,image/png"
              className="sr-only"
              onChange={(e) => choose(e.target.files?.[0])}
            />
          </div>

          {info && (
            <>
              <Field>
                <div className="flex items-baseline justify-between">
                  <FieldLabel htmlFor="gif-frames">Frames</FieldLabel>
                  <span className="font-mono text-sm tabular-nums">
                    {frames} of {info.source_frames}
                  </span>
                </div>
                <Slider
                  id="gif-frames"
                  min={1}
                  max={160}
                  value={frames}
                  onValueChange={(v) => setFrames(one(v))}
                  onValueCommitted={(v) => reframe(one(v))}
                />
                <FieldDescription>
                  Longer animations are thinned evenly. Each frame is 30 KB written to the keyboard's flash.
                </FieldDescription>
              </Field>
              <Field>
                <div className="flex items-baseline justify-between">
                  <FieldLabel htmlFor="gif-fps">Speed</FieldLabel>
                  <span className="font-mono text-sm tabular-nums">{fps} fps</span>
                </div>
                <Slider id="gif-fps" min={1} max={60} value={fps} onValueChange={(v) => setFps(one(v))} />
              </Field>
              <p className="text-xs text-muted-foreground">
                Sending takes about {info.seconds} s and writes {info.flash_kb.toLocaleString()} KB. Card uploads pause meanwhile.
              </p>
            </>
          )}

          {running && (
            <Field>
              <FieldLabel>{job.message}</FieldLabel>
              <Progress value={job.total ? (job.done / job.total) * 100 : 0} aria-label="GIF upload progress" />
            </Field>
          )}
          {job.state === "error" && !running && (
            <Alert variant="destructive">
              <AlertDescription>{job.message}</AlertDescription>
            </Alert>
          )}
        </FieldGroup>
      </CardContent>
      {info && (
        <CardFooter className="justify-end">
          <Button size="sm" disabled={running || busy} onClick={() => setConfirm(true)}>
            Send to the GIF page
          </Button>
        </CardFooter>
      )}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send {frames} frames to the GIF page?</AlertDialogTitle>
            <AlertDialogDescription>
              This replaces the GIF stored on the keyboard and writes about {info?.flash_kb.toLocaleString()} KB to its flash,
              which takes about {info?.seconds} s. The daemon pauses while it sends. GIF upload follows the protocol confirmed
              on the YUNZII AL80; if the screen shows bars or noise afterwards, the B75 needs slower pacing.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={send}>Send</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
