import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, type Settings, type Status } from "@/lib/api"

type Form = Settings & { theme_overrides: Record<string, string> }

const fromStatus = (s: Status): Form => ({
  ...structuredClone(s.settings),
  theme_overrides: { ...s.theme_overrides },
})

function TextField({
  id,
  label,
  value,
  onChange,
  hint,
  type = "text",
}: {
  id: string
  label: string
  value: string | number | undefined
  onChange: (v: string) => void
  hint?: string
  type?: "text" | "number"
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type={type} step="any" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

export function AdvancedCard({ status, onStatus }: { status: Status; onStatus: (s: Status) => void }) {
  const [form, setForm] = useState<Form>(() => fromStatus(status))
  const [busy, setBusy] = useState(false)
  const saved = JSON.stringify(fromStatus(status))
  const dirty = JSON.stringify(form) !== saved

  // Take outside changes while nothing is being edited here.
  useEffect(() => {
    if (!dirty) setForm(fromStatus(status))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved])

  const set = <K extends keyof Form>(key: K, patch: Partial<Form[K]>) =>
    setForm((f) => ({ ...f, [key]: { ...(f[key] as object), ...patch } }))

  const themeItems = [{ value: "", label: `Main theme (${status.theme})` }].concat(
    status.themes.map((t) => ({ value: t.key, label: `${t.key}  ${t.name}` }))
  )

  async function save() {
    setBusy(true)
    const restyled = JSON.stringify(form.theme_overrides) !== JSON.stringify(status.theme_overrides)
    const id = toast.loading("Saving")
    try {
      await api.config({
        location: { ...form.location, lat: Number(form.location.lat), lon: Number(form.location.lon) },
        crypto: form.crypto,
        football: { ...form.football, team_id: Number(form.football.team_id) },
        whatsapp: { ...form.whatsapp, minutes: Number(form.whatsapp.minutes) },
        push: {
          daily_cap: Number(form.push.daily_cap),
          reserve_for_alerts: Number(form.push.reserve_for_alerts),
          min_gap_seconds: Number(form.push.min_gap_seconds),
        },
        refresh_minutes: Number(form.refresh_minutes),
        theme_overrides: form.theme_overrides,
      })
      onStatus(status.running ? await api.daemon("restart", restyled) : await api.status())
      toast.success(status.running ? "Saved. The daemon restarted with the new settings." : "Saved", { id })
    } catch (e) {
      toast.error((e as Error).message, { id })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Advanced</CardTitle>
        <CardDescription>The rest of config.json: where the data comes from, WhatsApp, upload limits and a theme per card.</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="data">
          <TabsList>
            <TabsTrigger value="data">Data</TabsTrigger>
            <TabsTrigger value="whatsapp">WhatsApp</TabsTrigger>
            <TabsTrigger value="uploads">Uploads</TabsTrigger>
            <TabsTrigger value="themes">Card themes</TabsTrigger>
          </TabsList>

          <TabsContent value="data" className="pt-4">
            <FieldGroup>
              <FieldSet>
                <FieldLegend variant="label">Location, for weather and prayer times</FieldLegend>
                <div className="grid grid-cols-3 gap-3">
                  <TextField id="loc-name" label="Name on the card" value={form.location.name} onChange={(v) => set("location", { name: v })} />
                  <TextField id="loc-lat" label="Latitude" type="number" value={form.location.lat} onChange={(v) => set("location", { lat: v as unknown as number })} />
                  <TextField id="loc-lon" label="Longitude" type="number" value={form.location.lon} onChange={(v) => set("location", { lon: v as unknown as number })} />
                </div>
              </FieldSet>
              <FieldSet>
                <FieldLegend variant="label">Crypto price, from CoinGecko</FieldLegend>
                <div className="grid grid-cols-3 gap-3">
                  <TextField id="cg-coin" label="Coin id" value={form.crypto.coin} onChange={(v) => set("crypto", { coin: v })} hint="e.g. bitcoin, ethereum" />
                  <TextField id="cg-symbol" label="Symbol" value={form.crypto.symbol} onChange={(v) => set("crypto", { symbol: v })} />
                  <TextField id="cg-cur" label="Currency" value={form.crypto.currency} onChange={(v) => set("crypto", { currency: v })} hint="e.g. usd, idr" />
                </div>
              </FieldSet>
              <FieldSet>
                <FieldLegend variant="label">Football, from ESPN</FieldLegend>
                <div className="grid grid-cols-3 gap-3">
                  <TextField id="fb-league" label="League code" value={form.football.league} onChange={(v) => set("football", { league: v })} hint="eng.1 is the Premier League" />
                  <TextField id="fb-team" label="Team id" type="number" value={form.football.team_id} onChange={(v) => set("football", { team_id: v as unknown as number })} />
                  <TextField id="fb-name" label="Team name" value={form.football.name} onChange={(v) => set("football", { name: v })} />
                </div>
              </FieldSet>
            </FieldGroup>
          </TabsContent>

          <TabsContent value="whatsapp" className="pt-4">
            <FieldGroup>
              <TextField
                id="wa-sender"
                label="Contact name"
                value={form.whatsapp.sender}
                onChange={(v) => set("whatsapp", { sender: v })}
                hint="As it appears in the notification. Leave empty to turn the card off."
              />
              <TextField
                id="wa-minutes"
                label="Show a message for (minutes)"
                type="number"
                value={form.whatsapp.minutes}
                onChange={(v) => set("whatsapp", { minutes: v as unknown as number })}
              />
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="wa-text">Show the message text</FieldLabel>
                  <FieldDescription>Off shows only "new message" and a count.</FieldDescription>
                </FieldContent>
                <Switch
                  id="wa-text"
                  checked={form.whatsapp.show_message !== false}
                  onCheckedChange={(on) => set("whatsapp", { show_message: on })}
                />
              </Field>
            </FieldGroup>
          </TabsContent>

          <TabsContent value="uploads" className="pt-4">
            <FieldGroup>
              <div className="grid grid-cols-2 gap-3">
                <TextField id="up-cap" label="Uploads a day, at most" type="number" value={form.push.daily_cap} onChange={(v) => set("push", { daily_cap: v as unknown as number })} />
                <TextField id="up-reserve" label="Kept for alerts" type="number" value={form.push.reserve_for_alerts} onChange={(v) => set("push", { reserve_for_alerts: v as unknown as number })} />
                <TextField id="up-gap" label="Seconds between uploads" type="number" value={form.push.min_gap_seconds} onChange={(v) => set("push", { min_gap_seconds: v as unknown as number })} />
                <TextField id="up-refresh" label="Rotation cards refresh (minutes)" type="number" value={form.refresh_minutes} onChange={(v) => setForm((f) => ({ ...f, refresh_minutes: v as unknown as number }))} />
              </div>
              <FieldDescription>
                Every picture upload is a flash write and the flash endurance is unknown, so keep the daily cap modest.
              </FieldDescription>
              {status.wear && <WearPanel wear={status.wear} />}
            </FieldGroup>
          </TabsContent>

          <TabsContent value="themes" className="pt-4">
            <FieldGroup className="gap-3">
              {status.cards.map((c) => (
                <Field key={c.id} orientation="horizontal">
                  <FieldLabel htmlFor={`th-${c.id}`} className="flex-1">
                    {c.name}
                  </FieldLabel>
                  <Select
                    items={themeItems}
                    value={form.theme_overrides[c.id] ?? ""}
                    onValueChange={(v) =>
                      setForm((f) => {
                        const next = { ...f.theme_overrides }
                        if (v) next[c.id] = v
                        else delete next[c.id]
                        return { ...f, theme_overrides: next }
                      })
                    }
                  >
                    <SelectTrigger id={`th-${c.id}`} className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {themeItems.map((t) => (
                          <SelectItem key={t.value || "main"} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              ))}
            </FieldGroup>
          </TabsContent>
        </Tabs>
      </CardContent>
      {dirty && (
        <CardFooter className="justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setForm(fromStatus(status))}>
            Undo
          </Button>
          <Button size="sm" disabled={busy} onClick={save}>
            {status.running ? "Save and restart" : "Save"}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}

/** Everything written to flash so far, against the figure a typical chip is rated for. */
function WearPanel({ wear }: { wear: NonNullable<Status["wear"]> }) {
  const date = new Date(`${wear.since}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
  const mb = (wear.kb / 1024).toLocaleString("en-US", { maximumFractionDigits: 1 })
  const tone = wear.share >= 50 ? "destructive" : wear.share >= 10 ? "warning" : "ok"
  return (
    <div className="flex flex-col gap-2 rounded-xl border p-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">Written to flash since {date}</span>
        <span className="font-mono text-sm tabular-nums">{wear.share.toLocaleString("en-US")}%</span>
      </div>
      <Progress value={Math.min(100, wear.share)} aria-label="Flash writes against the rated figure" />
      <p className="text-xs text-muted-foreground">
        {wear.pictures.toLocaleString("en-US")} pictures and {wear.gif_frames.toLocaleString("en-US")} GIF frames, {mb} MB, plus{" "}
        {wear.deletes.toLocaleString("en-US")} deletes. The keyboard's flash chip is unknown; ordinary chips of this kind are rated for at least{" "}
        {wear.rated.toLocaleString("en-US")} rewrites of the same spot. The share above assumes every write hit the same spot, the worst case; the
        keyboard most likely spreads pictures over its slots.
        {tone === "warning" && " That is past a tenth of the rated figure: consider a lower daily cap."}
        {tone === "destructive" && " That is past half of the rated figure: lower the daily cap or pause the daemon."}
        {wear.not_counted && ` Not counted: ${wear.not_counted}.`}
      </p>
    </div>
  )
}
