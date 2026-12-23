import { expect, test } from "vitest";
import { composeServerParts } from "./composition";
import { loadConfig } from "./config";

test("the local machine is shown under the configured name", () => {
  const config = loadConfig({ WEB_SHELL_HOME: "/nonexistent", WEB_SHELL_MACHINE_NAME: "laptop" });

  const [local] = composeServerParts(config).targets;

  expect(local?.summary().label).toBe("laptop");
});
