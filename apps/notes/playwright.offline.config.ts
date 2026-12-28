import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "../../tests/browser",
  testMatch: "notes-offline.spec.ts",
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:5181", trace: "off" },
  webServer: {
    command:
      "./node_modules/.bin/vite build --outDir dist-offline && ./node_modules/.bin/vite preview --outDir dist-offline --host 127.0.0.1 --port 5181 --strictPort",
    url: "http://127.0.0.1:5181",
    reuseExistingServer: false,
  },
  projects: [
    {
      name: "notes-offline-desktop-chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
