import { describe, expect, it } from "vitest";
import type { TerminalSize } from "../../shared/protocol";
import { PendingBlock } from "./pendingBlock";
import type { BlockExit, BlockProcess } from "./target";
import { finished } from "./testing";

class RecordingBlock implements BlockProcess {
  readonly calls: string[] = [];
  readonly #output: ((data: string) => void)[] = [];
  readonly #exit: ((exit: BlockExit) => void)[] = [];

  constructor(readonly size: TerminalSize) {}

  onOutput(listener: (data: string) => void): void {
    this.#output.push(listener);
  }

  onExit(listener: (exit: BlockExit) => void): void {
    this.#exit.push(listener);
  }

  write(data: string): void {
    this.calls.push(`write ${data}`);
  }

  resize(size: TerminalSize): void {
    this.calls.push(`resize ${size.cols}x${size.rows}`);
  }

  signal(signal: string): void {
    this.calls.push(`signal ${signal}`);
  }

  finish(output: string): void {
    for (const listener of this.#output) listener(output);
    for (const listener of this.#exit) listener({ exitCode: 0, signal: null });
  }
}

function deferred(): { promise: Promise<void>; resolve(): void; reject(error: Error): void } {
  let resolve = () => {};
  let reject = (_error: Error) => {};
  const promise = new Promise<void>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const size = { cols: 80, rows: 24 };

describe("a block that starts once the session is ready", () => {
  it("starts at the latest size and passes on what it was given meanwhile", async () => {
    const ready = deferred();
    let started: RecordingBlock | undefined;
    const block = new PendingBlock(ready.promise, (at) => (started = new RecordingBlock(at)), size);
    const done = finished(block);
    block.write("typed early");
    block.resize({ cols: 100, rows: 30 });
    ready.resolve();
    await ready.promise;
    expect(started?.size).toEqual({ cols: 100, rows: 30 });
    expect(started?.calls).toEqual(["write typed early"]);
    block.signal("INT");
    expect(started?.calls).toEqual(["write typed early", "signal INT"]);
    started?.finish("out");
    expect(await done).toEqual({ output: "out", exit: { exitCode: 0, signal: null } });
  });

  it("never starts once signalled before the session is ready", async () => {
    const ready = deferred();
    let starts = 0;
    const block = new PendingBlock(ready.promise, (at) => (starts++, new RecordingBlock(at)), size);
    const done = finished(block);
    block.signal("HUP");
    ready.resolve();
    expect(await done).toEqual({ output: "", exit: { exitCode: null, signal: "SIGHUP" } });
    expect(starts).toBe(0);
  });

  it("ends with the reason when the session cannot be made ready", async () => {
    const ready = deferred();
    const block = new PendingBlock(ready.promise, (at) => new RecordingBlock(at), size);
    const done = finished(block);
    ready.reject(new Error("the machine is not connected"));
    expect(await done).toEqual({
      output: "web-shell: the machine is not connected\r\n",
      exit: { exitCode: 1, signal: null },
    });
  });
});
