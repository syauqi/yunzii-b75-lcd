import { useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, PinIcon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Lcd } from "@/components/lcd"
import { api, type Status } from "@/lib/api"

const PAGES = [
  { value: "picture", label: "Cards" },
  { value: "gif", label: "GIF" },
  { value: "home", label: "Clock" },
]

export function NowShowing({ status, version }: { status: Status; version: number }) {
  // What you just asked for, shown until the daemon's next report catches up.
  const [asked, setAsked] = useState<{ card?: string; page?: string; at: number }>({ at: 0 })
  const fresh = Date.now() - asked.at < 4000
  const now = status.now
  const live = status.running && now.current !== undefined && status.gif.state !== "running"
  const page = (fresh && asked.page) || now.page || "picture"
  const current = (fresh && asked.card) || now.current || status.deck.showing
  const available = new Set(now.available ?? [])
  const name = (id: string) => status.cards.find((c) => c.id === id)?.name ?? id

  async function command(...args: Parameters<typeof api.command>) {
    try {
      await api.command(...args)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  function show(card: string) {
    setAsked({ card, page: "picture", at: Date.now() })
    command("show", { card })
  }

  let note = status.running
    ? "Restart the daemon once to turn on these controls (it is running older code)."
    : "Start the daemon to control the screen from here."
  if (live) {
    if (page !== "picture") note = page === "gif" ? "On the keyboard's GIF page. Card uploads wait." : "On the keyboard's clock. Card uploads wait."
    else if (now.pinned) note = `${name(now.pinned)} is pinned. Nothing replaces it until you unpin.`
    else if (now.picked) note = `You picked ${name(now.picked)}. It stays about ${Math.max(1, Math.round((now.picked_for ?? 0) / 60))} min, then the rotation comes back.`
    else if (current) note = `${name(current)}, chosen by priority.`
    if (page === "picture" && current && now.waiting) {
      const why = now.waiting.startsWith("daily cap")
        ? `all ${status.uploads.cap} of today's uploads are used`
        : `the last ${status.settings.push.reserve_for_alerts ?? 20} of today's ${status.uploads.cap} uploads are kept for alerts`
      const meanwhile = now.showing && now.showing !== current ? ` The keyboard keeps showing ${name(now.showing)}.` : ""
      note = `${name(current)} is not on the keyboard yet: ${why}, so it uploads after midnight.${meanwhile} You can raise the limit under Advanced, Uploads.`
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>On the keyboard</CardTitle>
        <CardDescription>{note}</CardDescription>
        <CardAction>
          <ToggleGroup
            variant="outline"
            size="sm"
            value={[page]}
            disabled={!live}
            onValueChange={(v) => {
              if (!v[0] || v[0] === page) return
              setAsked({ page: v[0], at: Date.now() })
              command("page", { page: v[0] })
            }}
            aria-label="Keyboard page"
          >
            {PAGES.map((p) => (
              <ToggleGroupItem key={p.value} value={p.value}>
                {p.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {page === "picture" && current ? (
          <Lcd card={current} version={version} label={`${name(current)} card`} />
        ) : (
          <Empty className="aspect-[5/3] rounded-xl border bg-muted">
            <EmptyHeader>
              <EmptyTitle>{page === "gif" ? "GIF page" : page === "home" ? "Clock" : "Nothing stored yet"}</EmptyTitle>
              <EmptyDescription>
                {page === "picture" ? "Cards upload as they come up." : "The keyboard draws this page itself."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={!live} onClick={() => command("prev")} aria-label="Previous card">
            <ChevronLeftIcon data-icon="inline-start" />
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={!live} onClick={() => command("next")} aria-label="Next card">
            Next
            <ChevronRightIcon data-icon="inline-end" />
          </Button>
          <Toggle
            variant="outline"
            size="sm"
            disabled={!live || page !== "picture"}
            pressed={Boolean(now.pinned)}
            onPressedChange={(on) => command(on ? "pin" : "unpin")}
          >
            <PinIcon data-icon="inline-start" />
            {now.pinned ? "Pinned" : "Pin this card"}
          </Toggle>
          <span className="ml-auto text-xs text-muted-foreground">Same as Ctrl+Alt+arrows</span>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Choose a card</p>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {status.cards.map((c) => {
              const ready = live && available.has(c.id)
              const on = page === "picture" && c.id === current
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => show(c.id)}
                    aria-pressed={on}
                    aria-label={ready ? `Show the ${c.name} card` : `${c.name}: nothing to show right now`}
                    className={cn(
                      "pressable flex w-full flex-col gap-1.5 rounded-xl p-1.5 text-left outline-none transition-colors",
                      "focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed",
                      on ? "bg-accent ring-2 ring-primary" : "ring-1 ring-border enabled:hover:bg-muted"
                    )}
                  >
                    <Lcd card={c.id} version={version} label="" className={ready ? undefined : "opacity-45 grayscale"} />
                    <span className="flex items-center gap-1 px-0.5">
                      <span className="truncate text-xs font-medium">{c.name}</span>
                      {!ready && live && (
                        <Badge variant="outline" className="ml-auto px-1.5 text-[10px]">
                          idle
                        </Badge>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="text-xs text-muted-foreground">
            Dimmed cards have nothing to show right now (no song playing, no message). Their previews use sample content.
          </p>
        </div>

        {status.deck.slots.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">Stored on the keyboard, {status.deck.slots.length} slots</p>
            <ul className="grid grid-cols-6 gap-2 sm:grid-cols-8">
              {status.deck.slots.map((slot) => (
                <li key={slot}>
                  <Lcd card={slot} version={version} label={`${name(slot)} card, stored`} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
