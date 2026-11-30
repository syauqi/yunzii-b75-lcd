import { useEffect, useRef } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ScrollArea } from "@/components/ui/scroll-area"

export function LogCard({ lines }: { lines: string[] }) {
  const end = useRef<HTMLDivElement>(null)
  const last = lines[lines.length - 1]

  // Keep the newest line in view as the log grows.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [last])

  return (
    <Card>
      <CardHeader>
        <CardTitle>Daemon log</CardTitle>
        <CardDescription>The last lines of state/daemon.log.</CardDescription>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-56 rounded-lg bg-muted">
          <div className="flex flex-col gap-0.5 p-3 font-mono text-[11.5px] leading-relaxed">
            {lines.length === 0 ? (
              <span className="text-muted-foreground">Nothing logged yet.</span>
            ) : (
              lines.map((line, i) => (
                <span key={i} className="break-all">
                  <span className="text-muted-foreground">{line.slice(12, 20)}</span> {line.slice(22)}
                </span>
              ))
            )}
            <div ref={end} />
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
