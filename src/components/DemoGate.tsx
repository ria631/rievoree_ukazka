import { useEffect, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { Dialog } from "radix-ui"
import { Check, X } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { isDemoEmail } from "@/lib/auth/demo"
import { enterDemo, onOpenDemoGate, rememberedDemoEmail, DemoSessionError } from "@/lib/demoSession"
import { useCoarsePointer, useMedia } from "@/lib/useMedia"

const INSIDE = [
  "Seven reports on four sample companies — two years of books",
  "X-RAY on any page: the API calls, the SQL and the security policy behind it",
  "Switch between Viewer, Manager and Admin: the Manager sees two of the four companies",
  "A two-minute guided tour, if you want one",
]

/**
 * The way into the live demo. It shows what's inside first — a short, silent
 * recording of the real demo and four lines on what to try — then asks for an
 * email and goes straight in. Mounted once at the root; any "Open the demo"
 * button opens it (openDemoGate). A visitor already in a demo session goes
 * straight to the dashboard.
 */
export function DemoGateHost() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const reduceMotion =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
  const touch = useCoarsePointer()
  const wide = useMedia("(min-width: 768px)") // the recording only where there is room for it
  const inside = INSIDE.map((t) =>
    t.startsWith("X-RAY") ? t.replace("X-RAY", touch ? "Tap the X-ray button" : "Press X") : t,
  )

  useEffect(
    () =>
      onOpenDemoGate(async () => {
        const { data } = await supabase.auth.getSession()
        if (isDemoEmail(data.session?.user.email)) {
          navigate({ to: "/dashboard" })
          return
        }
        setEmail(rememberedDemoEmail())
        setError(null)
        setOpen(true)
      }),
    [navigate],
  )

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await enterDemo(email)
      setOpen(false)
      navigate({ to: "/dashboard" })
    } catch (err) {
      setError(err instanceof DemoSessionError ? err.message : "The demo could not open — please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !busy && setOpen(v)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          // A phone's keyboard would cover the dialog and scroll it to the input:
          // focus the field only where there is a mouse.
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            if (!touch) input.current?.focus()
          }}
          className="fixed top-1/2 left-1/2 z-[91] flex max-h-[94dvh] w-[min(94vw,940px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        >
          {/* Outside the scrolling part, so Close stays in view. */}
          <Dialog.Close
            aria-label="Close"
            className="absolute top-2 right-2 z-10 grid size-10 place-items-center rounded-md bg-card/80 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="size-4" />
          </Dialog.Close>
          <div className="grid min-h-0 overflow-y-auto overscroll-contain md:grid-cols-[1.25fr_1fr]">
            {/* What's inside, before anyone is asked for anything: a real, silent
              walk through the demo (recorded from the live site). Loaded only
              when the gate opens; still poster for reduced motion. */}
            {wide && (
              <figure className="relative m-0 flex flex-col justify-center bg-[#061716] p-3 md:rounded-l-2xl md:p-4">
                <video
                  className="block aspect-[8/5] w-full rounded-lg ring-1 ring-border"
                  poster="/img/demo-peek.webp"
                  autoPlay={!reduceMotion}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  controls={reduceMotion}
                  aria-label="A silent walk through the demo: the overview, the X-ray panel's row-level security check, the P&L and the rent roll"
                >
                  <source src="/img/demo-peek.webm" type="video/webm" />
                  <source src="/img/demo-peek.mp4" type="video/mp4" />
                </video>
                <figcaption className="mt-2.5 text-center text-[13px] text-muted-foreground">
                  The real demo, recorded — overview · X-ray security check · P&amp;L · rent roll
                </figcaption>
              </figure>
            )}
            <div className="flex flex-col p-6 sm:p-7">
              <Dialog.Title className="pr-8 font-display text-2xl leading-none font-extrabold uppercase">
                Open the live demo
              </Dialog.Title>
              <Dialog.Description className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                The whole product, read-only, on sample data. No password, no sign-up — just your email.
              </Dialog.Description>
              <ul className="mt-4 grid gap-2 text-[14.5px] leading-snug">
                {inside.map((t) => (
                  <li key={t} className="flex gap-2">
                    <Check className="mt-0.5 size-4 flex-none text-accent" />
                    {t}
                  </li>
                ))}
              </ul>
              <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
                <label className="text-[14px] font-semibold" htmlFor="demo-email">
                  Email
                </label>
                <input
                  id="demo-email"
                  ref={input}
                  type="email"
                  required
                  autoComplete="email"
                  inputMode="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="h-12 rounded-lg border border-border bg-background px-4 text-base transition outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/40"
                />
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 h-12 rounded-lg bg-accent text-[15px] font-semibold text-accent-foreground transition hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
                >
                  {busy ? "Opening the demo…" : "Open the demo"}
                </button>
              </form>
              <p className="mt-4 text-[13.5px] leading-relaxed text-muted-foreground">
                Your email reaches my inbox through the e-mail service Resend, so I can follow up about this
                project. Nothing else: no newsletter, no mailing list. Ask and it's deleted.
              </p>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
