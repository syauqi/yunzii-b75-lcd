import { useState } from "react"
import { SendIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"

const DURATIONS = ["1", "5", "15", "60"]

export function AlertCard() {
  const [text, setText] = useState("")
  const [minutes, setMinutes] = useState("5")
  const [busy, setBusy] = useState(false)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api.alert(text, Number(minutes))
      toast.success("Alert sent. It shows on the keyboard in a few seconds.")
      setText("")
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    try {
      await api.clearAlerts()
      toast.success("Alerts cleared")
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Send an alert</CardTitle>
        <CardDescription>It takes over the screen, ahead of music and the rotation.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={send}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="alert-text">Message</FieldLabel>
              <Input
                id="alert-text"
                value={text}
                maxLength={120}
                placeholder="Build failed on main"
                onChange={(e) => setText(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>Show it for</FieldLabel>
              <ToggleGroup
                variant="outline"
                size="sm"
                value={[minutes]}
                onValueChange={(v) => v[0] && setMinutes(v[0])}
                aria-label="Show it for"
              >
                {DURATIONS.map((m) => (
                  <ToggleGroupItem key={m} value={m}>
                    {m === "60" ? "1 hour" : `${m} min`}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || !text.trim()}>
                <SendIcon data-icon="inline-start" />
                Send
              </Button>
              <Button type="button" variant="ghost" onClick={clear}>
                Clear alerts
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
