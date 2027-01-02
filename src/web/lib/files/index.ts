import type { Buffer, Editor, Feature } from "../kernel/contract";
import { LispError } from "../lisp/contract";
import { pathOnOneOf } from "../machine/machine-path";
import { FilesContent, type PartsOfFiles } from "./files-content.svelte";
import type { FilesToManage } from "./files-to-manage";
import filesSource from "./files.lisp?raw";
import FilesView from "./FilesView.svelte";

export type { FilesToManage } from "./files-to-manage";

const filesKind = "files";

export interface FilesFeature extends Feature {
  manage(wanted: FilesToManage): void;
}

interface SavedFiles {
  targetId: string;
  folder: string;
}

export function filesFeature(parts: PartsOfFiles): FilesFeature {
  let buffers: FilesBuffers | undefined;
  return {
    name: "files",
    views: { [filesKind]: FilesView },
    install: async (editor) => {
      buffers = new FilesBuffers(editor, parts);
      await installFiles(editor, buffers);
    },
    manage: (wanted) => buffers?.manage(wanted),
  };
}

async function installFiles(editor: Editor, buffers: FilesBuffers): Promise<void> {
  editor.registerBufferKind({
    kind: filesKind,
    saved: savedFiles,
    restore: async (saved) => buffers.restore(saved as SavedFiles),
    killed: (buffer) => filesIn(buffer)?.leave(),
  });
  editor.lisp.defineFunction({
    name: "refresh-files",
    button: "Refresh",
    category: "Files",
    doc: "Read the folder on screen again.",
    parameters: [],
    interactive: true,
    run: () => filesOnScreen(editor).refresh(),
  });
  await editor.load(filesSource, "files.lisp");
}

function savedFiles(buffer: Buffer): SavedFiles | undefined {
  const files = filesIn(buffer);
  return files && { targetId: files.targetId, folder: files.explorer.path };
}

function filesIn({ content }: Buffer): FilesContent | undefined {
  return content instanceof FilesContent ? content : undefined;
}

function filesOnScreen({ current }: Editor): FilesContent {
  const files = current && filesIn(current);
  if (files) return files;
  throw new LispError("user-error", "This buffer shows no folder");
}

class FilesBuffers {
  constructor(
    private readonly editor: Editor,
    private readonly parts: PartsOfFiles,
  ) {}

  manage(wanted: FilesToManage): void {
    const there = this.#bufferOf(wanted.targetId);
    const buffer = there ?? this.#newBuffer(wanted.targetId);
    if (!buffer) return;
    const files = filesIn(buffer)!;
    if (wanted.show === "thisFolder") {
      if (!files.change.isRunning) void files.open(wanted);
    } else if (there) void files.comeBack();
    else void files.open({ path: wanted.folderWhenThereIsNone });
    this.editor.show(buffer);
  }

  restore({ targetId, folder }: SavedFiles): Buffer | undefined {
    const there = this.#bufferOf(targetId);
    if (there) return there;
    const buffer = this.#newBuffer(targetId);
    if (buffer) void filesIn(buffer)!.open({ path: folder });
    return buffer;
  }

  #bufferOf(targetId: string): Buffer | undefined {
    return this.editor.buffers.find((buffer) => filesIn(buffer)?.targetId === targetId);
  }

  #newBuffer(targetId: string): Buffer | undefined {
    const { editor, parts } = this;
    const target = parts.shell.targets.find(({ id }) => id === targetId);
    if (!target) return undefined;
    const content = new FilesContent(targetId, parts, {
      followsTo: (folder) => {
        const directory = pathOnOneOf(parts.shell.targets, targetId, folder);
        if (directory !== undefined) buffer.directory = directory;
      },
      isKilled: () => !editor.buffers.includes(buffer),
      isOnScreen: () => editor.current === buffer,
      tellInTheMessageLine: (says) => editor.message(says),
    });
    const buffer = editor.createBuffer({
      kind: filesKind,
      name: `*files* ${target.label}`,
      mode: "files-mode",
      content,
      readOnly: true,
    });
    return buffer;
  }
}
