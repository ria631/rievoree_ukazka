/**
 * The block of code that starts at a needle line, for the code view's
 * highlight: a JSX element up to its closing tag, a function or call up to the
 * bracket that closes it, a SQL statement up to its `;`, or a SQL section
 * (`-- -------- name ----`) up to the next section. Returns [first, last] line
 * indexes, or null when the needle isn't in the file.
 */
type BlockLang = "sql" | "ts"

const indent = (s: string) => s.length - s.trimStart().length
const SQL_SECTION = /^\s*--\s*-{4,}/
const TS_COMMENT = /^\s*(\/\/|\/\*|\*)/
const SQL_COMMENT = /^\s*--/
const CONTINUES = /(=>|[=(,?:+\-*/|&[{]|\b(return|await))\s*$/
// After balanced brackets: an arrow, assignment or operator at the end of the
// line still carries on (`const q = (uid: string) =>` with the body below).
const CARRIES_ON = /(=>|[=?:+\-*|&]|\b(return|await))\s*$/

export function findBlock(lines: string[], needle: string, lang: BlockLang = "ts"): [number, number] | null {
  let start = lines.findIndex((l) => l.includes(needle))
  if (start < 0) return null
  if (lang === "sql") return [start, sqlEnd(lines, start)]

  // An attribute line inside a multi-line opening tag → climb to the tag.
  if (/^\s*[\w-]+=/.test(lines[start])) {
    for (let j = start - 1; j >= Math.max(0, start - 12); j--) {
      if (lines[j].trimStart().startsWith("<") && indent(lines[j]) < indent(lines[start])) {
        start = j
        break
      }
    }
  }
  // A comment names the code below it: the block is the comment plus that code.
  let body = start
  while (body < lines.length - 1 && TS_COMMENT.test(lines[body])) body++

  if (/^\s*<[A-Za-z>]/.test(lines[body])) return [start, jsxEnd(lines, body)]
  return [start, bracketEnd(lines, body) ?? jsxEnd(lines, body)]
}

/** A JSX element: everything indented under its opening line, plus the closing
 *  tag at the same indent. */
function jsxEnd(lines: string[], start: number): number {
  const I = indent(lines[start])
  let end = start
  for (let j = start + 1; j < lines.length; j++) {
    const l = lines[j]
    if (!l.trim()) continue
    const k = indent(l)
    if (k < I) break
    if (k === I) {
      if (/^\s*>/.test(l)) {
        end = j
        continue
      } // the end of a multi-line opening tag
      if (/^\s*(<\/|\)|\}|\]|\/>)/.test(l)) end = j
      break
    }
    end = j
  }
  return end
}

/** The line where the brackets opened from `start` are all closed again.
 *  Strings, template literals (with nested `${…}`) and comments don't count.
 *  A line that leaves no bracket open and doesn't continue onto the next ends
 *  the block. */
function bracketEnd(lines: string[], start: number): number | null {
  let depth = 0
  let opened = false
  let blockComment = false
  let inTemplate = false
  const templateBase: number[] = [] // brace depth at each open `${`
  for (let j = start; j < lines.length; j++) {
    const l = lines[j]
    let quote: string | null = null
    for (let i = 0; i < l.length; i++) {
      const c = l[i],
        n = l[i + 1]
      if (blockComment) {
        if (c === "*" && n === "/") {
          blockComment = false
          i++
        }
        continue
      }
      if (inTemplate) {
        if (c === "\\") i++
        else if (c === "`") inTemplate = false
        else if (c === "$" && n === "{") {
          templateBase.push(depth)
          depth++
          inTemplate = false
          i++
        }
        continue
      }
      if (quote) {
        if (c === "\\") i++
        else if (c === quote) quote = null
        continue
      }
      if (c === "/" && n === "/") break
      if (c === "/" && n === "*") {
        blockComment = true
        i++
        continue
      }
      if (c === "'" || c === '"') {
        quote = c
        continue
      }
      if (c === "`") {
        inTemplate = true
        continue
      }
      if (c === "(" || c === "[" || c === "{") {
        depth++
        opened = true
        continue
      }
      if (c === ")" || c === "]" || c === "}") {
        depth--
        if (c === "}" && templateBase.length && depth === templateBase[templateBase.length - 1]) {
          templateBase.pop()
          inTemplate = true
        }
      }
    }
    if (blockComment || inTemplate) continue
    const code = l.replace(/\/\/.*$/, "")
    if (opened && depth <= 0 && !CARRIES_ON.test(code)) return j
    if (!opened && !CONTINUES.test(code)) return j
  }
  return null
}

/** A SQL section runs to the next section at its level (or the end of the
 *  enclosing body); anything else is one statement, up to the `;` that is
 *  outside a $$ body, a string and a comment. */
function sqlEnd(lines: string[], start: number): number {
  if (SQL_SECTION.test(lines[start])) {
    const I = indent(lines[start])
    let end = start
    for (let j = start + 1; j < lines.length; j++) {
      const l = lines[j]
      if (!l.trim()) {
        continue
      }
      if ((SQL_SECTION.test(l) && indent(l) <= I) || indent(l) < I) break
      end = j
    }
    return end
  }
  let inDollar = false
  for (let j = start; j < lines.length; j++) {
    if (SQL_COMMENT.test(lines[j])) continue
    const code = stripSql(lines[j])
    if ((code.match(/\$\$/g) ?? []).length % 2 === 1) inDollar = !inDollar
    if (!inDollar && /;\s*$/.test(code)) return j
  }
  return lines.length - 1
}

/** A SQL line without its string literals' contents and its trailing comment. */
function stripSql(line: string): string {
  let out = ""
  let quote = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === "'") quote = false
      continue
    }
    if (c === "'") {
      quote = true
      out += "''"
      continue
    }
    if (c === "-" && line[i + 1] === "-") break
    out += c
  }
  return out
}
