import { useState } from "react"
import { Check, Code2, ThumbsDown, ThumbsUp } from "lucide-react"
import { cn } from "@/lib/utils"
import { supabase } from "@/lib/supabase"
import { useXrayPanel } from "@/components/xray/XrayPanelContext"
import { DataGenerator } from "@/components/DataGenerator"

/** Interactive pieces rendered inside a tour card. */

export function OpenPageCode() {
  const { openCode } = useXrayPanel()
  return (
    <button
      onClick={() => openCode({ kind: "page" })}
      className="inline-flex items-center gap-2 rounded-full bg-[#0b0f0a] px-4 py-2 font-mono text-[11.5px] font-bold tracking-widest text-accent uppercase ring-1 ring-accent transition hover:bg-[#121a0e]"
    >
      <Code2 className="size-3.5" /> Open it full screen
    </button>
  )
}

export function TourDataGenerator() {
  return <DataGenerator compact />
}

const TRY_AGAIN = "Couldn't send — please try again."

/** A yes/no question with an optional note → public.send_tour_feedback (rate-limited). */
export function AskFeedback({ step, question }: { step: string; question: string }) {
  const [answer, setAnswer] = useState<boolean | null>(null)
  const [note, setNote] = useState("")
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function send(h: boolean, withNote = false) {
    setAnswer(h)
    setProblem(null)
    if (!withNote && h === false) return // let them add a word first
    setBusy(true)
    const { data, error } = await supabase.rpc("send_tour_feedback", {
      p_helpful: h,
      p_note: note.trim(),
      p_step: step,
    })
    setBusy(false)
    if (error || data !== "ok") {
      setProblem(data === "too_long" ? "Please keep the note under 2,000 characters." : TRY_AGAIN)
      return
    }
    setSent(true)
  }

  if (sent) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-accent">
        <Check className="size-4" /> Thanks — noted.
      </p>
    )
  }
  return (
    <div className="rounded-xl border border-accent/30 bg-accent/[0.06] p-3">
      <p className="text-sm font-medium text-foreground">{question}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          onClick={() => send(true)}
          disabled={busy}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition",
            answer === true ? "border-accent bg-accent/15" : "border-border hover:border-accent",
          )}
        >
          <ThumbsUp className="size-3.5" /> Yes, it's clear
        </button>
        <button
          onClick={() => send(false)}
          disabled={busy}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition",
            answer === false ? "border-accent bg-accent/15" : "border-border hover:border-accent",
          )}
        >
          <ThumbsDown className="size-3.5" /> I wanted more
        </button>
      </div>
      {answer === false && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void send(false, true)
          }}
          className="mt-2 flex gap-2"
        >
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="what were you hoping to try?"
            maxLength={2000}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-base outline-none focus:border-accent sm:text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="shrink-0 rounded-md bg-foreground px-3 py-2 font-mono text-[11.5px] tracking-widest text-background uppercase disabled:opacity-60"
          >
            Send
          </button>
        </form>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}

/** Closing step: 👍/👎 + note, an email (→ public.request_contact), and CTAs. */
export function TourCloseSlot() {
  const [email, setEmail] = useState("")
  const [sentEmail, setSentEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function sendEmail(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim() || busy) return
    setBusy(true)
    setProblem(null)
    const { data, error } = await supabase.rpc("request_contact", { p_email: email.trim() })
    setBusy(false)
    if (error || data !== "ok") {
      setProblem(data === "bad_email" ? "That address doesn't look right." : TRY_AGAIN)
      return
    }
    setSentEmail(true)
    setEmail("")
  }

  return (
    <div className="space-y-3">
      <AskFeedback step="end" question="Was the tour useful?" />
      <div className="rounded-xl border border-border bg-background/40 p-3">
        <p className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
          Leave an email (optional)
        </p>
        {sentEmail ? (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-accent">
            <Check className="size-4" /> Noted — thank you.
          </p>
        ) : (
          <form onSubmit={sendEmail} className="mt-2 flex gap-2">
            <input
              type="email"
              required
              maxLength={254}
              pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setProblem(null)
              }}
              placeholder="you@example.com"
              aria-invalid={problem ? true : undefined}
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-base transition outline-none focus:border-accent sm:text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="shrink-0 rounded-md bg-foreground px-3 py-2 font-mono text-[11.5px] tracking-widest text-background uppercase disabled:opacity-60"
            >
              Send
            </button>
          </form>
        )}
        {problem && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href="/register"
          className="rounded-full bg-accent px-4 py-2 font-mono text-[11.5px] font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110"
        >
          Create account
        </a>
        <a
          href="/login"
          className="rounded-full border border-border px-4 py-2 font-mono text-[11.5px] tracking-widest text-foreground uppercase transition hover:border-accent"
        >
          Sign in
        </a>
        <a
          href="https://github.com/ria631/rievoree_ukazka"
          target="_blank"
          rel="noreferrer"
          className="rounded-full border border-border px-4 py-2 font-mono text-[11.5px] tracking-widest text-foreground uppercase transition hover:border-accent"
        >
          Code ↗
        </a>
      </div>
    </div>
  )
}
