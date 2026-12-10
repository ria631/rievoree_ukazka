import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { cn } from "@/lib/utils"

export const inputClass =
  "rounded-lg border border-border bg-background px-3 py-2 font-mono text-base outline-none transition focus-visible:ring-2 focus-visible:ring-accent/50 sm:text-sm"

/** A labelled value with a copy button (webhook URL, secret). */
export function CopyRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="w-16 shrink-0 font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
        {label}
      </span>
      <code
        className={cn(
          "min-w-0 flex-1 truncate rounded-md bg-background px-2 py-1.5 text-xs",
          mono && "font-mono",
        )}
      >
        {value}
      </code>
      <button
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="rounded-md p-1.5 text-muted-foreground transition hover:bg-foreground/[0.05] hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-accent" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  )
}
