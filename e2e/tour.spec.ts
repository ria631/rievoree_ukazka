import { DEMO_STATE, expect, test } from "./fixtures"

test.use({ storageState: DEMO_STATE })

test("the two-minute tour: the first three steps", async ({ page }) => {
  await page.goto("/dashboard")
  await page.getByRole("button", { name: /The two-minute tour/ }).click()
  const card = page.locator("[data-step]")
  const seen: string[] = []
  for (let i = 0; i < 3; i++) {
    await expect(card).toHaveAttribute("data-ready", "1", { timeout: 15_000 })
    const id = await card.getAttribute("data-step")
    expect(seen).not.toContain(id)
    seen.push(id ?? "")
    // The card stays inside the screen.
    const box = await card.boundingBox()
    const vp = page.viewportSize()!
    expect(
      box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= vp.width + 1 &&
        box.y + box.height <= vp.height + 1,
    ).toBe(true)
    if (i < 2) await page.locator('[data-tour="tour-next"]').click()
  }
  expect(seen).toHaveLength(3)
})
