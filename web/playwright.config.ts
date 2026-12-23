import { defineConfig, devices } from "@playwright/test";

/** Needs the local network and contracts: `npm run demo -- --no-app` first. */
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 60_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:5173", screenshot: "on", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "phone", use: devices["Pixel 7"] },
  ],
  webServer: {
    command: "npm run dev -- --port 5173 --strictPort",
    url: "http://localhost:5173",
    env: { VITE_NETWORK: "local" },
    reuseExistingServer: !process.env.CI,
  },
});
