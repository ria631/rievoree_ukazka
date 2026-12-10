import { useMemo, useState } from "react"
import { PageIntro } from "@/components/report/Kit"
import { ShieldCheck, ShieldAlert, UserPlus, KeyRound, Smartphone, X, Trash2, Power } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { SimpleSelect } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LoadingNote, ErrorNote, EmptyNote } from "@/components/StateNote"
import { useAuth } from "@/lib/auth/useAuth"
import { OwnWorkspacePrompt } from "@/components/OwnWorkspacePrompt"
import { isDemoEmail } from "@/lib/auth/demo"
import { useEntities } from "@/lib/data/useEntities"
import { useMyEntities } from "@/lib/data/useMyEntities"
import {
  useOrgMembers,
  useIsSuperAdmin,
  useRemoveMember,
  useSetMemberRole,
  useSetUserActive,
  useInviteUser,
  useResetPassword,
  useResetMfa,
  type OrgMember,
  type AppRole,
} from "@/lib/data/useUsers"
import { hasRole } from "@/app/nav"
import { shortCompanyName } from "@/lib/format"

const ALL_ROLES: { value: AppRole; label: string }[] = [
  { value: "viewer", label: "Viewer" },
  { value: "manager", label: "Manager" },
  { value: "admin", label: "Admin" },
  { value: "super_admin", label: "Super admin" },
]
const ADMIN_ROLES = ALL_ROLES.filter((r) => r.value === "viewer" || r.value === "manager")

/**
 * In the shared demo there is no team to manage: no list is fetched and the
 * page says what it does in a real workspace, with the way there.
 */
export function Users() {
  const { isDemo, user } = useAuth()
  if (isDemo || isDemoEmail(user?.email)) {
    return (
      <div className="relative">
        <PageHead demo />
        <OwnWorkspacePrompt
          title="User management lives in your own workspace"
          body="This is the shared, read-only demo, so there are no people here to manage. In a workspace of your own you invite your team, decide which companies each person may see and what they may do — and the database enforces it."
          points={[
            "Invite teammates by email; they set their own password",
            "Viewer, Manager or Admin — per person",
            "Each person sees only the companies you grant them",
            "Reset passwords and two-factor sign-in, or deactivate access",
          ]}
        />
      </div>
    )
  }
  return <UserAdmin />
}

function UserAdmin() {
  const { role } = useAuth()
  const members = useOrgMembers()
  const superQ = useIsSuperAdmin()
  const isSuper = superQ.data === true

  if (!hasRole(role, "admin")) {
    return (
      <div className="relative">
        <PageHead />
        <div className="shadow-soft rounded-2xl bg-card px-6 py-6 font-mono text-xs leading-relaxed text-muted-foreground ring-1 ring-border">
          User management is admin-only. Your role ({role ?? "—"}) can't reach it — the server enforces this
          too.
        </div>
      </div>
    )
  }

  return (
    <div className="relative">
      <PageHead />

      <div
        className={cn(
          "mb-6 flex items-center gap-2 rounded-2xl px-5 py-3 text-sm ring-1",
          isSuper
            ? "bg-accent/[0.07] text-foreground ring-accent/20"
            : "bg-secondary text-muted-foreground ring-border",
        )}
      >
        {isSuper ? <ShieldCheck className="size-4 text-accent" /> : <ShieldAlert className="size-4" />}
        {isSuper
          ? "Super admin — full control across all companies: invite, assign roles, reset passwords and two-factor, deactivate."
          : "Company admin — you manage the users in your own company: invite teammates, reset their access, deactivate."}
      </div>

      <InvitePanel isSuper={isSuper} />

      <section className="mt-12">
        <h2 className="mb-4 font-mono text-xs tracking-widest text-muted-foreground uppercase">
          {isSuper ? "All users" : "Your company"}
        </h2>
        {members.isLoading ? (
          <LoadingNote label="loading users…" />
        ) : members.error ? (
          <ErrorNote message={members.error.message} />
        ) : (members.data?.length ?? 0) === 0 ? (
          <EmptyNote title="No users to show" hint="Invite a teammate above." />
        ) : (
          <div className="shadow-soft overflow-x-auto rounded-xl bg-card ring-1 ring-border">
            <Table className="min-w-[760px]">
              <TableHeader className="bg-secondary/50">
                <TableRow>
                  <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">User</TableHead>
                  <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">Role</TableHead>
                  <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">
                    Companies
                  </TableHead>
                  <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">
                    Two-factor
                  </TableHead>
                  <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">Status</TableHead>
                  <TableHead className="text-right font-mono text-[11.5px] tracking-wider uppercase">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.data!.map((m) => (
                  <MemberRow key={m.id} member={m} isSuper={isSuper} />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  )
}

/** The demo renders no member list or invite form, so its guide points only at
 *  what is on screen: the card below and the role switch. */
function PageHead({ demo = false }: { demo?: boolean }) {
  return (
    <PageIntro
      title="Users"
      guide={
        demo
          ? [
              [
                "see",
                <>
                  <b>What an admin does here</b> — the four points in the card below.
                </>,
              ],
              [
                "try",
                <>
                  Open the X-ray → RLS: one query run as a Viewer, a Manager and an Admin returns one, two and
                  four companies — the access this page grants, enforced by the database.
                </>,
              ],
            ]
          : [
              [
                "see",
                <>
                  <b>Who has access</b> — everyone in the workspace, their role and the companies they can
                  see.
                </>,
              ],
              [
                "see",
                <>
                  <b>Invite</b> — add a colleague by email and choose exactly which companies they get.
                </>,
              ],
              [
                "try",
                <>
                  Roles are enforced by the database: a viewer can't see another company even by calling the
                  API directly.
                </>,
              ],
            ]
      }
    >
      Invite teammates by email, assign roles and company access, reset passwords and two-factor. New users
      set their own password from an invitation link. Every access change runs through a database function
      that checks your rights first.
    </PageIntro>
  )
}

const inputClass =
  "rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-accent/50"

/** Invite a new user by email. Super → any role/entity; admin → own entity, viewer|manager. */
function InvitePanel({ isSuper }: { isSuper: boolean }) {
  const invite = useInviteUser()
  const { data: allEntities } = useEntities()
  const { data: ownedEntities } = useMyEntities()
  const entities = isSuper ? (allEntities ?? []) : (ownedEntities ?? [])
  const roleOptions = isSuper ? ALL_ROLES : ADMIN_ROLES

  const [email, setEmail] = useState("")
  const [fullName, setFullName] = useState("")
  const [role, setRole] = useState<AppRole>("viewer")
  const [entityId, setEntityId] = useState("")
  const [sent, setSent] = useState<string | null>(null)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim()) return
    if (!isSuper && !entityId) return
    invite.mutate(
      { email: email.trim(), fullName: fullName.trim() || undefined, role, entityId: entityId || undefined },
      {
        onSuccess: (r) => {
          setSent(r.email)
          setEmail("")
          setFullName("")
        },
      },
    )
  }

  return (
    <section className="shadow-soft rounded-xl bg-card p-6 ring-1 ring-border md:p-7">
      <div className="flex items-center gap-2">
        <UserPlus className="size-4 text-accent" />
        <h2 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Invite a user</h2>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        They receive an email invitation and set their own password — nothing to hand over.
      </p>
      <form onSubmit={submit} className="mt-5 grid gap-4 md:items-end @min-[600px]:grid-cols-5">
        <div className="space-y-1.5 md:col-span-2">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">Email</Label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="person@example.com"
            className={cn(inputClass, "w-full")}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">Full name</Label>
          <input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="optional"
            className={cn(inputClass, "w-full")}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">Role</Label>
          <SimpleSelect
            size="default"
            className="w-full"
            aria-label="Role"
            value={role}
            onValueChange={(v) => setRole(v as AppRole)}
            options={roleOptions}
          />
        </div>
        <Button
          type="submit"
          className="font-mono"
          disabled={invite.isPending || !email.trim() || (!isSuper && !entityId)}
        >
          <UserPlus className="size-4" /> {invite.isPending ? "Inviting…" : "Invite"}
        </Button>
        <div className="space-y-1.5 md:col-span-2">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">
            {isSuper ? "Add to company (optional)" : "Your company"}
          </Label>
          <SimpleSelect
            size="default"
            className="w-full"
            aria-label="Company"
            placeholder={isSuper ? "none" : "select…"}
            value={entityId}
            onValueChange={setEntityId}
            options={entities.map((e) => ({ value: e.id, label: e.name }))}
          />
        </div>
      </form>

      {invite.isError && (
        <p role="alert" className="mt-3 font-mono text-xs text-destructive">
          {(invite.error as Error).message}
        </p>
      )}
      {sent && (
        <p className="mt-4 rounded-xl bg-accent/[0.07] px-4 py-3 font-mono text-xs text-foreground ring-1 ring-accent/20">
          ✓ Invitation sent to {sent}. They'll get an email to set their password.
        </p>
      )}
    </section>
  )
}

function MemberRow({ member: m, isSuper }: { member: OrgMember; isSuper: boolean }) {
  const setRole = useSetMemberRole()
  const setActive = useSetUserActive()
  const resetPw = useResetPassword()
  const resetMfa = useResetMfa()
  const removeMember = useRemoveMember()
  const myEntities = useMyEntities()
  const ownedIds = useMemo(() => new Set((myEntities.data ?? []).map((e) => e.id)), [myEntities.data])

  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)

  const roleOptions = isSuper ? ALL_ROLES : ADMIN_ROLES
  // Entities a scoped admin may remove this user from (owned ∩ user's).
  const removableEntities = m.entities.filter((e) => ownedIds.has(e.id))
  const canEditRole = m.can_manage
  const notice = [resetPw.error, resetMfa.error, setRole.error, setActive.error, removeMember.error]
    .filter(Boolean)
    .map((e) => (e as Error).message)

  return (
    <>
      <TableRow className={cn(!m.is_active && "opacity-50")}>
        <TableCell>
          <div className="font-medium">{m.full_name ?? m.email.split("@")[0]}</div>
          <div className="font-mono text-[12.5px] text-muted-foreground">
            {m.email}
            {m.is_self && " · you"}
          </div>
        </TableCell>
        <TableCell>
          {canEditRole ? (
            <SimpleSelect
              size="sm"
              className="w-32"
              aria-label={`Role for ${m.email}`}
              value={m.role}
              onValueChange={(v) => setRole.mutate({ userId: m.id, role: v as AppRole })}
              options={roleOptions}
            />
          ) : (
            <Badge className="rounded-full font-mono text-[11.5px] tracking-wider uppercase">{m.role}</Badge>
          )}
        </TableCell>
        <TableCell className="max-w-[18rem] font-mono text-[12.5px] leading-snug whitespace-normal text-muted-foreground">
          {m.entities.length ? m.entities.map((e) => shortCompanyName(e.name)).join(", ") : "—"}
        </TableCell>
        <TableCell>
          {m.mfa_verified ? (
            <Badge className="rounded-full bg-signal font-mono text-[11.5px] tracking-wider text-signal-foreground uppercase">
              On
            </Badge>
          ) : (
            <span className="font-mono text-[12.5px] text-muted-foreground">off</span>
          )}
        </TableCell>
        <TableCell>
          <span className={cn("font-mono text-[12.5px]", m.is_active ? "text-accent" : "text-destructive")}>
            {m.is_active ? "active" : "disabled"}
          </span>
        </TableCell>
        <TableCell className="text-right">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {m.can_manage && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  className="font-mono text-[11.5px]"
                  disabled={resetPw.isPending}
                  onClick={() => resetPw.mutate(m.id)}
                >
                  <KeyRound className="size-3.5" /> Password
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="font-mono text-[11.5px]"
                  disabled={resetMfa.isPending || !m.mfa_verified}
                  onClick={() => resetMfa.mutate(m.id)}
                  title={
                    m.mfa_verified
                      ? "Reset MFA — removes the user's authenticator so they can re-enrol"
                      : "This user has no MFA to reset. Turning MFA on can only be done by the user themselves (Account → Two-factor)."
                  }
                >
                  <Smartphone className="size-3.5" /> Reset MFA
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className={cn("font-mono text-[11.5px]", m.is_active && "text-destructive")}
                  disabled={setActive.isPending}
                  onClick={() => setActive.mutate({ userId: m.id, active: !m.is_active })}
                >
                  <Power className="size-3.5" /> {m.is_active ? "Disable" : "Enable"}
                </Button>
                {!isSuper &&
                  removableEntities.length > 0 &&
                  (confirmRemove ? (
                    <span className="flex items-center gap-1">
                      <SimpleSelect
                        size="sm"
                        className="w-28"
                        aria-label="Remove from company"
                        value={confirmRemove}
                        onValueChange={setConfirmRemove}
                        options={removableEntities.map((e) => ({ value: e.id, label: e.name }))}
                      />
                      <button
                        onClick={() => {
                          removeMember.mutate({ entityId: confirmRemove, userId: m.id })
                          setConfirmRemove(null)
                        }}
                        className="rounded-md bg-destructive/15 px-2 py-1 font-mono text-[11.5px] tracking-wider text-destructive uppercase"
                      >
                        Remove
                      </button>
                      <button
                        onClick={() => setConfirmRemove(null)}
                        className="rounded-md p-1 text-muted-foreground hover:bg-foreground/[0.05]"
                      >
                        <X className="size-3.5" />
                      </button>
                    </span>
                  ) : (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="font-mono text-[11.5px] text-destructive"
                      onClick={() => setConfirmRemove(removableEntities[0].id)}
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </Button>
                  ))}
              </>
            )}
          </div>
        </TableCell>
      </TableRow>

      {(resetPw.isSuccess || resetMfa.isSuccess || notice.length > 0) && (
        <TableRow>
          <TableCell colSpan={6} className="bg-secondary/30">
            {resetPw.isSuccess && (
              <p className="font-mono text-[12.5px] text-accent">✓ Recovery email sent to {m.email}.</p>
            )}
            {resetMfa.isSuccess && (
              <p className="font-mono text-[12.5px] text-accent">
                ✓ MFA reset — {resetMfa.data} factor(s) removed.
              </p>
            )}
            {notice.map((msg, i) => (
              <p key={i} className="font-mono text-[12.5px] text-destructive">
                {msg}
              </p>
            ))}
          </TableCell>
        </TableRow>
      )}
    </>
  )
}
