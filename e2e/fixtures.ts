import { test as base, expect, type Page } from "@playwright/test"

export const DEMO_STATE = "e2e/.auth/demo.json"

/** Every test fails on a console error or an uncaught exception in the page. */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(`console: ${m.text()}`)
      })
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`))
      await use(errors)
      expect(errors, "console errors").toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

/** Skip the "how do you want to look around?" chooser. */
export async function skipTourChooser(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("xray-tour-choice", "1")
    } catch {
      /* ignore */
    }
  })
}

/** The landing's demo button → the email gate → the overview. */
export async function enterDemo(page: Page, email: string) {
  await page.goto("/")
  await page
    .getByRole("button", { name: /open the demo/i })
    .first()
    .click()
  await page.getByPlaceholder(/@/).first().fill(email)
  await page.keyboard.press("Enter")
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 })
}
