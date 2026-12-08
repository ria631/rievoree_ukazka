import { describe, expect, it } from "vitest"
import { money, pct, signedPct } from "./format"

describe("number formats", () => {
  it("signed percentages round before picking the sign", () => {
    expect(signedPct(-0.3, 0)).toBe("0%")
    expect(signedPct(0.04)).toBe("0.0%")
    expect(signedPct(4.24)).toBe("+4.2%")
    expect(signedPct(-3)).toBe("−3.0%")
    expect(signedPct(-12.6, 0)).toBe("−13%")
    expect(signedPct(Number.NaN)).toBe("0.0%")
  })

  it("money puts negatives in parentheses and never shows -€0", () => {
    expect(money(-24831.4)).toBe("(€24,831)")
    expect(money(-0.4)).toBe("€0")
    expect(money(1500)).toBe("€1,500")
  })

  it("plain percentages never show -0", () => {
    expect(pct(-0.04)).toBe("0.0%")
  })
})
