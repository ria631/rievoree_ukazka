import { useState } from "react"
import { PageIntro } from "@/components/report/Kit"
import { useAuth } from "@/lib/auth/useAuth"
import { OwnWorkspacePrompt } from "@/components/OwnWorkspacePrompt"
import { isDemoEmail } from "@/lib/auth/demo"
import { useEntities } from "@/lib/data/useEntities"
import { IngestRules } from "@/components/IngestRules"
import { ChartEditor } from "@/components/ChartEditor"
import { hasRole } from "@/app/nav"
import { UploadForm } from "./ingest/UploadForm"
import { BatchList } from "./ingest/BatchList"

/**
 * Upload data: the three-step upload form (ingest/UploadForm), the batches
 * waiting for review or loaded (ingest/BatchList), and the company's checking
 * rules and chart of accounts folded under Advanced settings. Uploading and
 * approving are for managers and admins; the database enforces it as well.
 */
export function Ingest() {
  const { role, isDemo: demoFlag, user } = useAuth()
  const isDemo = demoFlag || isDemoEmail(user?.email)
  const canManage = hasRole(role, "manager")
  const { data: entities } = useEntities()
  const [entityId, setEntityId] = useState("")
  const names = new Map((entities ?? []).map((e) => [e.id, e.name]))

  return (
    <div className="relative">
      <PageIntro
        title="Upload data"
        guide={[
          [
            "see",
            <>
              <b>Your uploads</b> (below) show <b>Done</b>, <b>Needs review</b> or <b>Failed</b> — click one
              to see what was checked.
            </>,
          ],
          [
            "try",
            <>
              No file at hand? Use <b>Download a sample file</b> in step 2.
            </>,
          ],
        ]}
      >
        Upload a company's monthly bookkeeping file in three steps. Every row is checked, anything unusual
        waits for your approval, and then the reports update.
      </PageIntro>

      {isDemo && (
        <OwnWorkspacePrompt
          compact
          title="This is a demo — files never leave your browser"
          body="Try the form with the sample file: it is read and checked here, and nothing is sent or saved. To upload for real, create an account. Your data then stays in your own private workspace, visible only to people you invite."
        />
      )}

      {/* Upload — only managers/admins may submit (submit_batch enforces it too).
          In the shared demo the form stays (the guided tour walks through it)
          and ends in a preview; the database would refuse the write anyway. */}
      {!canManage ? (
        <div className="shadow-soft rounded-2xl bg-card px-6 py-6 font-mono text-xs leading-relaxed text-muted-foreground ring-1 ring-border">
          Your role is read-only — uploading and approving batches is for managers and admins. The server
          enforces this regardless of the UI.
        </div>
      ) : (
        <UploadForm entities={entities ?? []} entityId={entityId} onEntity={setEntityId} isDemo={isDemo} />
      )}

      <BatchList names={names} canManage={canManage} />

      {/* Advanced: how strict the checks are + the chart of accounts — folded away. */}
      {canManage && !entityId && (
        <p className="mt-12 rounded-2xl bg-card/50 px-5 py-4 text-sm text-muted-foreground ring-1 ring-border">
          <b className="text-foreground">Advanced settings</b> — how strict the checks are and the company's
          accounts — appear here once you pick a company in step 1, together with the automatic-approval
          switch.
        </p>
      )}
      {canManage && entityId && (
        <details className="group mt-12 rounded-2xl bg-card/50 ring-1 ring-border open:bg-card/70">
          <summary className="cursor-pointer list-none px-5 py-4 text-sm font-semibold text-foreground select-none">
            <span className="mr-2 inline-block transition group-open:rotate-90">›</span>
            Advanced settings for {names.get(entityId) ?? "this company"}
            <span className="ml-2 font-normal text-muted-foreground">
              — how strict the checks are, and the chart of accounts
            </span>
          </summary>
          <div className="px-5 pb-5">
            <IngestRules key={entityId} entityId={entityId} entityName={names.get(entityId)} />
            <ChartEditor entityId={entityId} entityName={names.get(entityId)} />
          </div>
        </details>
      )}
    </div>
  )
}
