import { useRef, useState } from "react"
import { ImageUpIcon, Trash2Icon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Lcd } from "@/components/lcd"
import { api, type Status } from "@/lib/api"

// A picture behind a card: the daemon draws the card over it in the current theme.
export function PicturesCard({
  status,
  version,
  onStatus,
  onChanged,
}: {
  status: Status
  version: number
  onStatus: (s: Status) => void
  onChanged: () => void
}) {
  const [card, setCard] = useState("weather")
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const current = status.cards.find((c) => c.id === card)
  const items = status.cards.map((c) => ({ value: c.id, label: c.name }))

  async function upload(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith("image/")) {
      toast.error("Pick a picture: PNG, JPG, WebP or GIF")
      return
    }
    setBusy(true)
    try {
      await api.uploadBackground(card, file)
      onStatus(await api.status())
      onChanged()
      toast.success(`Picture saved for ${current?.name}`, {
        description: "The keyboard gets it the next time this card is uploaded.",
        action: status.running
          ? { label: "Send now", onClick: () => api.daemon("restart", true).then(onStatus) }
          : undefined,
      })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ""
    }
  }

  async function remove() {
    try {
      onStatus(await api.removeBackground(card))
      onChanged()
      toast.success("Picture removed. The card gets its generated backdrop again.")
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Card pictures</CardTitle>
        <CardDescription>Put your own picture behind a card. A GIF uses its first frame.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="pic-card">Card</FieldLabel>
            <Select items={items} value={card} onValueChange={(v) => v && setCard(v)}>
              <SelectTrigger id="pic-card" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {items.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <Lcd card={card} theme={status.theme} version={version} label={`${current?.name} card preview`} />
            <label
              htmlFor="pic-file"
              onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                upload(e.dataTransfer.files[0])
              }}
              className={cn(
                "pressable flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground transition-colors",
                over ? "border-primary bg-accent" : "border-input hover:bg-muted"
              )}
            >
              {busy ? <Spinner /> : <ImageUpIcon className="size-5" aria-hidden="true" />}
              <span>{busy ? "Saving" : "Drop a picture or click to choose"}</span>
            </label>
            <input
              ref={input}
              id="pic-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </div>

          <Field orientation="horizontal">
            <FieldDescription className="flex-1">
              {current?.background ? `Using ${current.background.replace("art/", "")}` : "No picture of its own. It uses a generated backdrop, or a picture you set per weather condition in config.json."}
            </FieldDescription>
            {current?.background && (
              <Button variant="ghost" size="sm" onClick={remove}>
                <Trash2Icon data-icon="inline-start" />
                Remove
              </Button>
            )}
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
