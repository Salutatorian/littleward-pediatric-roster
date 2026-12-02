import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.mjs",
  workers: 1,
  use: { baseURL: "http://localhost:4192" },
  webServer: {
    command: "node server.mjs",
    url: "http://localhost:4192",
    env: {
      PORT: "4192",
      DATA_DIR: "../../work/browser-data",
      ADMIN_PASSWORD: "browser-test-password-only",
    },
    reuseExistingServer: false,
  },
});
