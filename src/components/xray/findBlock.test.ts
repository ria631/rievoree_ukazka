import { describe, expect, it } from "vitest"
import { CODE_MAP } from "./codeMap"
import { findBlock } from "./findBlock"

const FILES = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "/supabase/migrations/*.sql", "/supabase/functions/**/*.ts"],
  { query: "?raw", import: "default", eager: true },
)
const read = (file: string) => FILES[`/${file}`] ?? ""
const langOf = (file: string): "sql" | "ts" => (file.endsWith(".sql") ? "sql" : "ts")

describe("findBlock", () => {
  it("takes a function to its closing brace, past strings, templates and comments", () => {
    const lines = [
      "export function f(a: { x: number }) {",
      "  const s = `}${a.x}{`",
      "  const t = '}' // }",
      "  /* } */",
      "  return s + t",
      "}",
      "const after = 1",
    ]
    expect(findBlock(lines, "export function f")).toEqual([0, 5])
  })

  it("takes a JSX element to its closing tag", () => {
    const lines = ["  <div", '    data-tour="x"', "  >", "    <p>it's {n}</p>", "  </div>", "  <span />"]
    expect(findBlock(lines, 'data-tour="x"')).toEqual([0, 4])
  })

  it("ends a one-line statement on its line", () => {
    expect(findBlock(["const dscr = noi / debt", "const next = 2"], "const dscr =")).toEqual([0, 0])
  })

  it("takes a SQL statement past a $$ body to its semicolon", () => {
    const lines = [
      "create function f() returns int as $$",
      "  select 1; -- inner",
      "$$ language sql;",
      "select 2;",
    ]
    expect(findBlock(lines, "create function f", "sql")).toEqual([0, 2])
  })

  it("takes a SQL section to the next section at its level", () => {
    const lines = [
      "  -- -------- one --------",
      "  insert into a values (1);",
      "",
      "  insert into b values (2);",
      "  -- -------- two --------",
      "  insert into c values (3);",
    ]
    expect(findBlock(lines, "-- -------- one", "sql")).toEqual([0, 3])
  })

  it("returns null for a missing needle", () => {
    expect(findBlock(["a"], "zzz")).toBeNull()
  })
})

// Every element → code mapping must highlight a real block, not a stray line.
// These needles point at a short statement on purpose.
const SHORT = new Set([
  "const dscr =",
  "const buffer =",
  "constraint journal_entries_amounts_valid",
  "timingSafeEqual(signature",
])

describe("code map blocks", () => {
  const refs = Object.values(CODE_MAP).flatMap((t) => t.refs)
  it.each(refs.map((r) => [`${r.file} · ${r.focus}`, r] as const))("%s", (_name, ref) => {
    const lines = read(ref.file).split("\n")
    const block = findBlock(lines, ref.focus, langOf(ref.file))
    expect(block, "needle not found").not.toBeNull()
    const [a, b] = block!
    const first = lines.slice(a, b + 1).find((l: string) => !/^\s*(\/\/|\/\*|\*|--)/.test(l)) ?? ""
    if (/\bfunction\b.*\{\s*$|=>\s*\{\s*$/.test(first)) expect(lines[b].trim()).toMatch(/^\}/)
    if (/^\s*<[A-Za-z]/.test(first)) {
      // A JSX element: it closes on its last line (closing tag or self-closing).
      expect(lines[b]).toMatch(/(<\/[\w.]*>|\/>)\s*\)?\}?\s*$/)
    } else if (!SHORT.has(ref.focus)) {
      expect(b - a + 1, `only ${b - a + 1} line(s)`).toBeGreaterThan(4)
    }
  })
})
