import { describe, expect, it } from "vitest"
import { safeRedirect } from "./redirect"

describe("safeRedirect", () => {
  it("keeps a path on this site", () => {
    expect(safeRedirect("/pl?x=1")).toBe("/pl?x=1")
    expect(safeRedirect("/ingest")).toBe("/ingest")
  })
  it("refuses anything that could leave the site", () => {
    for (const v of [
      "@evil.example/x",
      "//evil.example",
      "/\\evil.example",
      "/@evil.example",
      "https://evil.example",
      "evil",
      "/\tpl",
      "",
    ]) {
      expect(safeRedirect(v)).toBe("/dashboard")
    }
  })
  it("refuses a missing or non-string value", () => {
    expect(safeRedirect(undefined)).toBe("/dashboard")
    expect(safeRedirect(["/pl"])).toBe("/dashboard")
  })
})
