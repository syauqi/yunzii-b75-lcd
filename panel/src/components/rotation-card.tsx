import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSet, FieldLegend } from "@/components/ui/field"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { api, type Status } from "@/lib/api"

const ABOUT: Record<string, string> = {
  weather: "Open-Meteo, for your location",
  crypto: "CoinGecko price and 24 hour line",
  prayer: "Next prayer, from Aladhan",
  football: "Next match from ESPN",
  daily: "A picture for each day",
  calendar: "Next event, needs an ics feed in config.json",
}

export function RotationCard({ status, onStatus }: { status: Status; onStatus: (s: Status) => void }) {
  const [rotation, setRotation] = useState(status.rotation)
  const [seconds, setSeconds] = useState(status.rotate_seconds)
  const [busy, setBusy] = useState(false)

  // Follow outside changes while nothing is being edited here.
  const dirty = seconds !== status.rotate_seconds || rotation.join() !== status.rotation.join()
  useEffect(() => {
    if (!dirty) {
      setRotation(status.rotation)
      setSeconds(status.rotate_seconds)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.rotation.join(), status.rotate_seconds])

  const cards = status.cards.filter((c) => c.group === "rotation")

  function toggle(id: string, on: boolean) {
    setRotation((r) => (on ? cards.map((c) => c.id).filter((c) => c === id || r.includes(c)) : r.filter((c) => c !== id)))
  }

  async function save() {
    setBusy(true)
    const id = toast.loading("Saving the rotation")
    try {
      await api.config({ rotation, rotate_seconds: seconds })
      onStatus(status.running ? await api.daemon("restart") : await api.status())
      toast.success("Rotation saved", { id })
    } catch (e) {
      toast.error((e as Error).message, { id })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Rotation</CardTitle>
        <CardDescription>Cards that take turns when nothing else is happening.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <FieldSet>
            <FieldLegend variant="label" className="sr-only">
              Cards in the rotation
            </FieldLegend>
            <FieldGroup className="gap-3">
              {cards.map((c) => (
                <Field key={c.id} orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor={`rot-${c.id}`}>{c.name}</FieldLabel>
                    <FieldDescription>{ABOUT[c.id]}</FieldDescription>
                  </FieldContent>
                  <Switch
                    id={`rot-${c.id}`}
                    checked={rotation.includes(c.id)}
                    onCheckedChange={(on) => toggle(c.id, on)}
                    disabled={rotation.length === 1 && rotation.includes(c.id)}
                  />
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
          <Field>
            <div className="flex items-baseline justify-between">
              <FieldLabel htmlFor="rot-seconds">Each card stays</FieldLabel>
              <span className="font-mono text-sm tabular-nums">{seconds} s</span>
            </div>
            <Slider
              id="rot-seconds"
              min={10}
              max={120}
              step={5}
              value={seconds}
              onValueChange={(v) => setSeconds(Array.isArray(v) ? v[0] : v)}
            />
            <FieldDescription>Switching between stored cards sends no picture, so a short time costs no uploads.</FieldDescription>
          </Field>
        </FieldGroup>
      </CardContent>
      {dirty && (
        <CardFooter className="justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setRotation(status.rotation)
              setSeconds(status.rotate_seconds)
            }}
          >
            Undo
          </Button>
          <Button size="sm" disabled={busy} onClick={save}>
            Save and restart
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
