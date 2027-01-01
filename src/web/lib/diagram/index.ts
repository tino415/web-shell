import type { Editor, Feature } from "../kernel/contract";
import { defineDiagramCommands } from "./commands";
import DiagramView from "./DiagramView.svelte";
import diagramLisp from "./diagram.lisp?raw";
import { DIAGRAM_VIEW, modePairs } from "./modes";
import { browserStyleStore, type StyleStore } from "./style-store";

export { openDiagram, selectWhatHoldsTheCursor } from "./diagram-controller.svelte";
export { isDiagram, textModeBehind } from "./modes";

export function diagramFeature({
  styles = browserStyleStore(),
}: { styles?: StyleStore } = {}): Feature {
  return {
    name: "diagram",
    views: { [DIAGRAM_VIEW]: DiagramView },
    async install(editor) {
      defineDiagramCommands(editor, styles);
      await editor.load(diagramLisp, "diagram.lisp");
      putDiagramFirstInTheRowsOfLisp(editor);
    },
  };
}

function putDiagramFirstInTheRowsOfLisp(editor: Editor): void {
  for (const { text } of modePairs) {
    const mode = editor.modeNamed(text)!;
    mode.touchRow = [{ command: "diagram-show" }, ...mode.touchRow];
  }
}
