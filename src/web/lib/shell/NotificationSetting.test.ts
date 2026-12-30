import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  notificationTexts,
  type NotificationState,
} from "../notifications/device-notifications.svelte";
import type { NotificationChoice } from "../notifications/notification-choice";
import NotificationSetting from "./NotificationSetting.svelte";

afterEach(cleanup);

function renderWith(state: NotificationState) {
  const onChange = vi.fn<(choice: NotificationChoice) => void>();
  render(NotificationSetting, { state, onChange });
  return onChange;
}

const button = (name: string) => screen.getByRole("button", { name });
const pressed = () =>
  ["Off", "On"].filter((name) => button(name).getAttribute("aria-pressed") === "true");

describe("the notification setting", () => {
  it.each<[NotificationState, string]>([
    ["off", "Off"],
    ["turningOn", "On"],
    ["on", "On"],
    ["unanswered", "Off"],
    ["blocked", "Off"],
    ["unsupported", "Off"],
    ["unreachable", "Off"],
    ["failed", "Off"],
  ])("in the state %s presses %s and says what that means", (state, name) => {
    renderWith(state);
    expect(pressed()).toEqual([name]);
    expect(screen.getByRole("status").textContent).toBe(notificationTexts[state]);
  });

  it("is red for what went wrong alone", () => {
    const isRed = (state: NotificationState) => {
      cleanup();
      renderWith(state);
      return screen.getByRole("status").classList.contains("failed");
    };
    const states = Object.keys(notificationTexts) as NotificationState[];
    expect(states.filter((state) => !isRed(state))).toEqual(["off", "turningOn", "on"]);
  });

  it("passes the choice on", async () => {
    const onChange = renderWith("off");
    await fireEvent.click(button("On"));
    await fireEvent.click(button("Off"));
    expect(onChange.mock.calls).toEqual([["on"], ["off"]]);
  });
});
