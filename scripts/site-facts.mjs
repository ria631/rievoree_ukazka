// The counts the landing page and the README quote: tests and migrations.
//   node scripts/site-facts.mjs           rewrites src/lib/siteFacts.json
//   node scripts/site-facts.mjs --check   fails if that file or a README number
//                                         is out of date (CI runs this)
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = new URL("..", import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), "utf8")
const files = (dir, re) =>
  readdirSync(join(root, dir))
    .filter((f) => re.test(f))
    .map((f) => `${dir}/${f}`)
const sum = (paths, re) =>
  paths.reduce((n, p) => n + [...read(p).matchAll(re)].reduce((k, m) => k + (m[1] ? Number(m[1]) : 1), 0), 0)

function unitTests() {
  const out = join(mkdtempSync(join(tmpdir(), "site-facts-")), "vitest.json")
  execFileSync("npx", ["vitest", "run", "--reporter=json", `--outputFile=${out}`], {
    cwd: root,
    stdio: "ignore",
  })
  return JSON.parse(readFileSync(out, "utf8")).numTotalTests
}

const facts = {
  // Every pgTAP file declares its assertion count: select plan(N);
  pgtap: sum(files("supabase/tests", /\.sql$/), /\bplan\(\s*(\d+)\s*\)/g),
  unit: unitTests(),
  // The Deno suites CI runs: the worker, the shared file reader and the demo sign-in.
  deno: sum(
    [
      ...files("worker/src", /\.test\.ts$/),
      ...files("supabase/functions/_shared", /_test\.ts$/),
      ...files("supabase/functions/demo-session", /_test\.ts$/),
    ],
    /\bDeno\.test\(/g,
  ),
  migrations: files("supabase/migrations", /\.sql$/).length,
}

const target = "src/lib/siteFacts.json"
const json = JSON.stringify(facts, null, 2) + "\n"

if (!process.argv.includes("--check")) {
  writeFileSync(join(root, target), json)
  console.log(json.trim())
  process.exit(0)
}

const problems = []
if (read(target) !== json) problems.push(`${target} is out of date: run node scripts/site-facts.mjs`)

// Every number the README quotes next to these words must match.
const readme = read("README.md")
const quoted = [
  [/(\d+) migrations/g, "migrations"],
  [/(\d+) pgTAP assertions/g, "pgtap"],
  [/pgTAP \((\d+)\)/g, "pgtap"],
  [/(\d+) vitest tests/g, "unit"],
  [/(\d+) Deno tests/g, "deno"],
]
for (const [re, key] of quoted) {
  const found = [...readme.matchAll(re)]
  if (!found.length) problems.push(`README.md no longer says "${re.source}"`)
  for (const m of found)
    if (Number(m[1]) !== facts[key]) problems.push(`README.md says "${m[0]}", the repo has ${facts[key]}`)
}

if (problems.length) {
  console.error(problems.join("\n"))
  process.exit(1)
}
console.log(
  `✓ site facts: ${facts.pgtap} pgTAP, ${facts.unit} unit, ${facts.deno} Deno, ${facts.migrations} migrations`,
)
