import type { Editor } from "../kernel/contract";
import { intern, type NativeFunction } from "../lisp";
import { userError } from "../text/target";
import { textContentOf } from "../text/text-buffers";
import { spanKey, type Step } from "./diagram";
import {
  diagramController,
  openDiagram,
  type DiagramController,
} from "./diagram-controller.svelte";
import { isDiagram, showAsText } from "./modes";
import { nextStyle } from "./style";
import type { StyleStore } from "./style-store";
import { defineStyleVariable, STYLE_VARIABLE, styleIn } from "./style-variable.svelte";

type Command = Omit<NativeFunction, "parameters" | "interactive" | "category">;

export function defineDiagramCommands(editor: Editor, styles: StyleStore): void {
  defineStyleVariable(editor, styles);
  for (const command of diagramCommands(editor, styles)) {
    editor.lisp.defineFunction({
      ...command,
      parameters: [],
      interactive: true,
      category: "Diagram",
    });
  }
}

function diagramCommands(editor: Editor, styles: StyleStore): Command[] {
  const inDiagram = (act: (controller: DiagramController) => unknown) => () =>
    act(currentDiagram(editor));
  const onSelectedStep = (act: (controller: DiagramController, step: Step) => unknown) =>
    inDiagram((controller) => {
      const step = controller.selectedStep;
      if (!step) throw userError("Select a step first");
      return act(controller, step);
    });
  return [
    {
      name: "diagram-show",
      label: "Diagram",
      doc: "Show this Lisp file as a diagram. Nothing of it is run.",
      run: () => showDiagram(editor),
    },
    {
      name: "diagram-show-text",
      label: "Text",
      doc: "Show the text of this diagram, with the cursor on what was selected.",
      run: () => showText(editor),
    },
    {
      name: "diagram-cycle-style",
      label: "Style",
      doc: "Draw every diagram in the next style: flow, blocks or tree.",
      run: () => cycleStyle(editor, styles),
    },
    {
      name: "diagram-next-step",
      label: "Next",
      doc: "Select the next step of the diagram.",
      run: inDiagram((controller) => controller.selectNext(1)),
    },
    {
      name: "diagram-previous-step",
      label: "Previous",
      doc: "Select the previous step of the diagram.",
      run: inDiagram((controller) => controller.selectNext(-1)),
    },
    {
      name: "diagram-add-step",
      label: "Add step",
      doc: "Add a step below the selected one, or at the end of the selected command.",
      run: inDiagram((controller) => controller.addStepToTheSelection()),
    },
    {
      name: "diagram-edit-step",
      label: "Edit",
      doc: "Edit the text of the selected step.",
      run: onSelectedStep((controller, step) => controller.editStep(step)),
    },
    {
      name: "diagram-delete-step",
      label: "Delete",
      doc: "Delete the selected step.",
      run: onSelectedStep((controller, step) => controller.deletePart(step)),
    },
    {
      name: "diagram-move-step-up",
      label: "Up",
      doc: "Move the selected step before the one above it.",
      run: onSelectedStep((controller, step) => controller.moveStep(step, -1)),
    },
    {
      name: "diagram-move-step-down",
      label: "Down",
      doc: "Move the selected step after the one below it.",
      run: onSelectedStep((controller, step) => controller.moveStep(step, 1)),
    },
    {
      name: "diagram-toggle-fold",
      label: "Fold",
      doc: "Fold the selected step of the tree, or unfold it.",
      run: onSelectedStep((controller, step) => {
        if (controller.style !== "tree") throw userError("Only the tree folds");
        controller.toggleFold(spanKey(step));
      }),
    },
    {
      name: "diagram-new-command",
      label: "New command",
      doc: "Add a new command at the end of the file.",
      run: inDiagram((controller) => controller.newCommand()),
    },
  ];
}

function currentDiagram(editor: Editor): DiagramController {
  const buffer = editor.current;
  if (!buffer || !isDiagram(buffer)) throw userError("Not in a diagram");
  return diagramController(editor, buffer);
}

function showDiagram(editor: Editor): void {
  const buffer = editor.current;
  if (!buffer || !openDiagram(editor, buffer))
    throw userError("Only a Lisp file opens as a diagram");
}

function showText(editor: Editor): void {
  const buffer = editor.current;
  if (!buffer || !textContentOf(buffer)) throw userError("Not in a diagram");
  if (isDiagram(buffer)) diagramController(editor, buffer).showText();
  else showAsText(buffer);
}

function cycleStyle(editor: Editor, styles: StyleStore): void {
  const style = nextStyle(styleIn(editor));
  editor.lisp.setVariable(STYLE_VARIABLE, intern(style));
  styles.save(style);
  editor.message(`Diagram style: ${style}`);
}
