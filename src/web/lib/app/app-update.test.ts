import { describe, expect, it, vi } from "vitest";
import { AppUpdate, type WorkerEvents } from "./app-update.svelte";

function watchedUpdate() {
  const reloadPage = vi.fn();
  const activate = vi.fn(async () => undefined);
  let events: WorkerEvents | undefined;
  const update = new AppUpdate(reloadPage);
  update.watch((given) => {
    events = given;
    return activate;
  });
  return { update, reloadPage, activate, worker: events! };
}

describe("AppUpdate", () => {
  it("offers a waiting version without reloading the page", () => {
    const { update, reloadPage, worker } = watchedUpdate();
    expect(update.ready).toBe(false);
    worker.newVersionWaiting();
    expect(update.ready).toBe(true);
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it("activates the waiting version on Reload and reloads once it controls the page", async () => {
    const { update, reloadPage, activate, worker } = watchedUpdate();
    worker.newVersionWaiting();
    await update.reload();
    expect(activate).toHaveBeenCalled();
    expect(reloadPage).not.toHaveBeenCalled();
    worker.newVersionInControl();
    expect(reloadPage).toHaveBeenCalledOnce();
  });

  it("does not reload when another tab let the new version take control", () => {
    const { update, reloadPage, worker } = watchedUpdate();
    worker.newVersionInControl();
    expect(reloadPage).not.toHaveBeenCalled();
    expect(update.ready).toBe(true);
  });

  it("reloads at once when the new version already controls the page", async () => {
    const { update, reloadPage, activate, worker } = watchedUpdate();
    worker.newVersionInControl();
    await update.reload();
    expect(reloadPage).toHaveBeenCalledOnce();
    expect(activate).not.toHaveBeenCalled();
  });
});
