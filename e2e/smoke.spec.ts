import { expect, enterDemo, test } from "./fixtures"

test("landing → email gate → overview → X-ray → row-level security", async ({ page }, info) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

  await enterDemo(page, `e2e-${info.project.name}@example.com`)
  await page.getByRole("button", { name: /I'll explore myself/ }).click()
  await expect(page.locator('[data-tour="dash-kpis"]')).toBeVisible()
  await expect(page.locator('[data-tour="dash-kpis"]')).toContainText("€")

  await page.locator('[data-tour="xray-button"]').click()
  await page.locator('[data-tour="xray-tab-rls"]').click()
  await page.locator('[data-tour="rls-run-viewer"]').click()
  await expect(page.locator('[data-tour="xray-rls"]')).toContainText(/1\s*company/i, { timeout: 20_000 })
})
