import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { diagramFeature } from "../diagram";
import { diagramController } from "../diagram/diagram-controller.svelte";
import DiagramView from "../diagram/DiagramView.svelte";
import { MemoryStyleStore } from "../diagram/fake-editor.svelte";
import { DIAGRAM_STYLES } from "../diagram/style";
import { stepsInOrder } from "../diagram/walk";
import type { Buffer } from "../kernel";
import { createFakeMachine } from "../text/fake-machine";
import { textFeature } from "../text";
import { createTextBuffer, textContentOf } from "../text/text-buffers";
import { box, FakeShell, sessionOn } from "./fake-shell";
import initExample from "./init-example.lisp?raw";

const switchBranch = `(defcommand switch-branch ()
  "Switch the shell's folder to one of its git branches."
  :label "Switch branch"
  (shell-run "git switch --"
             (completing-read
              "Branch: "
              (shell-lines "git branch --format='%(refname:short)'")
              t)))

(add-to-list 'touch-row 'switch-branch)
`;

const showCommit = `(defcommand show-commit ()
  "Show one of the last 30 commits of the shell's folder."
  :label "Show commit"
  (let ((picked (completing-read "Commit: "
                                 (shell-lines "git log -n 30 --format='%s %h'")
                                 t)))
    (shell-run "git --no-pager show --stat" (car (last (split-string picked))))))
`;

const pushThisBranch = `(defcommand push-this-branch ()
  "Put the push of the branch you are on onto the command line."
  :label "Push branch"
  (shell-insert "git push -u origin"
                (or (car (shell-lines "git branch --show-current"))
                    (user-error "No branch is checked out"))))
`;

const examples = [
  {
    name: "of the build",
    text: initExample,
    inside: ["shell-run", "completing-read", "shell-lines", "add-to-list", "define-key"],
  },
  {
    name: "that switches the branch",
    text: switchBranch,
    inside: ["shell-run", "completing-read", "shell-lines", "add-to-list"],
  },
  {
    name: "that shows a commit",
    text: showCommit,
    inside: ["shell-run", "car", "last", "split-string"],
  },
  { name: "that pushes the branch", text: pushThisBranch, inside: ["shell-insert"] },
];

let fake: FakeShell;
let styles: MemoryStyleStore;

beforeEach(async () => {
  fake = await FakeShell.with([sessionOn(box, "s1")]);
  styles = new MemoryStyleStore();
  for (const feature of [textFeature({ machine: createFakeMachine().machine }), diagram()])
    await feature.install(fake.editor);
});

const diagram = () => diagramFeature({ styles });

afterEach(() => {
  cleanup();
  fake.stop();
});

async function drawn(text: string): Promise<Buffer> {
  const buffer = await createTextBuffer(fake.editor, { name: "init.lisp", text });
  fake.editor.show(buffer);
  await fake.editor.runCommand("diagram-show");
  render(DiagramView, { editor: fake.editor, buffer });
  return buffer;
}

describe.each(examples)("the file $name", ({ text, inside }) => {
  it("has a named slot for each argument of every call the app describes", async () => {
    const { diagram } = diagramController(fake.editor, await drawn(text)).projection;
    const everyCall = stepsInOrder(diagram, (slots) =>
      slots.flatMap(({ call }) => (call ? [call] : [])),
    );
    const described = everyCall.filter(
      ({ type, head }) => type === "call" && fake.editor.lisp.describeFunction(head),
    );
    expect(described.map(({ head }) => head)).toEqual(expect.arrayContaining(inside));
    for (const { head, slots, node } of described) {
      expect([head, slots.length]).toEqual([
        head,
        node.kind === "list" && node.children.length - 1,
      ]);
      for (const slot of slots)
        expect([head, slot.text, slot.parameter?.name]).not.toContain(undefined);
    }
  });

  it.each(DIAGRAM_STYLES)("draws as %s and comes back unchanged", async (style) => {
    styles.saved = style;
    await fake.editor.lisp.evaluateSource(`(setq diagram-style '${style})`, "test");
    const buffer = await drawn(text);
    expect(screen.getByTestId("diagram").dataset.style).toBe(style);
    expect(screen.queryByTestId("parse-error")).toBeNull();
    expect(screen.getAllByTestId("definition")).toHaveLength(text.match(/^\(defcommand/gm)!.length);
    expect(screen.getAllByTestId("step").length).toBeGreaterThan(0);
    await fake.editor.runCommand("diagram-show-text");
    expect(buffer).toMatchObject({ view: "text", modified: false });
    expect(textContentOf(buffer)!.text()).toBe(text);
  });
});
