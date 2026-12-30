import "@testing-library/svelte/vitest";
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import NewVersionToast from "./NewVersionToast.svelte";

function renderToast() {
  const [onReload, onPutAway] = [vi.fn(), vi.fn()];
  render(NewVersionToast, { onReload, onPutAway });
  return { toast: within(screen.getByRole("status")), onReload, onPutAway };
}

describe("the toast of a new version", () => {
  it("says so and does nothing by itself", () => {
    const { toast, onReload, onPutAway } = renderToast();
    expect(toast.getByText("A new version is ready.")).toBeInstanceOf(HTMLElement);
    expect(onReload).not.toHaveBeenCalled();
    expect(onPutAway).not.toHaveBeenCalled();
  });

  it("reloads on Reload and is put away by its cross", async () => {
    const { toast, onReload, onPutAway } = renderToast();
    await fireEvent.click(toast.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledOnce();
    await fireEvent.click(toast.getByRole("button", { name: "Put away" }));
    expect(onPutAway).toHaveBeenCalledOnce();
  });
});
