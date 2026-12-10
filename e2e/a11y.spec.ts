import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import { DEMO_STATE, expect, skipTourChooser, test } from "./fixtures"

const PUBLIC = ["/", "/login", "/register", "/reset-password", "/about", "/no-such-page"]
const DEMO = [
  "/dashboard",
  "/pl",
  "/rent-roll",
  "/receivables",
  "/budget-flow",
  "/forecast",
  "/journal",
  "/ingest",
  "/connectors",
  "/users",
  "/account",
]

// Scanned with reduced motion, so an animation's frame can't decide the result.
test.use({ reducedMotion: "reduce" })

async function seriousViolations(page: Page) {
  // Let lazy routes, data and entrance animations settle before the scan.
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(1200)
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join(" | ")}`,
    )
}

test.describe("public pages", () => {
  for (const path of PUBLIC) {
    test(`no serious or critical axe violations: ${path}`, async ({ page }) => {
      await page.goto(path)
      expect(await seriousViolations(page)).toEqual([])
    })
  }
})

test.describe("demo pages", () => {
  test.use({ storageState: DEMO_STATE })
  for (const path of DEMO) {
    test(`no serious or critical axe violations: ${path}`, async ({ page }) => {
      await skipTourChooser(page)
      await page.goto(path)
      expect(await seriousViolations(page)).toEqual([])
    })
  }
})
