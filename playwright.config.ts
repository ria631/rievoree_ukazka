import { defineConfig, devices } from "@playwright/test"

/**
 * End-to-end smoke tests against the production build (scripts/e2e-serve.mjs,
 * which applies vercel.json's headers, CSP included) and a local Supabase stack.
 * Phones and tablets run on WebKit, as on an iPhone or iPad; E2E_MOBILE_BROWSER
 * =chromium runs them on Chromium where WebKit isn't installed.
 */
const PORT = 4173
const mobileBrowser = process.env.E2E_MOBILE_BROWSER === "chromium" ? "chromium" : "webkit"

export default defineConfig({
  testDir: "e2e",
  // The demo gate allows a few visitors per address; one worker keeps the order predictable.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  webServer: {
    command: "node scripts/e2e-serve.mjs",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT), VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321" },
  },
  projects: [
    { name: "setup", testMatch: /demo\.setup\.ts/ },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      dependencies: ["setup"],
    },
    {
      name: "iphone",
      use: { ...devices["iPhone 13"], browserName: mobileBrowser },
      dependencies: ["setup"],
      testMatch: /(smoke|tour)\.spec\.ts/,
    },
    {
      name: "ipad",
      use: { ...devices["iPad (gen 7)"], browserName: mobileBrowser },
      dependencies: ["setup"],
      testMatch: /(smoke|tour)\.spec\.ts/,
    },
  ],
})
