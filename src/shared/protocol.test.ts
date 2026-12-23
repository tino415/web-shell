import { expect, test } from "vitest";
import { websocketPath } from "./protocol";

test("the websocket lives at /ws", () => {
  expect(websocketPath).toBe("/ws");
});
