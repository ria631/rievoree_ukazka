#!/usr/bin/env node
// Runs the data flows a browser test can't reach, against the LOCAL stack
// (`supabase start`), with a fresh account each time:
//
//   sign up → sample books → password-reset email in Mailpit
//   CSV upload → review → approve → loaded · same file again → duplicate
//   unusual amounts → flagged → reject · looser rules → recheck → no flags
//   Excel upload → approve · signed webhook · spreadsheet link
//   auto-approve: a clean month loads by itself
//
// Every step goes through the same Edge Functions, Storage calls and RPCs the
// app uses, and the files are read by the same parser as the browser. One hop
// is simulated: the local database can't fetch a Google Sheet from the
// internet, so the link's HTTP answer is written into pg_net's response table
// and the app's own collect_url_sync processes it.
//
//   supabase start && node scripts/local-e2e-dataflows.mjs
//
// It never talks to a remote project: it refuses an API URL that isn't local.
import { execFileSync } from "node:child_process"
import { createHmac, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { createClient } from "@supabase/supabase-js"
import ExcelJS from "exceljs"
import { parseCsvGrid, rowsFromGrid } from "../supabase/functions/_shared/csv.ts"
import { readXlsxGrid } from "../src/lib/data/readXlsx.ts"

const env = localEnv()
const API = env.API_URL
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(API ?? "")) {
  fail(`API_URL must be the local stack (got ${API ?? "nothing"}). Run \`supabase start\` first.`)
}
const projectId = /^project_id\s*=\s*"([^"]+)"/m.exec(readFileSync("supabase/config.toml", "utf8"))?.[1]
const DB_CONTAINER = `supabase_db_${projectId}`

const anonKey = env.ANON_KEY
const user = createClient(API, anonKey, { auth: { persistSession: false } })

const email = `flows-${Date.now()}@example.com`
const password = randomBytes(12).toString("hex")
let entityId = ""
let rules = {}
let passed = 0

await step("sign up with email and password", async () => {
  const { data, error } = await user.auth.signUp({ email, password })
  if (error) throw error
  if (!data.session)
    throw new Error("no session: local email confirmation must be off (supabase/config.toml)")
  return email
})

await step("first sign-in sets up a company with two years of sample books", async () => {
  const out = rpcData(await user.rpc("provision_account", { p_mode: "demo", p_role: "manager" }))
  entityId = out.entity_id
  const months = sql(
    `select count(distinct period) from public.journal_entries where entity_id = '${entityId}'`,
  )
  if (Number(months) < 12) throw new Error(`expected sample history, found ${months} months`)
  return `${months} months of history`
})

await step("password-reset email reaches the inbox (Mailpit)", async () => {
  const { error } = await user.auth.resetPasswordForEmail(email, {
    redirectTo: "http://localhost:4173/reset-password",
  })
  if (error?.status === 429) return "skipped: the local email limit (2 an hour) is used up"
  if (error) throw error
  const subject = await poll(async () => {
    const res = await fetch(`${env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const body = await res.json()
    return body.messages?.[0]?.Subject ?? null
  }, "no email arrived")
  return `“${subject}”`
})

const effective = sql(
  `select coalesce((select rules from public.validation_rulesets where entity_id = '${entityId}' and is_active),
                   (select rules from public.validation_rulesets where entity_id is null and is_active))::text`,
)
rules = JSON.parse(effective)

// The sample books' last month, as journal lines: each test file is that month
// moved forward, so its amounts sit inside the history the anomaly check uses.
const lastMonth = sql(`select max(period) from public.journal_entries where entity_id = '${entityId}'`)
const baseLines = sql(
  `select a.code || '|' || coalesce(je.description, '') || '|' || je.debit || '|' || je.credit
   from public.journal_entries je join public.accounts a on a.id = je.account_id
   where je.entity_id = '${entityId}' and je.period = '${lastMonth}' order by je.id`,
)
  .split("\n")
  .map((l) => {
    const [code, description, debit, credit] = l.split("|")
    return { code, description: description.replace(/,/g, " "), debit: Number(debit), credit: Number(credit) }
  })
const month = (n) => {
  const d = new Date(`${lastMonth}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}
const linesFor = (ym, { spike = 1, tag = "" } = {}) =>
  baseLines.map((l, i) => ({
    ...l,
    date: `${ym}-15`,
    description: `${l.description}${tag}`,
    debit: i === 0 ? l.debit * spike : l.debit,
    credit: i === 0 ? l.credit * spike : l.credit,
  }))
const toCsv = (lines) =>
  [
    "account,date,description,debit,credit",
    ...lines.map((l) => `${l.code},${l.date},${l.description},${l.debit},${l.credit}`),
  ].join("\n")
const csvRows = (text) => rowsFromGrid(parseCsvGrid(text), parserOptions()).rows

const m1 = month(1),
  m2 = month(2),
  m3 = month(3),
  m4 = month(4),
  m5 = month(5)
const cleanCsv = toCsv(linesFor(m1))
let cleanBatch = ""

await step(`CSV upload (${m1}) reaches review with no flags`, async () => {
  const res = await upload(`ledger-${m1}.csv`, Buffer.from(cleanCsv), m1, csvRows(cleanCsv))
  if (res.status !== "created") throw new Error(`upload answered ${JSON.stringify(res)}`)
  cleanBatch = res.batch_id
  const b = await batchWhen(cleanBatch, (b) => b.status === "awaiting_review")
  if (b.stats?.flagged_accounts !== 0) throw new Error(`expected no flags, got ${JSON.stringify(b.stats)}`)
  return `${b.stats.rows_valid} of ${b.stats.rows_total} rows valid`
})

await step("the load preview balances and Approve loads the month", async () => {
  const p = rpcData(await user.rpc("batch_load_preview", { p_batch_id: cleanBatch }))
  if (!p.balanced || p.errors !== 0 || p.stopped !== 0) throw new Error(`preview: ${JSON.stringify(p)}`)
  rpcData(await user.rpc("approve_batch", { p_batch_id: cleanBatch }))
  await batchWhen(cleanBatch, (b) => b.status === "loaded")
  const n = sql(`select count(*) from public.journal_entries where batch_id = '${cleanBatch}'`)
  if (Number(n) !== p.rows) throw new Error(`loaded ${n} lines, preview said ${p.rows}`)
  return `${n} lines in the books, debits = credits`
})

await step("the same file again is a duplicate (409), nothing new is created", async () => {
  const res = await upload(`ledger-${m1} (copy).csv`, Buffer.from(cleanCsv), m1, csvRows(cleanCsv))
  if (res.status !== "duplicate" || res.batch_id !== cleanBatch)
    throw new Error(`answered ${JSON.stringify(res)}`)
  return "points at the first upload"
})

let flagged = ""
await step(`unusual amounts (${m2}) are flagged, Reject keeps them out`, async () => {
  const text = toCsv(linesFor(m2, { spike: 40 }))
  const res = await upload(`ledger-${m2}.csv`, Buffer.from(text), m2, csvRows(text))
  const b = await batchWhen(res.batch_id, (b) => b.status === "awaiting_review")
  if (!(b.stats?.flagged_accounts >= 1)) throw new Error(`expected flags, got ${JSON.stringify(b.stats)}`)
  rpcData(await user.rpc("reject_batch", { p_batch_id: res.batch_id }))
  await batchWhen(res.batch_id, (b) => b.status === "rejected")
  const n = sql(`select count(*) from public.journal_entries where batch_id = '${res.batch_id}'`)
  if (n !== "0") throw new Error(`${n} lines reached the books`)
  return `${b.stats.flagged_accounts} account(s) flagged, nothing loaded`
})

await step("looser rules, then Recheck clears the flags", async () => {
  const text = toCsv(linesFor(m2, { spike: 40, tag: " (re-sent)" }))
  const res = await upload(`ledger-${m2}-v2.csv`, Buffer.from(text), m2, csvRows(text))
  flagged = res.batch_id
  const before = await batchWhen(flagged, (b) => b.status === "awaiting_review")
  if (!(before.stats?.flagged_accounts >= 1)) throw new Error("expected flags before the recheck")
  rpcData(
    await user.rpc("set_entity_ruleset", {
      p_entity_id: entityId,
      p_rules: { ...rules, zscore: { ...rules.zscore, threshold: 100 } },
    }),
  )
  rpcData(await user.rpc("recheck_batch", { p_batch_id: flagged }))
  const after = await batchWhen(
    flagged,
    (b) => b.status === "awaiting_review" && b.stats?.flagged_accounts === 0,
  )
  rpcData(await user.rpc("reject_batch", { p_batch_id: flagged }))
  rpcData(await user.rpc("set_entity_ruleset", { p_entity_id: entityId, p_rules: rules }))
  return `${before.stats.flagged_accounts} → ${after.stats.flagged_accounts} flags`
})

await step(`Excel upload (${m2}) is read like the browser reads it and loads`, async () => {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet("Ledger")
  ws.addRow(["Account", "Date", "Description", "Debit", "Credit"])
  for (const l of linesFor(m2))
    ws.addRow([l.code, new Date(`${l.date}T00:00:00Z`), l.description, l.debit, l.credit])
  const bytes = Buffer.from(await wb.xlsx.writeBuffer())
  const grid = await readXlsxGrid(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const rows = rowsFromGrid(grid, parserOptions()).rows
  if (rows.length !== baseLines.length || rows.some((r) => !r.txn_date?.startsWith(m2))) {
    throw new Error("the workbook did not read back into the same rows")
  }
  const res = await upload(`ledger-${m2}.xlsx`, bytes, m2, rows)
  await batchWhen(res.batch_id, (b) => b.status === "awaiting_review" && b.stats?.flagged_accounts === 0)
  rpcData(await user.rpc("approve_batch", { p_batch_id: res.batch_id }))
  await batchWhen(res.batch_id, (b) => b.status === "loaded")
  return `${rows.length} rows, dates read from Excel date cells`
})

await step(
  `signed webhook (${m3}): a wrong signature is refused, the right one lands in review`,
  async () => {
    const conn = rpcData(
      await user.rpc("create_connector", {
        p_entity_id: entityId,
        p_kind: "webhook",
        p_name: "Accounting system",
      }),
    )
    const body = JSON.stringify({ period: `${m3}-01`, csv: toCsv(linesFor(m3)) })
    const send = (secret) =>
      fetch(`${API}/functions/v1/connector-webhook?id=${conn.id}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
        },
        body,
      })
    const bad = await send("not-the-secret")
    if (bad.status !== 401) throw new Error(`a wrong signature answered ${bad.status}`)
    const good = await send(conn.webhook_secret)
    const out = await good.json()
    if (good.status !== 201) throw new Error(`answered ${good.status} ${JSON.stringify(out)}`)
    await batchWhen(out.batch_id, (b) => b.status === "awaiting_review")
    const again = await send(conn.webhook_secret)
    if (again.status !== 200) throw new Error(`the same delivery again answered ${again.status}`)
    return "401 → 201 → 200 duplicate"
  },
)

await step(`spreadsheet link (${m4}): only known hosts, and a sync lands in review`, async () => {
  const refused = await user.rpc("create_connector", {
    p_entity_id: entityId,
    p_kind: "url",
    p_name: "Somewhere",
    p_config: { url: "https://example.com/ledger.csv" },
  })
  if (!refused.error) throw new Error("a link to an unknown host was accepted")
  const conn = rpcData(
    await user.rpc("create_connector", {
      p_entity_id: entityId,
      p_kind: "url",
      p_name: "Monthly sheet",
      p_config: { url: "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=0" },
    }),
  )
  const stored = sql(`select config->>'url' from public.connectors where id = '${conn.id}'`)
  if (!stored.includes("format=csv")) throw new Error(`the link was not turned into a CSV export: ${stored}`)
  const { request_id } = rpcData(await user.rpc("sync_url_connector", { p_id: conn.id }))
  const csv = toCsv(linesFor(m4)).replace(/\$/g, "")
  sql(`delete from net.http_request_queue where id = ${request_id};
       delete from net._http_response where id = ${request_id};
       insert into net._http_response (id, status_code, content_type, headers, content, timed_out, error_msg)
       values (${request_id}, 200, 'text/csv', '{}', $csv$${csv}$csv$, false, null);`)
  const out = rpcData(await user.rpc("collect_url_sync", { p_request_id: request_id }))
  if (out.status !== "created" || !out.batch_id) throw new Error(`the sync answered ${JSON.stringify(out)}`)
  await batchWhen(out.batch_id, (b) => b.status === "awaiting_review")
  return "unknown host refused · Google link stored as CSV export · fetched file in review"
})

await step(`auto-approve: a clean month (${m5}) loads with no click`, async () => {
  rpcData(
    await user.rpc("set_entity_ruleset", {
      p_entity_id: entityId,
      p_rules: { ...rules, auto_approve: true },
    }),
  )
  const text = toCsv(linesFor(m5))
  const res = await upload(`ledger-${m5}.csv`, Buffer.from(text), m5, csvRows(text))
  await batchWhen(res.batch_id, (b) => b.status === "loaded")
  return "loaded by itself"
})

console.log(`\n${passed} flows passed (${email}, local only)`)

// ---------------------------------------------------------------------------

/** The browser's upload path: signed URL → Storage → finalize → stage rows. */
async function upload(fileName, bytes, ym, rows) {
  const created = await user.functions.invoke("ingest-submit", {
    body: { action: "create", entity_id: entityId, file_name: fileName },
  })
  if (created.error) throw new Error(`create: ${await errorText(created.error)}`)
  const { object_key, storage_path, token } = created.data
  const up = await user.storage.from("ingest").uploadToSignedUrl(object_key, token, bytes)
  if (up.error) throw up.error
  const fin = await user.functions.invoke("ingest-submit", {
    body: { action: "finalize", entity_id: entityId, storage_path, file_name: fileName, period: `${ym}-01` },
  })
  if (fin.error) {
    const body = await fin.error.context?.json?.().catch(() => null)
    if (body?.status === "duplicate") return body
    throw new Error(`finalize: ${body?.error ?? fin.error.message}`)
  }
  rpcData(await user.rpc("process_uploaded_rows", { p_batch_id: fin.data.batch_id, p_rows: rows }))
  return fin.data
}

async function batchWhen(id, ok) {
  let last = null
  return poll(
    async () => {
      const { data, error } = await user.from("ingest_batches").select("status, stats").eq("id", id).single()
      if (error) throw error
      last = data
      return ok(data) ? data : null
    },
    () => `batch ${id} stayed at ${JSON.stringify(last)}`,
  )
}

async function poll(fn, message, ms = 15000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error(typeof message === "function" ? message() : message)
}

function parserOptions() {
  return { aliases: rules.header_aliases, dateFormats: rules.date_formats, amountMode: rules.amount_mode }
}

function rpcData({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

async function errorText(err) {
  const body = await err.context?.json?.().catch(() => null)
  return body?.error ?? err.message
}

function sql(query) {
  return execFileSync(
    "docker",
    ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-tAX", "-v", "ON_ERROR_STOP=1"],
    {
      input: query,
      encoding: "utf8",
    },
  ).trim()
}

async function step(name, fn) {
  try {
    const detail = await fn()
    passed++
    console.log(`✓ ${name}${detail ? ` — ${detail}` : ""}`)
  } catch (e) {
    fail(`${name}\n  ${e instanceof Error ? e.message : String(e)}`)
  }
}

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

/** API_URL, ANON_KEY and MAILPIT_URL from `supabase status`, or the environment. */
function localEnv() {
  const out = { ...process.env }
  try {
    const text = execFileSync("supabase", ["status", "-o", "env"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    for (const line of text.split("\n")) {
      const m = /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim())
      if (m) out[m[1]] ??= m[2]
    }
  } catch {
    // No CLI on PATH: rely on the environment.
  }
  return out
}
