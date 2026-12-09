import { test as setup } from "@playwright/test"
import { DEMO_STATE, enterDemo } from "./fixtures"

// One demo session for the tests that start signed in (the gate admits only a
// few visitors per address every ten minutes).
setup("open the demo once", async ({ page }) => {
  await enterDemo(page, "e2e-setup@example.com")
  await page.context().storageState({ path: DEMO_STATE })
})
