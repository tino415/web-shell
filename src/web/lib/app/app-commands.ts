import type { Editor } from "../kernel";
import { LispError } from "../lisp/contract";

export interface AppActions {
  buildId: string;
  reload(): void | Promise<void>;
  reconnect(): void;
}

export function defineAppCommands(editor: Editor, app: AppActions): void {
  editor.lisp.defineVariable({
    name: "web-shell-build",
    doc: "The build of web-shell this page runs.",
    get: () => app.buildId,
  });
  editor.lisp.defineFunction({
    name: "web-shell-version",
    doc: "Show the build of web-shell this page runs.",
    parameters: [],
    interactive: true,
    label: "Version",
    category: "App",
    run: () => editor.message(`web-shell build ${app.buildId}`),
  });
  editor.lisp.defineFunction({
    name: "reload-app",
    doc: "Load the page again, with the new version when one is ready.",
    parameters: [],
    interactive: true,
    label: "Reload",
    category: "App",
    run: () => {
      if (editor.loading)
        throw new LispError(
          "user-error",
          "Reload waits until the init file has loaded. Quit stops it.",
        );
      return app.reload();
    },
  });
  editor.lisp.defineFunction({
    name: "reconnect",
    doc: "Connect to the server again now.",
    parameters: [],
    interactive: true,
    label: "Reconnect",
    category: "App",
    run: () => app.reconnect(),
  });
}
