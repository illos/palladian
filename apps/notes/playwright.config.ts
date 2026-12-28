import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Fixes for exact moments, found in review and named for the round ("R1 F3:").
 * The rule is the same in every engine, so they run once, in desktop Chromium.
 */
const reviewRounds = / (R\d|F\d|review round)/;

export default defineConfig({
  testDir: "../../tests/browser",
  testMatch: [
    "notes-foundation.spec.ts",
    "notes-design.spec.ts",
    "notes-settings.spec.ts",
    "notes-actions.spec.ts",
    "notes-swipe.spec.ts",
    "notes-editor.spec.ts",
    "notes-files-gate.spec.ts",
    "notes-history.spec.ts",
    "notes-notebooks.spec.ts",
    "notes-attachments.spec.ts",
    "notes-file-notes.spec.ts",
  ],
  fullyParallel: true,
  // A CI job has 3 CPUs and 5 GB. Three WebKit pages at once used up both.
  ...(process.env.CI ? { workers: 2 } : {}),
  reporter: "list",
  use: { baseURL: "http://localhost:5178", trace: "off" },
  webServer: {
    command: "pnpm exec vite --config apps/notes/vite.config.ts",
    url: "http://localhost:5178",
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    reuseExistingServer: false,
  },
  projects: [
    { name: "notes-chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "notes-mobile-chromium",
      grepInvert: reviewRounds,
      use: {
        ...devices["iPhone 15 Plus"],
        defaultBrowserType: "chromium",
        browserName: "chromium",
      },
    },
    {
      name: "notes-mobile-webkit",
      grepInvert: reviewRounds,
      use: { ...devices["iPhone 15 Plus"] },
    },
  ],
});
