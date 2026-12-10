#!/usr/bin/env node
// Verifies every element → code mapping the X-ray relies on:
//   1. each `focus` needle in src/components/xray/codeMap.ts exists in its file,
//   2. each SQL tab cut (src/components/xray/sqlEntries.ts) starts and ends in its file,
//   3. each file those point at is registered in src/components/xray/sources.ts,
//   4. each data-tour id in the map is actually present somewhere in src/.
// So "show me the code of this element" can never open on nothing.
// Node 22.18+ loads the two .ts modules directly (type stripping).
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

const root = new URL("..", import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), "utf8")
const { CODE_MAP } = await import("../src/components/xray/codeMap.ts")
const { SQL_ENTRIES } = await import("../src/components/xray/sqlEntries.ts")

const src = read("src/components/xray/codeMap.ts")
const sources = read("src/components/xray/sources.ts")
const idRe = /^\s*"([\w-]+)":\s*\{\s*title:/gm

let failures = 0
let checked = 0
const fileText = (file) => {
  try {
    return read(file)
  } catch {
    console.error(`✗ missing file: ${file}`)
    failures++
    return null
  }
}
const registered = (file) => {
  if (!sources.includes(`"${file}"`)) {
    console.error(`✗ not registered in sources.ts: ${file}`)
    failures++
  }
}

for (const [id, target] of Object.entries(CODE_MAP)) {
  for (const { file, focus } of target.refs) {
    checked++
    const text = fileText(file)
    if (text == null) continue
    if (!text.includes(focus)) {
      console.error(`✗ ${id}: needle not found in ${file}: ${focus}`)
      failures++
    }
    registered(file)
  }
}

for (const entry of SQL_ENTRIES) {
  for (const cut of entry.cuts) {
    checked++
    const text = fileText(cut.file)
    if (text == null) continue
    registered(cut.file)
    const lines = text.split("\n")
    const a = lines.findIndex((l) => l.includes(cut.from))
    if (a < 0) {
      console.error(`✗ SQL ${entry.target}: start not found in ${cut.file}: ${cut.from}`)
      failures++
      continue
    }
    const ends = lines
      .slice(a)
      .some((l) => (typeof cut.to === "string" ? l.includes(cut.to) : cut.to.test(l)))
    if (!ends) {
      console.error(`✗ SQL ${entry.target}: no end after ${cut.from} in ${cut.file}`)
      failures++
    }
  }
}

// Anchors: the id must appear as data-tour="id" / tour="id" in real UI code
// (not counting the map itself or the tour script that references it).
const ui = []
const walk = (d) => {
  for (const f of readdirSync(join(root, d))) {
    const p = join(d, f)
    if (statSync(join(root, p)).isDirectory()) walk(p)
    else if (/\.tsx$/.test(f) && !/codeMap|Tour|tour\//.test(p)) ui.push(read(p))
  }
}
walk("src")
const corpus = ui.join("\n")
// Anchors built from a template (e.g. the X-ray tab body: data-tour={`xray-${tab}`}).
const DYNAMIC = [[/^xray-(calls|rls|sql|pipeline|code|arch)$/, "data-tour={`xray-${tab}`}"]]
for (const m of src.matchAll(idRe)) {
  const id = m[1]
  const dyn = DYNAMIC.find(([re]) => re.test(id))
  const conditional = corpus.includes(`? "${id}" : undefined`) // data-tour={cond ? "id" : undefined}
  if (
    dyn
      ? !corpus.includes(dyn[1])
      : !conditional && !corpus.includes(`data-tour="${id}"`) && !corpus.includes(`tour="${id}"`)
  ) {
    console.error(`✗ data-tour anchor not found in UI: ${id}`)
    failures++
  }
}

// The tour script: every spotlight target / cursor action / live source must be a
// real anchor, and every "Show the code" key must exist in the map.
const steps = read("src/components/tour/steps.tsx")
const mapKeys = new Set([...src.matchAll(idRe)].map((m) => m[1]))
const TEMPLATED = [
  /^xray-(calls|rls|sql|pipeline|code|arch)$/,
  /^xray-tab-/,
  /^rls-run-/,
  /^nav-/,
  /^role-(viewer|manager)$/,
  /^(roll-status|rp-kind|fc-scenario|cf-view)-[\w-]+$/,
  /^jr-type-/,
]
const TEMPLATE_SRC = [
  "data-tour={`xray-${tab}`}",
  "data-tour={`xray-tab-${t.id}`}",
  "data-tour={`rls-run-${label.toLowerCase()}`}",
  "data-tour={`nav-${item.to.slice(1)}`}",
  "data-tour={`role-${r.label.toLowerCase()}`}",
  "data-tour={tour ? `${tour}-${o.value}` : undefined}",
  "data-tour={`jr-type-${d.key}`}",
]
for (const t of TEMPLATE_SRC)
  if (!corpus.includes(t)) {
    console.error(`✗ templated anchor missing: ${t}`)
    failures++
  }
const allUi = corpus
for (const m of steps.matchAll(/\b(target|to|spot|live):\s*"([\w-]+)"/g)) {
  const id = m[2]
  if (TEMPLATED.some((re) => re.test(id))) continue
  const conditional = allUi.includes(`? "${id}" : undefined`) // data-tour={cond ? "id" : undefined}
  if (!conditional && !allUi.includes(`data-tour="${id}"`) && !allUi.includes(`tour="${id}"`)) {
    console.error(`✗ tour ${m[1]} anchor not in UI: ${id}`)
    failures++
  }
}
for (const m of steps.matchAll(/\bcode:\s*"([\w-]+)"/g)) {
  if (!mapKeys.has(m[1])) {
    console.error(`✗ tour code key not in codeMap: ${m[1]}`)
    failures++
  }
}

if (failures) {
  console.error(`\n${failures} code-map problem(s).`)
  process.exit(1)
}
console.log(`✓ code map: ${checked} references, every one points at real, registered code`)
