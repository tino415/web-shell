import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktop, phone } from "./stage";

const testMachineConfig = "/test-ssh/config";
const port = 7485;
const origin = `http://localhost:${port}`;

if (process.env.WEB_SHELL_PRESENTATION_ROOT === undefined) {
  const root = mkdtempSync(join(tmpdir(), "web-shell-presentation-"));
  const demoHome = join(root, "home/demo");
  mkdirSync(demoHome, { recursive: true });
  execFileSync("bash", [join(import.meta.dirname, "demo-home.bash"), demoHome], {
    env: { ...process.env, HOME: demoHome },
  });
  process.env.WEB_SHELL_PRESENTATION_ROOT = root;
}
const root = process.env.WEB_SHELL_PRESENTATION_ROOT;
const demoHome = join(root, "home/demo");

process.env.WEB_SHELL_E2E_HOME = join(root, "server");
process.env.WEB_SHELL_E2E_ORIGIN = origin;
process.env.WEB_SHELL_PRESENTATION_OUTPUT ??= join(import.meta.dirname, "../.data/presentation");

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: join(root, "results"),
  use: { baseURL: origin },
  projects: [
    { name: "phone", use: phone },
    { name: "desktop", use: desktop },
  ],
  webServer: {
    command: "node dist/server/main.js serve",
    cwd: join(import.meta.dirname, ".."),
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    env: {
      HOME: demoHome,
      USER: "demo",
      LOGNAME: "demo",
      WEB_SHELL_LISTEN: `127.0.0.1:${port}`,
      WEB_SHELL_ORIGIN: origin,
      WEB_SHELL_HOME: process.env.WEB_SHELL_E2E_HOME,
      WEB_SHELL_MACHINE_NAME: "demo",
      ...remoteMachine(root),
    },
  },
});

function remoteMachine(root: string): { WEB_SHELL_SSH_CONFIG?: string } {
  if (!existsSync(testMachineConfig)) return {};
  const config = join(root, "ssh-config");
  writeFileSync(config, `Include ${testMachineConfig}\n`);
  return { WEB_SHELL_SSH_CONFIG: config };
}
