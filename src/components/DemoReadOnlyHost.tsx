import { useEffect, useState } from "react"
import { Dialog } from "radix-ui"
import { Lock, X } from "lucide-react"
import { useLeaveDemo } from "@/components/OwnWorkspacePrompt"
import { onOpenDemoReadOnly } from "@/lib/demoReadOnly"

/**
 * Opened by any write control in the shared demo (approve, reject, save rules,
 * edit accounts, auto-approval). Mounted once in the app shell.
 */
export function DemoReadOnlyHost() {
  const [open, setOpen] = useState(false)
  const leaveTo = useLeaveDemo()

  useEffect(() => onOpenDemoReadOnly(() => setOpen(true)), [])

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-[91] w-[min(92vw,460px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl sm:p-7">
          <Dialog.Close aria-label="Close" className="absolute right-3 top-3 grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground">
            <X className="size-4" />
          </Dialog.Close>
          <span className="grid size-10 place-items-center rounded-lg bg-accent/15 text-accent ring-1 ring-accent/30">
            <Lock className="size-5" />
          </span>
          <Dialog.Title className="mt-4 pr-8 font-display text-2xl font-extrabold uppercase leading-none">
            The demo is read-only
          </Dialog.Title>
          <Dialog.Description className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Everyone shares this demo, so nothing here can be saved, and the database would refuse it anyway.
            In your own workspace this button works, on your own companies, visible only to people you invite.
          </Dialog.Description>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <button type="button" onClick={() => void leaveTo("/register")}
              className="rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground transition hover:brightness-110">
              Create your workspace
            </button>
            <Dialog.Close className="rounded-md border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition hover:border-foreground/40">
              Keep exploring
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
