import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:5190";

/** Runs the built demo in the Chrome of this computer, so nothing has to be downloaded and no account is needed. */
export default defineConfig({
  testDir: "browser",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: { baseURL: url, channel: "chrome", trace: "retain-on-failure" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], channel: "chrome" }, testMatch: /trip\.spec/ },
  ],
  webServer: {
    command: "npx vite build --mode demo && npx vite preview --mode demo --port 5190 --strictPort",
    url,
    timeout: 90_000,
  },
});
