import { expect, type Locator, type Page } from "@playwright/test";
import { composer, output, runLine, status } from "../e2e/support";
import type { Director } from "./stage";

export async function playTapScenes(page: Page, director: Director): Promise<void> {
  const shell = new Shell(page, director);

  await director.scene("web-shell: a shell for the phone, built by taps");
  await expect(shell.group("Commands")).toBeVisible();
  await director.scene("The empty line offers the machine's commands");
  await director.hold("empty-line");

  await director.scene("Tap cd, then a folder. The header follows.");
  await shell.filterTo("cd");
  await director.tap(shell.candidate("cd"));
  await expect(shell.group("Directories")).toBeVisible();
  await director.hold("cd-directories");
  await director.tap(shell.candidate("notes-app/"));
  await shell.run("cd notes-app/");
  await expect(headerDirectory(page, "~/notes-app")).toBeVisible();
  await director.hold("cd-header");

  await director.scene("Filter the commands, tap git, then a subcommand");
  await shell.filterTo("git");
  await director.hold("filter-git");
  await director.tap(shell.candidate("git"));
  await expect(shell.group("Subcommands")).toBeVisible();
  await director.hold("git-subcommands");
  await director.tap(shell.moreOf("subcommands"));
  await director.tap(shell.candidate("status"));
  await director.scene("Run it. The block keeps output, status and time.");
  const gitStatus = await shell.run("git status");
  await expect(output(gitStatus)).toContainText("modified:");
  await director.hold("git-status-block");

  await director.scene("Save a line you will want again");
  await director.tap(gitStatus.getByRole("button", { name: "Block actions" }));
  await director.hold("save-command-menu");
  await director.tap(gitStatus.getByRole("menuitem", { name: "Save command" }));
  await expect(
    shell.readyLines("Saved").getByRole("button", { name: "git status", exact: true }),
  ).toBeVisible();
  await director.hold("saved-command");

  await director.scene("Each flag says what it does");
  await shell.filterTo("ls");
  await director.tap(shell.candidate("ls"));
  await shell.filterTo("--h");
  await expect(shell.candidate("--human-readable")).toHaveAccessibleDescription(/\w+ \w+/);
  await director.hold("flag-descriptions");
  await director.tap(composer(page).getByRole("button", { name: "Clear line" }));

  await director.scene("A path, tap by tap: ls, a folder, a file inside");
  await shell.filterTo("ls");
  await director.tap(shell.candidate("ls"));
  await expect(shell.group("Directories")).toBeVisible();
  await director.hold("ls-entries");
  await director.tap(shell.candidate("src/"));
  await expect(shell.candidate("notes.js")).toBeVisible();
  await director.hold("ls-inside-src");
  await director.tap(shell.candidate("notes.js"));
  await shell.run("ls src/notes.js");
  await director.hold();

  await director.scene("A name with a space goes in quoted");
  await shell.filterTo("cat");
  await director.tap(shell.candidate("cat"));
  await director.tap(shell.candidate("meeting notes.txt"));
  await director.hold("quoted-file");
  const notes = await shell.run("cat 'meeting notes.txt'");
  await expect(output(notes)).toContainText("dark mode");
  await director.hold();

  await director.scene("The | key starts a pipeline: ls | wc -l");
  await shell.filterTo("ls");
  await director.tap(shell.candidate("ls"));
  await director.tap(composer(page).getByRole("button", { name: "Pipe" }));
  await expect(shell.group("Commands")).toBeVisible();
  await director.hold("after-pipe");
  await shell.filterTo("wc");
  await director.tap(shell.candidate("wc"));
  await shell.addWord("-l");
  await director.hold("pipeline");
  await shell.run("ls | wc -l");
  await director.hold();

  await director.scene("Tap a chip to swap it: status becomes log");
  await shell.filterTo("git");
  await director.tap(shell.candidate("git"));
  await director.tap(shell.moreOf("subcommands"));
  await director.tap(shell.candidate("status"));
  await director.tap(shell.chip("status"));
  const chipActions = composer(page).getByRole("region", { name: "status, subcommand" });
  await director.tap(chipActions.getByRole("button", { name: /^\d+ more subcommands$/ }));
  await expect(chipActions.getByRole("button", { name: "log", exact: true })).toBeVisible();
  await director.hold("chip-alternatives");
  await director.tap(chipActions.getByRole("button", { name: "log", exact: true }));
  await expect(shell.chip("log")).toBeVisible();
  await director.hold("chip-swapped");

  await director.scene("git log waits in its pager. The pager keys answer it.");
  await director.tap(composer(page).getByRole("button", { name: "Run" }));
  const gitLog = page.getByRole("article", { name: "git log", exact: true }).last();
  const pagerKeys = gitLog.getByRole("toolbar", { name: "Pager keys" });
  await expect(pagerKeys).toBeVisible();
  await director.hold("pager-keys");
  await director.tap(pagerKeys.getByRole("button", { name: "Space" }));
  await director.tap(pagerKeys.getByRole("button", { name: "q" }));
  await expect(status(gitLog).getByLabel("exit 0")).toBeVisible();
  await director.hold();

  await director.scene("Text you type yourself stays one argument");
  await shell.filterTo("echo");
  await director.tap(shell.candidate("echo"));
  await director.tap(shell.suggestions().getByRole("button", { name: "Text" }));
  await director.type(composer(page).getByRole("textbox", { name: "Text" }), "hello world");
  await director.hold("literal-text");
  await director.tap(composer(page).getByRole("button", { name: "Add" }));
  await director.hold("literal-chip");
  const echo = await shell.run("echo 'hello world'");
  await expect(output(echo)).toHaveText("hello world");
  await director.hold();

  await director.scene("A full-screen program gets the screen and a key bar");
  await shell.filterTo("less");
  await director.tap(shell.candidate("less"));
  await director.tap(shell.candidate("CHANGELOG.md"));
  await director.tap(composer(page).getByRole("button", { name: "Run" }));
  const less = page.getByRole("article", { name: "less CHANGELOG.md", exact: true }).last();
  const keys = page.getByRole("toolbar", { name: "Keys" });
  await expect(keys).toBeVisible();
  await director.hold("full-screen");
  await director.tap(keys.getByRole("button", { name: "Page down" }));
  await director.tap(keys.getByRole("button", { name: "Page down" }));
  await director.scene("Type q to leave it");
  await director.press(page, "q");
  await expect(status(less).getByLabel("exit 0")).toBeVisible();
  await director.hold();

  await director.scene("The empty line offers saved and recent lines");
  await expect(shell.readyLines("Recent")).toBeVisible();
  await director.hold("recent-lines");
  await director.scene("History finds older ones");
  await director.tap(composer(page).getByRole("button", { name: "History" }));
  const palette = page.getByRole("dialog", { name: "History" });
  await director.type(palette.getByRole("searchbox", { name: "Search history" }), "git");
  await expect(palette.getByRole("region", { name: "Saved" })).toBeVisible();
  await director.hold("history-palette");
  await director.tap(palette.getByRole("button", { name: "git status", exact: true }).first());
  await director.hold();
  await shell.run("git status");
  await director.hold();

  await director.scene("A second session from the menu, with its own folder");
  const drawer = page.getByRole("dialog", { name: "Machines and settings" });
  await tapToTheDrawer(page, director);
  await director.hold("menu");
  await director.tap(drawer.getByRole("button", { name: "Start shell on demo" }));
  await expect(headerDirectory(page, "~")).toBeVisible();
  await director.hold("second-session");
  await director.scene("The first session kept its folder");
  await tapToTheDrawer(page, director);
  await director.hold("menu-two-sessions");
  await director.tap(
    drawer
      .getByRole("listitem")
      .getByRole("button", { name: /notes-app/ })
      .first(),
  );
  await expect(headerDirectory(page, "~/notes-app")).toBeVisible();
  await director.hold();

  await director.scene("Each session is a buffer. Buffer lists them.");
  const frameRow = page.getByRole("toolbar", { name: "Commands" });
  const candidates = page.getByRole("listbox", { name: "Candidates" }).getByRole("option");
  await director.tap(frameRow.getByRole("button", { name: "Buffer" }));
  await expect(candidates.first()).toBeVisible();
  await director.hold("frame-switch-buffer");
  await director.tap(bufferNamed(candidates, "*shell* demo ~"));
  await expect(headerDirectory(page, "~")).toBeVisible();
  await director.hold();
  await director.scene("A tap on the machine's name lists them too");
  await director.tap(headerMachine(page).getByRole("button"));
  await expect(candidates.first()).toBeVisible();
  await director.hold();
  await director.tap(bufferNamed(candidates, "*shell* demo"));
  await expect(headerDirectory(page, "~/notes-app")).toBeVisible();
  await director.hold();
  await director.scene("C-x opens the keys that follow it");
  await director.tap(frameRow.getByRole("button", { name: "C-x", exact: true }));
  await expect(page.getByRole("region", { name: "C-x", exact: true })).toBeVisible();
  await director.hold("frame-prefix-sheet");
  await director.tap(page.getByRole("button", { name: "Cancel", exact: true }));
  await director.scene("Command runs anything by its name");
  await director.tap(frameRow.getByRole("button", { name: "Command" }));
  await director.type(page.getByRole("textbox", { name: "Run command:" }), "show buffers");
  await director.hold("frame-run-a-command");
  await director.press(page, "Enter");
  await expect(headerMachine(page)).toHaveText("*Buffers*");
  await director.hold("frame-buffer-list");
  await director.tap(
    bufferNamed(page.getByRole("listbox", { name: "Buffers" }).getByRole("option"), "*shell* demo"),
  );
  await expect(headerDirectory(page, "~/notes-app")).toBeVisible();
  await director.hold();

  await director.scene("Another machine over ssh, from the menu");
  await tapToTheDrawer(page, director);
  const remote = drawer.getByRole("listitem", { name: "remote" });
  await director.hold("machines-menu");
  await director.tap(remote.getByRole("button", { name: "Start shell on remote" }));
  await expect(drawer).toBeHidden({ timeout: 20_000 });
  await expect(headerMachine(page)).toHaveText("remote");
  await director.scene("Its commands, files and completions come from there");
  await shell.filterTo("cat");
  await director.tap(shell.candidate("cat"));
  await shell.addWord("/etc/os-release");
  const osRelease = await shell.run("cat /etc/os-release");
  await expect(output(osRelease)).toContainText("PRETTY_NAME");
  await director.hold("remote-session");

  await director.scene("Back to the first machine");
  await tapToTheDrawer(page, director);
  await director.hold("menu-two-machines");
  await director.tap(
    drawer
      .getByRole("listitem")
      .getByRole("button", { name: /notes-app/ })
      .first(),
  );
  await expect(headerMachine(page)).toHaveText("demo");
  await director.hold();
}

async function tapToTheDrawer(page: Page, director: Director): Promise<void> {
  await director.tap(page.getByRole("button", { name: "Menu" }));
  await director.hold();
  await director.tap(
    page
      .getByRole("dialog", { name: "Menu" })
      .getByRole("button", { name: "Show machines and settings" }),
  );
}

export async function playTypeScene(page: Page, director: Director): Promise<void> {
  const commandLine = composer(page).getByRole("combobox", { name: "Command line" });
  await director.scene("Type mode: the keyboard and Tab, as in a terminal");
  if (!(await commandLine.isVisible())) {
    await director.tap(composer(page).getByRole("button", { name: "Keyboard", pressed: false }));
  }
  await director.type(commandLine, "git sta");
  await expect(
    composer(page)
      .getByRole("listbox", { name: "Suggestions" })
      .getByRole("option", { name: /^status\b/ }),
  ).toBeVisible();
  await director.hold("desktop-type-mode");
  for (let presses = 0; (await commandLine.inputValue()).trimEnd() !== "git status"; presses++) {
    if (presses === 6) throw new Error("Tab never reached git status");
    await director.press(page, "Tab");
  }
  await director.press(page, "Enter");
  await director.hold("desktop-type-mode-ran");
}

export async function playStillsOnly(page: Page, director: Director): Promise<void> {
  const shell = new Shell(page, director);

  await shell.filterTo("echo");
  await director.tap(shell.candidate("echo"));
  await shell.filterTo("$HO");
  await expect(shell.group("Variables")).toBeVisible();
  await director.hold("variables");
  await director.tap(composer(page).getByRole("button", { name: "Clear line" }));

  const failed = await runLine(page, "git checkout no-such-branch");
  await expect(status(failed).getByLabel("exit 1")).toBeVisible();
  const counting = await runLine(
    page,
    "for step in 1 2 3 4 5 6 7 8; do echo step $step; sleep 1; done",
  );
  await expect(output(counting)).toContainText("step 3");
  await expect(status(counting)).toContainText("Running");
  await director.hold("live-block");
  await expect(status(counting).getByLabel("exit 0")).toBeVisible();
  await director.hold("finished-block");
  await director.tap(composer(page).getByRole("button", { name: "Keyboard", pressed: true }));
}

class Shell {
  constructor(
    private readonly page: Page,
    private readonly director: Director,
  ) {}

  suggestions(): Locator {
    return composer(this.page).getByRole("region", { name: "Suggestions" });
  }

  readyLines(title: string): Locator {
    return this.suggestions().getByRole("region", { name: new RegExp(`^${title}`) });
  }

  group(title: string): Locator {
    return this.suggestions().getByRole("heading", { name: new RegExp(`^${title}`) });
  }

  moreOf(title: string): Locator {
    return this.suggestions().getByRole("button", { name: new RegExp(`^\\d+ more ${title}$`) });
  }

  candidate(label: string): Locator {
    return this.suggestions()
      .getByRole("listitem")
      .getByRole("button", { name: label, exact: true });
  }

  chip(text: string): Locator {
    return composer(this.page)
      .getByRole("group", { name: "Command line" })
      .getByRole("button", { name: new RegExp(`^${escaped(text)}, `) });
  }

  async filterTo(text: string): Promise<void> {
    await this.director.type(
      this.suggestions().getByRole("textbox", { name: "Filter or type a word" }),
      text,
    );
  }

  async addWord(text: string): Promise<void> {
    const field = this.suggestions().getByRole("textbox", { name: "Filter or type a word" });
    await this.director.type(field, text);
    await this.director.press(this.page, "Enter");
  }

  async run(line: string): Promise<Locator> {
    await this.director.tap(composer(this.page).getByRole("button", { name: "Run" }));
    const ran = this.page.getByRole("article", { name: line, exact: true }).last();
    await expect(status(ran).getByLabel("exit 0")).toBeVisible();
    return ran;
  }
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function bufferNamed(rows: Locator, name: string): Locator {
  return rows.filter({ has: rows.page().getByText(name, { exact: true }) });
}

function headerDirectory(page: Page, shown: string): Locator {
  return page.getByRole("banner").getByText(shown, { exact: true }).first();
}

function headerMachine(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}
