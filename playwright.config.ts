import { defineConfig, devices } from "@playwright/test";

const port = 7483;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "node dist/server/main.js serve",
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    env: {
      WEB_SHELL_LISTEN: `127.0.0.1:${port}`,
      WEB_SHELL_ORIGIN: `http://localhost:${port}`,
      WEB_SHELL_HOME: "/tmp/web-shell-e2e",
    },
  },
});
