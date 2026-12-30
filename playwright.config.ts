import { defineConfig, devices } from "@playwright/test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const port = 7483;
const origin = `http://localhost:${port}`;
const testMachineConfig = "/test-ssh/config";

process.env.WEB_SHELL_E2E_HOME ??= mkdtempSync(join(tmpdir(), "web-shell-e2e-"));
process.env.WEB_SHELL_E2E_ACCOUNT_HOME ??= mkdtempSync(join(tmpdir(), "web-shell-account-"));
process.env.WEB_SHELL_E2E_ORIGIN = origin;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: origin,
    trace: "retain-on-failure",
    permissions: ["clipboard-read", "clipboard-write", "notifications"],
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "node dist/server/main.js serve",
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    env: {
      HOME: process.env.WEB_SHELL_E2E_ACCOUNT_HOME,
      WEB_SHELL_LISTEN: `127.0.0.1:${port}`,
      WEB_SHELL_ORIGIN: origin,
      WEB_SHELL_HOME: process.env.WEB_SHELL_E2E_HOME,
      ...remoteMachines(process.env.WEB_SHELL_E2E_HOME),
    },
  },
});

function remoteMachines(home: string): { WEB_SHELL_SSH_CONFIG?: string } {
  if (!existsSync(testMachineConfig)) return {};
  const config = join(home, "ssh-config");
  writeFileSync(
    config,
    `Include ${testMachineConfig}\n\nHost unreachable\n  HostName unreachable.invalid\n`,
  );
  return { WEB_SHELL_SSH_CONFIG: config };
}
