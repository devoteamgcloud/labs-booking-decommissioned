import { defineConfig } from "@playwright/test";

// API-level test suite: no browser needed, tests hit booking-service (and
// friends) directly via Playwright's `request` fixture.
export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.BOOKING_URL || "http://localhost:3002",
    extraHTTPHeaders: {
      "Content-Type": "application/json",
    },
  },
});
