import { useEffect, useRef, useState } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { installSteps } from "@/data/site"
import "./install-commands.css"

const ALL = "all"

function CopyGlyph({ done }: { done: boolean }) {
  return (
    <span className="ic__glyph" data-done={done} aria-hidden="true">
      <CopyIcon />
      <CheckIcon />
    </span>
  )
}

// The install steps in a terminal window: every command is in the static
// HTML, each with its own copy button, and one button copies all seven.
export default function InstallCommands() {
  const [copied, setCopied] = useState<number | typeof ALL | null>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copy(text: string, which: number | typeof ALL) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    setCopied(which)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(null), 1600)
  }

  return (
    <div className="ic float">
      <div className="win__bar">
        <span className="win__lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="win__name">PowerShell</span>
        <Button
          variant="ghost"
          size="sm"
          className="ic__all"
          onClick={() => copy(installSteps.map((step) => step.command).join("\n"), ALL)}
        >
          <CopyGlyph done={copied === ALL} />
          Copy all
        </Button>
      </div>
      <ol className="ic__list">
        {installSteps.map((step, i) => (
          <li key={step.command} className="ic__step">
            <span className="ic__label mono"># {step.label}</span>
            <span className="ic__line">
              <code className="ic__cmd mono">
                <span className="ic__prompt" aria-hidden="true">
                  &gt;{" "}
                </span>
                {step.command}
              </code>
              <Button
                variant="ghost"
                size="icon-sm"
                className="ic__copy"
                aria-label={copied === i ? "Copied" : `Copy: ${step.command}`}
                onClick={() => copy(step.command, i)}
              >
                <CopyGlyph done={copied === i} />
              </Button>
            </span>
          </li>
        ))}
      </ol>
      <span className="sr-only" role="status" aria-live="polite">
        {copied === null ? "" : "Copied to clipboard"}
      </span>
    </div>
  )
}
