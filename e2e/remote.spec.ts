import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  block,
  chooseFromTheMenu,
  closeSessionsWith,
  closeSettings,
  composer,
  expect,
  openSettings,
  output,
  runLine,
  screenshot,
  settings,
  status,
  tap,
  test,
} from "./support";

test.describe("a remote machine over ssh", () => {
  test.skip(({ isMobile }) => !isMobile, "the remote walks are the phone's");
  test.skip(
    !existsSync("/test-ssh/config"),
    "the test machine of the compose stack is not here: /test-ssh/config is absent",
  );

  test("git status is built by taps from the remote machine's completions", async ({ shell }) => {
    await newSessionOn(shell, "remote");
    await expect(machineInHeader(shell)).toHaveText("remote");
    await prepare(
      shell,
      'cd "$(mktemp -d)" && git init -q -b main && git -c user.name=walk -c user.email=walk@localhost commit -q --allow-empty -m one',
    );

    await filterField(shell).fill("git");
    await candidate(shell, "git").click();
    await expect(group(shell, "Subcommands")).toBeVisible();
    await moreOf(shell, "subcommands").click();
    await candidate(shell, "status").click();
    await composer(shell).getByRole("button", { name: "Run" }).click();
    const gitStatus = block(shell, "git status");
    await expect(status(gitStatus).getByLabel("exit 0")).toBeVisible();
    await expect(output(gitStatus)).toContainText("On branch main");
    await screenshot(shell, "remote-git-status");

    await removeSessionFolder(shell);
    await closeSessionsOn(shell, "remote");
  });

  test("cd on the remote machine moves its header", async ({ shell }) => {
    await newSessionOn(shell, "remote");
    const cd = await runLine(shell, "cd /usr/share");
    await expect(status(cd).getByLabel("exit 0")).toBeVisible();
    await expect(shell.getByRole("banner").getByLabel("Directory /usr/share")).toBeVisible();
    await expect(machineInHeader(shell)).toHaveText("remote");
    await closeSessionsOn(shell, "remote");
  });

  test("Files deletes a folder there, and the one with the same path here stays", async ({
    shell,
  }) => {
    const folder = mkdtempSync(join(tmpdir(), "files-far-"));
    mkdirSync(join(folder, "build"));
    writeFileSync(join(folder, "build", "here.txt"), "here");
    await newSessionOn(shell, "remote");
    const made = await runLine(
      shell,
      `mkdir -p ${folder}/build && echo far > ${folder}/build/far.txt && cd ${folder}`,
    );
    await expect(status(made).getByLabel("exit 0")).toBeVisible();

    await tap(shell.getByRole("banner").getByRole("button", { name: "Files" }));
    const files = shell.getByRole("dialog", { name: "Files" });
    await tap(files.getByRole("button", { name: "More for build" }));
    await tap(files.getByRole("button", { name: "Delete…" }));
    await expect(files.getByText("1 file, 4 B.")).toBeVisible();
    await tap(files.getByRole("button", { name: "Delete folder" }));
    await expect(files.getByText("This folder is empty.")).toBeVisible();
    await tap(files.getByRole("button", { name: "Close files" }));
    const deleted = block(shell, `rm -rf -- ${folder}/build`);
    await expect(status(deleted).getByLabel("exit 0")).toBeVisible();
    expect(readFileSync(join(folder, "build", "here.txt"), "utf8")).toBe("here");

    await removeSessionFolder(shell);
    await closeSessionsOn(shell, "remote");
    rmSync(folder, { recursive: true });
  });

  test("two entries move there, and the ones with the same paths here stay", async ({ shell }) => {
    const folder = mkdtempSync(join(tmpdir(), "files-far-"));
    for (const name of ["app/build", "docs"]) mkdirSync(join(folder, name), { recursive: true });
    writeFileSync(join(folder, "app", "notes.txt"), "here");
    await newSessionOn(shell, "remote");
    const made = await runLine(
      shell,
      `mkdir -p ${folder}/app/build ${folder}/docs && echo far > ${folder}/app/notes.txt && cd ${folder}/app`,
    );
    await expect(status(made).getByLabel("exit 0")).toBeVisible();

    await chooseFromTheMenu(shell, "Manage files");
    const files = shell.getByRole("region", { name: "Files", exact: true });
    await tap(files.getByRole("checkbox", { name: "Mark build" }));
    await tap(files.getByRole("checkbox", { name: "Mark notes.txt" }));
    await tap(files.getByRole("button", { name: "Move", exact: true }));
    await tap(files.getByRole("button", { name: "Up one folder" }));
    await tap(files.getByRole("button", { name: "docs, folder" }));
    await tap(files.getByRole("button", { name: "Move here" }));
    await expect(files.getByRole("status")).toHaveText(`Moved 2 entries to ${folder}/docs.`);

    await chooseFromTheMenu(shell, "Close this buffer");
    const listed = await runLine(shell, "ls . ../docs");
    await expect(output(listed)).toHaveText(/^\s*\.:\s*\.\.\/docs:\s*build\s+notes\.txt\s*$/);
    expect(readdirSync(join(folder, "app"))).toEqual(["build", "notes.txt"]);
    expect(readdirSync(join(folder, "docs"))).toEqual([]);

    await runLine(shell, "cd ..");
    await removeSessionFolder(shell);
    await closeSessionsOn(shell, "remote");
    rmSync(folder, { recursive: true });
  });

  test("Files walks the remote machine and says which folder is closed to the account", async ({
    shell,
  }) => {
    await newSessionOn(shell, "remote");
    const cd = await runLine(shell, "cd /usr/share");
    await expect(status(cd).getByLabel("exit 0")).toBeVisible();
    await expect(shell.getByRole("banner").getByLabel("Directory /usr/share")).toBeVisible();

    await shell.getByRole("banner").getByRole("button", { name: "Files" }).click();
    const files = shell.getByRole("dialog", { name: "Files" });
    await expect(files.getByRole("button", { name: /, folder$/ }).first()).toBeVisible();
    await files.getByRole("button", { name: "/", exact: true }).click();
    await files.getByRole("button", { name: "root, folder", exact: true }).click();
    await expect(files.getByText("No permission to open this folder.")).toBeVisible();
    await screenshot(shell, "remote-files-denied");
    await files.getByRole("button", { name: "/", exact: true }).click();
    await files.getByRole("button", { name: "etc, folder", exact: true }).click();
    const text = files.getByRole("region", { name: "Text of the file" });
    await files.getByRole("button", { name: "shadow, file", exact: true }).click();
    await expect(text).toHaveText("No permission to read this file.");
    await files.getByRole("button", { name: "Close files" }).click();
    await expect(files).toBeHidden();
    await closeSessionsOn(shell, "remote");
  });

  test("a file on the remote machine opens, saves and reads back changed", async ({ shell }) => {
    await newSessionOn(shell, "remote");
    const made = await runLine(shell, 'cd "$(mktemp -d)" && echo far away > notes.txt');
    await expect(status(made).getByLabel("exit 0")).toBeVisible();

    await shell.getByRole("banner").getByRole("button", { name: "Files" }).click();
    const files = shell.getByRole("dialog", { name: "Files" });
    await files.getByRole("button", { name: "notes.txt, file", exact: true }).click();
    const text = shell.getByTestId("text-view").locator(".cm-content");
    await expect(text).toHaveText("far away");
    await text.click();
    await shell.keyboard.press("Control+p");
    await shell.keyboard.press("Control+a");
    await shell.keyboard.type("not so ");
    await shell.locator('[data-command="save-buffer"]').click();
    await expect(shell.getByTestId("echo-area")).toHaveText(
      /^Wrote \/remote:\/tmp\/.+\/notes\.txt$/,
    );
    await screenshot(shell, "remote-file-saved");

    await shell.keyboard.press("Control+x");
    await shell.keyboard.press("b");
    await shell
      .getByRole("listbox", { name: "Candidates" })
      .getByRole("option")
      .filter({ hasText: "*shell* remote" })
      .click();
    await expect(output(await runLine(shell, "cat notes.txt"))).toHaveText("not so far away");
    await closeSessionsOn(shell, "remote");
  });

  test("a path on the remote machine lists its names", async ({ shell }) => {
    await newSessionOn(shell, "remote");
    const made = await runLine(
      shell,
      'cd "$(mktemp -d)" && mkdir far && echo from afar > far/letter.txt && pwd',
    );
    await expect(status(made).getByLabel("exit 0")).toBeVisible();
    const folder = (await output(made).textContent())!.trim();
    const input = shell.getByTestId("minibuffer-input");
    const names = shell.getByRole("listbox", { name: "Candidates" }).getByRole("option");

    await shell.keyboard.press("Control+x");
    await shell.keyboard.press("Control+f");
    await expect(input).toHaveValue(`/remote:${folder}/`);
    await expect(names).toHaveText(["far/"]);
    await input.fill("/remote:/etc/shado");
    await expect(names.first()).toHaveText("shadow");
    await input.fill(`/remote:${folder}/`);
    await names.getByText("far/", { exact: true }).click();
    await expect(names).toHaveText(["letter.txt"]);
    await screenshot(shell, "remote-file-names");
    await names.first().click();
    await expect(shell.getByTestId("text-view").locator(".cm-content")).toHaveText("from afar");
    await closeSessionsOn(shell, "remote");
  });

  test("a local and a remote session run side by side and tell their machines apart", async ({
    shell,
  }) => {
    const localName = (await machineInHeader(shell).textContent())?.trim() ?? "";
    await newSessionOn(shell, "remote");
    const far = await runLine(shell, "sleep 2; echo far $USER");

    await newSessionOn(shell, localName);
    const near = await runLine(shell, "echo near");
    await expect(output(near)).toHaveText("near");
    await expect(machineInHeader(shell)).toHaveText(localName);

    const drawer = await openSettings(shell);
    await expect(drawer.getByRole("button", { name: "Open session on remote in ~" })).toBeVisible();
    await expect(
      drawer.getByRole("button", { name: `Open session on ${localName} in ~` }).last(),
    ).toBeVisible();
    await screenshot(shell, "remote-two-machines-menu");
    await drawer.getByRole("button", { name: "Open session on remote in ~" }).click();

    await expect(machineInHeader(shell)).toHaveText("remote");
    await expect(output(far)).toHaveText("far demo");
    await expect(shell.getByRole("article", { name: "echo near" })).toHaveCount(0);
    await closeSessionsOn(shell, "remote");
  });

  test("each session keeps its half-built line and offers its own machine's recent lines", async ({
    shell,
  }) => {
    const localName = (await machineInHeader(shell).textContent())?.trim() ?? "";
    const near = await runLine(shell, "cd /usr/lib && echo ran-near");
    await expect(status(near).getByLabel("exit 0")).toBeVisible();
    await commandLine(shell).fill("echo half-built");

    await newSessionOn(shell, "remote");
    await expect(commandLine(shell)).toHaveValue("");
    const far = await runLine(shell, "echo ran-far");
    await expect(status(far).getByLabel("exit 0")).toBeVisible();

    await openSessionIn(shell, localName, "/usr/lib");
    await expect(commandLine(shell)).toHaveValue("echo half-built");

    await openSessionIn(shell, "remote", "~");
    await expect(commandLine(shell)).toHaveValue("");
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
    const recent = suggestions(shell).getByRole("region", { name: /^Recent/ });
    await expect(recent.getByRole("button", { name: "echo ran-far", exact: true })).toBeVisible();
    await expect(recent.getByText("ran-near")).toHaveCount(0);
    await screenshot(shell, "remote-recent-lines");
    await closeSessionsOn(shell, "remote");
  });

  test("a machine that cannot be reached says why in the drawer and can be tried again", async ({
    shell,
  }) => {
    await openSettings(shell);
    const unreachable = machineRow(shell, "unreachable");
    await unreachable.getByRole("button", { name: "New session on unreachable" }).click();
    await expect(unreachable.getByRole("status")).toHaveText("Could not connect", {
      timeout: 20_000,
    });
    await expect(unreachable.getByText("unreachable cannot be reached.")).toBeVisible();
    await screenshot(shell, "remote-unreachable");

    await unreachable.getByRole("button", { name: "Try again on unreachable" }).click();
    await expect(unreachable.getByText("unreachable cannot be reached.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(settings(shell)).toBeVisible();
    await closeSettings(shell);
  });

  test("a dropped connection shows at once and the next command reconnects", async ({ shell }) => {
    const localName = (await machineInHeader(shell).textContent())?.trim() ?? "";
    await newSessionOn(shell, "remote");
    const kept = await runLine(shell, "cd /usr/share && export KEPT=yes");
    await expect(status(kept).getByLabel("exit 0")).toBeVisible();
    const waiting = await runLine(shell, "echo waiting; sleep 60");
    await expect(output(waiting)).toContainText("waiting");

    await newSessionOn(shell, localName);
    const sshHome = `${process.env.WEB_SHELL_E2E_HOME}/ss[h]/`;
    const kill = await runLine(shell, `pkill -KILL -f -- '-N -f -o ControlPath=${sshHome}'`);
    await expect(status(kill).getByLabel("exit 0")).toBeVisible();

    await openSettings(shell);
    await expect(machineRow(shell, "remote").getByRole("status")).toHaveText("Not connected");
    await screenshot(shell, "remote-dropped-menu");
    await settings(shell)
      .getByRole("button", { name: "Open session on remote in /usr/share" })
      .click();
    await expect(output(waiting)).toContainText("The connection to remote was lost.");
    await expect(status(waiting)).not.toContainText("Running");

    const again = await runLine(shell, 'pwd; echo "$KEPT"');
    await expect(output(again)).toContainText("/usr/share");
    await expect(output(again)).toContainText("yes");
    await expect(machineInHeader(shell)).toHaveText("remote");
    await closeSessionsOn(shell, "remote");
  });
});

async function newSessionOn(page: Page, machine: string): Promise<void> {
  await openSettings(page);
  await machineRow(page, machine)
    .getByRole("button", { name: `New session on ${machine}` })
    .click();
  await expect(settings(page)).toBeHidden({ timeout: 20_000 });
  await expect(machineInHeader(page)).toHaveText(machine);
  await expect(page.getByRole("article")).toHaveCount(0);
}

async function closeSessionsOn(page: Page, machine: string): Promise<void> {
  const drawer = await openSettings(page);
  const closers = drawer.getByRole("button", { name: new RegExp(`^Close session on ${machine} `) });
  await closeSessionsWith(page, closers);
  if (await drawer.isVisible()) await closeSettings(page);
}

async function openSessionIn(page: Page, machine: string, directory: string): Promise<void> {
  await openSettings(page);
  await settings(page)
    .getByRole("button", { name: `Open session on ${machine} in ${directory}` })
    .first()
    .click();
  await expect(machineInHeader(page)).toHaveText(machine);
}

function commandLine(page: Page): Locator {
  return composer(page).getByRole("combobox", { name: "Command line" });
}

function machineRow(page: Page, machine: string): Locator {
  return settings(page).getByRole("listitem", { name: machine });
}

function machineInHeader(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}

async function prepare(page: Page, line: string): Promise<void> {
  const ran = await runLine(page, line);
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  await composer(page).getByRole("button", { name: "Keyboard", pressed: true }).click();
}

async function removeSessionFolder(page: Page): Promise<void> {
  const removed = await runLine(page, 'rm -rf -- "$PWD" && cd');
  await expect(status(removed).getByLabel("exit 0")).toBeVisible();
}

function suggestions(page: Page): Locator {
  return composer(page).getByRole("region", { name: "Suggestions" });
}

function filterField(page: Page): Locator {
  return suggestions(page).getByRole("textbox", { name: "Filter or type a word" });
}

function group(page: Page, title: string): Locator {
  return suggestions(page).getByRole("heading", { name: new RegExp(`^${title}`) });
}

function moreOf(page: Page, title: string): Locator {
  return suggestions(page).getByRole("button", { name: new RegExp(`^\\d+ more ${title}$`) });
}

function candidate(page: Page, label: string): Locator {
  return suggestions(page).getByRole("listitem").getByRole("button", { name: label, exact: true });
}
