import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Lcd } from "@/components/lcd"
import type { Status } from "@/lib/api"

export function NowShowing({ status, version }: { status: Status; version: number }) {
  const name = (id: string) => status.cards.find((c) => c.id === id)?.name ?? id
  const showing = status.deck.showing

  return (
    <Card>
      <CardHeader>
        <CardTitle>On the keyboard</CardTitle>
        <CardDescription>
          {showing ? `${name(showing)}, drawn in theme ${status.theme}.` : "Nothing stored yet. Cards upload as they come up."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {showing && <Lcd card={showing} theme={status.theme} version={version} label={`${name(showing)} card`} />}
        {status.deck.slots.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">Stored on the keyboard, {status.deck.slots.length} slots</p>
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {status.deck.slots.map((slot) => (
                <li key={slot} className="flex flex-col gap-1">
                  <Lcd
                    card={slot}
                    theme={status.theme}
                    version={version}
                    label={`${name(slot)} card`}
                    className={slot === showing ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : undefined}
                  />
                  <span className="truncate text-[11px] text-muted-foreground">{name(slot)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
