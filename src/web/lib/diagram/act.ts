import type { Editor } from "../kernel/contract";
import { LispError } from "../lisp";

export function act(editor: Editor, work: () => unknown): Promise<void> {
  editor.clearEcho();
  return Promise.resolve()
    .then(work)
    .then(
      () => undefined,
      (error: unknown) => {
        if (error instanceof LispError && error.condition === "quit") return;
        editor.report(error);
      },
    );
}
