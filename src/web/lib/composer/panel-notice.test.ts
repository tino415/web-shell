import { describe, expect, test } from "vitest";
import { noticeFor } from "./panel-notice";

const some = { candidates: ["git"] };
const none = { candidates: [] };

describe("noticeFor", () => {
  test("candidates on show need no notice, whatever is on its way", () => {
    expect(noticeFor("slow", some)).toBe("none");
    expect(noticeFor("failed", some)).toBe("none");
  });

  test("a quick wait shows nothing, a long one says so", () => {
    expect(noticeFor("waiting", null)).toBe("none");
    expect(noticeFor("slow", null)).toBe("slow");
  });

  test("a failure is said quietly", () => {
    expect(noticeFor("failed", null)).toBe("failed");
  });

  test("an answer with nothing in it says there is nothing", () => {
    expect(noticeFor("ready", none)).toBe("nothing");
  });
});
