import { fileURLToPath } from "node:url";
import { composeServerParts } from "./composition";
import { loadConfig, preparePrivateHome } from "./config";
import { enrollCodeLifetimeMs, issueEnrollCode } from "./http/auth/enroll-codes";
import { startServer } from "./http/server";

const commands: Record<string, () => Promise<void>> = { serve, enroll };

async function main(): Promise<void> {
  const name = process.argv[2] ?? "";
  const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!command) {
    console.error("usage: web-shell serve | web-shell enroll");
    process.exit(2);
  }
  await command();
}

async function serve(): Promise<void> {
  const config = loadConfig();
  const server = await startServer({
    config,
    ...composeServerParts(),
    webRoot: fileURLToPath(new URL("../web", import.meta.url)),
  });
  console.log(`web-shell listening on ${config.listen.host}:${server.port}, open ${config.origin}`);

  let stopping = false;
  const stop = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    console.log(`web-shell: ${signal}, shutting down`);
    await server.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

async function enroll(): Promise<void> {
  const config = loadConfig();
  await preparePrivateHome(config.home);
  const code = await issueEnrollCode(config.home);
  const minutes = enrollCodeLifetimeMs / 60_000;
  console.log(`Open ${config.origin}/enroll and enter this code within ${minutes} minutes:`);
  console.log("");
  console.log(`  ${code}`);
  console.log("");
  console.log("It works once and is shown only now.");
}

main().catch((error: unknown) => {
  console.error("web-shell:", error instanceof Error ? error.message : error);
  process.exit(1);
});
