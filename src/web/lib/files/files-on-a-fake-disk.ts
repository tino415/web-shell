import type { Buffer } from "../kernel/contract";
import { FakeEditor } from "../screen/fake-editor.svelte";
import type { FilesInEditor } from "./entry-change.svelte";
import { FakeShellOnDisk } from "./fake-disk.svelte";
import { FilesContent, type PartsOfFiles } from "./files-content.svelte";
import { filesFeature, type FilesFeature } from "./index";

const nothingIsOpen: FilesInEditor = {
  openAt: async () => [],
  whileChanging: async (_targetId, _paths, change) => void (await change()),
};

export class FilesOnAFakeDisk {
  readonly editor = new FakeEditor();
  readonly shell = new FakeShellOnDisk();
  readonly #feature: FilesFeature;

  constructor(parts: Partial<PartsOfFiles> = {}) {
    this.#feature = filesFeature({
      shell: this.shell,
      filesInEditor: nothingIsOpen,
      openInEditor: async () => false,
      showBlock: () => undefined,
      onChanged: () => undefined,
      ...parts,
    });
  }

  async install(): Promise<void> {
    await this.#feature.install(this.editor);
  }

  get manage(): FilesFeature["manage"] {
    return this.#feature.manage;
  }

  get buffer(): Buffer {
    return this.editor.current!;
  }

  get files(): FilesContent {
    return this.buffer.content as FilesContent;
  }

  kindOfBuffer() {
    return this.editor.bufferKinds.get("files")!;
  }
}
