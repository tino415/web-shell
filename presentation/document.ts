import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Feature {
  title: string;
  text: string;
  shot: string;
  wide?: boolean;
}

const introduction = [
  "web-shell is a shell you open in the browser of your phone.",
  "You build each command by tapping words that the machine itself offers, and each command runs as a block with its own output.",
  "It runs on your own machine, and you log in with a passkey.",
];

const features: Feature[] = [
  {
    title: "Build a command by taps",
    text: "Tap a command, then what follows it: a subcommand, a flag, a folder, a file. Each word you tap becomes a chip on the line, so the phone keyboard stays closed most of the time.",
    shot: "git-subcommands",
  },
  {
    title: "Suggestions come from the machine",
    text: "The menu lists what the machine has: its commands, what bash-completion offers for them, files and folders, variables after a <code>$</code>, and lines you ran before. They are grouped by kind. Here <code>git log</code> offers the branches of the repository.",
    shot: "chip-swapped",
  },
  {
    title: "Filter a long list",
    text: "A few letters in the filter narrow the list, such as the 500 commands of this machine down to the ones with <code>git</code>. A word that is not in the list goes in as you typed it.",
    shot: "filter-git",
  },
  {
    title: "Each flag says what it does",
    text: "Flags and subcommands carry a short description, taken from fish or from the program's own <code>--help</code>. Here <code>ls</code> explains its flags that start with <code>--h</code>. Words you used before on a machine come first.",
    shot: "flag-descriptions",
  },
  {
    title: "Paths, folder by folder",
    text: "Tap a folder and the menu shows what is inside it. A path like <code>src/notes.js</code> takes two taps.",
    shot: "ls-inside-src",
  },
  {
    title: "Pipelines and operators",
    text: "The keys under the menu add <code>|</code>, <code>&amp;&amp;</code>, <code>;</code>, <code>&gt;</code> and <code>&gt;&gt;</code>. After a <code>|</code> the menu offers commands again, so <code>ls | wc -l</code> is built by taps.",
    shot: "pipeline",
  },
  {
    title: "Edit a chip",
    text: "Tap a chip to edit it, delete it or add a word after it. A subcommand chip lists the other subcommands, so <code>status</code> becomes <code>log</code> with one tap.",
    shot: "chip-alternatives",
  },
  {
    title: "Your own words, quoted for you",
    text: "Text opens a field for a word the machine cannot offer, such as <code>hello world</code>. It goes in as one argument. File names with a space are quoted the same way.",
    shot: "literal-text",
  },
  {
    title: "Each command is a block",
    text: "A block shows the line, the folder it ran in, its output, its exit status and how long it took. A running block shows its output live and has a stop button. Several can run side by side.",
    shot: "live-block",
  },
  {
    title: "Full-screen programs and the key bar",
    text: "A program such as <code>less</code> gets the whole screen. A key bar gives the keys a phone keyboard lacks: Esc, Tab, Ctrl, Alt, the arrows and the page keys.",
    shot: "full-screen",
  },
  {
    title: "Pager keys",
    text: "When a block waits for input without taking the screen, as <code>git log</code> does in its pager, it shows q, Space, the arrows and Enter under its output.",
    shot: "pager-keys",
  },
  {
    title: "Sessions keep their folder",
    text: "A session keeps its folder, exported variables, aliases and functions on the machine. Open several from Machines and settings in the menu and switch between them; each comes back where you left it.",
    shot: "menu-two-sessions",
  },
  {
    title: "Sessions are buffers",
    text: "The row under the command line opens a small frame in the manner of Emacs. Buffer lists your sessions and the open lists, <code>C-x</code> shows the keys that follow it, and Command runs anything by its name.",
    shot: "frame-switch-buffer",
  },
  {
    title: "History",
    text: "The empty line offers your recent lines, each with a button to run it again. History searches all older lines; a tap puts one back on the line to change or run.",
    shot: "history-palette",
  },
  {
    title: "Saved commands",
    text: "Save a line from its block's menu or from History. Saved lines head the empty line and the History list, and a tap puts one back on the line. They are kept on the server and shared by every session and machine.",
    shot: "saved-command",
  },
  {
    title: "Remote machines over ssh",
    text: "Every host of the server's ssh config is under Machines and settings, with its state: not connected, connecting, connected, or why it failed. A session on it gets its commands, files and completions from that machine, and the header names the machine. Nothing is installed there; it needs bash and a key login.",
    shot: "remote-session",
  },
  {
    title: "Type mode on a desktop",
    text: "With a real keyboard the line is a text field. Suggestions appear as you type, Tab completes and Enter runs. The phone has the same mode behind its keyboard button.",
    shot: "desktop-type-mode",
    wide: true,
  },
  {
    title: "Passkey login, installable",
    text: "You log in with a passkey, there is no password. A new device joins with a one-time code that the server prints. The page installs to the home screen and opens like an app.",
    shot: "login",
  },
];

const notBuiltYet = [
  "A route to reach it from the phone. That is why it is shown here as a recording.",
];

const knownLimits = [
  "A line ending in <code>exec</code> does not save its change of folder.",
  "A lost connection to a remote machine ends its running blocks. The session keeps its folder and variables, and the next command connects again.",
  "Letters for a full-screen program, such as <code>q</code> to leave <code>less</code>, come from the phone keyboard.",
  "The recording and the pictures come from a phone-sized browser, not from a phone.",
];

export function writeFeatureDocument(shots: string, path: string): void {
  writeFileSync(
    path,
    featureDocument((name) => imageData(join(shots, `${name}.jpg`))),
  );
}

function featureDocument(image: (name: string) => string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>web-shell: what it does</title>
<style>${style}</style>
</head>
<body>
<main>
<h1>web-shell</h1>
<p class="lead">${introduction.join(" ")}</p>
${features.map((feature) => featureSection(feature, image(feature.shot))).join("\n")}
<section>
<h2>Not built yet</h2>
<ul>${notBuiltYet.map((item) => `<li>${item}</li>`).join("")}</ul>
</section>
<section>
<h2>Known limits</h2>
<ul>${knownLimits.map((item) => `<li>${item}</li>`).join("")}</ul>
</section>
</main>
</body>
</html>
`;
}

function featureSection(feature: Feature, source: string): string {
  return `<section>
<h2>${feature.title}</h2>
<p>${feature.text}</p>
<img class="${feature.wide ? "wide" : "phone"}" src="${source}" alt="${feature.title}">
</section>`;
}

function imageData(path: string): string {
  return `data:image/jpeg;base64,${readFileSync(path).toString("base64")}`;
}

const style = `
:root {
  color-scheme: light dark;
  --text: #1d2129; --muted: #555d6b; --bg: #fbfbfc; --line: #d8dbe0; --code: #eef0f3;
}
@media (prefers-color-scheme: dark) {
  :root { --text: #e6e8eb; --muted: #a3aab5; --bg: #15171b; --line: #343840; --code: #24272d; }
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--bg); color: var(--text);
  font: 18px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
main { max-inline-size: 44rem; margin: 0 auto; padding: 1.5rem 1.1rem 3rem; }
h1 { font-size: 2rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.3rem; margin: 0 0 0.4rem; }
.lead { font-size: 1.1rem; color: var(--muted); }
section { padding-block: 1.6rem; border-block-start: 1px solid var(--line); }
p { margin: 0 0 1rem; }
code {
  font: 0.9em ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  background: var(--code); padding: 0.05em 0.3em; border-radius: 4px;
}
img {
  display: block; margin: 0 auto; block-size: auto;
  border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 4px 18px rgb(0 0 0 / 0.12);
}
img.phone { inline-size: min(100%, 300px); }
img.wide { inline-size: 100%; border-radius: 8px; }
ul { padding-inline-start: 1.2rem; margin: 0; }
li { margin-block-end: 0.6rem; }
`;
