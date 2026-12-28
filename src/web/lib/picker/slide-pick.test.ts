import { describe, expect, it } from "vitest";
import { fisheyeFor, trackFor } from "./fisheye";
import {
  beginsInTheEdge,
  firstMoveIsInward,
  hasLeftTheStart,
  hasSlidIn,
  lifted,
  slideMovedTo,
  slideOpenedAt,
  type Point,
  type Screen,
  type Slide,
} from "./slide-pick";

const screen: Screen = { width: 390, track: trackFor(782) };
const everyCommand = fisheyeFor(1260, screen.track, 388);
const shortList = fisheyeFor(20, screen.track, 388);

function opened(at: Point = { x: 350, y: 388 }, fisheye = everyCommand): Slide {
  return slideOpenedAt({ x: 380, y: at.y }, at, fisheye, screen);
}

function movedStraight(slide: Slide, to: Point, stepOf = 3): Slide {
  const from = slide.at;
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / stepOf);
  let moved = slide;
  for (let step = 1; step <= steps; step++) {
    const share = step / steps;
    const at = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
    moved = slideMovedTo(moved, at, everyCommand, screen);
  }
  return moved;
}

const atTheNames = () => movedStraight(opened(), { x: 200, y: 388 });

describe("the start of a slide", () => {
  it("is in the 24px at the right edge", () => {
    expect(beginsInTheEdge({ x: 366, y: 300 }, 390)).toBe(true);
    expect(beginsInTheEdge({ x: 365, y: 300 }, 390)).toBe(false);
  });

  it("is a first move that goes more inward than up or down", () => {
    const startedAt = { x: 380, y: 300 };
    expect(firstMoveIsInward(startedAt, { x: 372, y: 303 })).toBe(true);
    expect(firstMoveIsInward(startedAt, { x: 377, y: 308 })).toBe(false);
    expect(firstMoveIsInward(startedAt, { x: 388, y: 300 })).toBe(false);
  });

  it("is not decided before the finger went 4px", () => {
    const startedAt = { x: 380, y: 300 };
    expect(hasLeftTheStart(startedAt, { x: 380, y: 303 })).toBe(false);
    expect(hasLeftTheStart(startedAt, { x: 376, y: 300 })).toBe(true);
  });

  it("opens the list after 14px", () => {
    const startedAt = { x: 380, y: 300 };
    expect(hasSlidIn(startedAt, { x: 366, y: 300 })).toBe(true);
    expect(hasSlidIn(startedAt, { x: 367, y: 300 })).toBe(false);
  });

  it("opens at the letters, at the finger's height, with no anchor", () => {
    const slide = opened();
    expect(slide.level).toBe("letters");
    expect(slide.focus).toBeCloseTo(630);
    expect(slide.anchor).toBeUndefined();
    expect(slide.trail[0]).toEqual({ x: 380, y: 388, travelled: 0 });
  });
});

describe("the lift", () => {
  it("picks nothing in the 24px at the right edge", () => {
    expect(lifted(opened({ x: 366, y: 388 }))).toEqual({ kind: "cancelled" });
    const back = movedStraight(atTheNames(), { x: 366, y: 388 });
    expect(lifted(back)).toEqual({ kind: "cancelled" });
  });

  it("picks the row of the focus anywhere else", () => {
    expect(lifted(opened({ x: 365, y: 388.1 }))).toEqual({ kind: "picked", index: 630 });
    const farLeft = movedStraight(opened({ x: 350, y: 388.1 }), { x: 2, y: 388.1 });
    expect(lifted(farLeft)).toEqual({ kind: "picked", index: 630 });
  });
});

describe("a move of the finger", () => {
  it("that is more sideways than up or down keeps the focus and anchors the letters", () => {
    const slide = slideMovedTo(opened(), { x: 341, y: 388 }, everyCommand, screen);
    const moved = slideMovedTo(slide, { x: 338, y: 390 }, everyCommand, screen);
    expect(moved.focus).toBe(slide.focus);
    expect(moved.anchor).toEqual({ height: 390, focus: slide.focus });
  });

  it("of 10px left and 10px down counts as up or down", () => {
    const slide = opened();
    const moved = slideMovedTo(slide, { x: 340, y: 398 }, everyCommand, screen);
    expect(moved.focus).toBeGreaterThan(slide.focus);
    expect(moved.anchor).toBeUndefined();
  });

  it("straight left ends at the names with the focus the list opened with", () => {
    const moved = movedStraight(opened(), { x: 200, y: 388 });
    expect(moved.level).toBe("names");
    expect(moved.focus).toBe(opened().focus);
  });

  it("judges a turn after a fast stroke over its last 8px alone", () => {
    const strokedDown = slideMovedTo(opened(), { x: 350, y: 408 }, everyCommand, screen);
    const turned = slideMovedTo(strokedDown, { x: 344, y: 409 }, everyCommand, screen);
    expect(turned.focus).toBe(strokedDown.focus);
    expect(turned.anchor).toEqual({ height: 409, focus: strokedDown.focus });
  });

  it("changes nothing when the finger stays", () => {
    const slide = atTheNames();
    expect(slideMovedTo(slide, { ...slide.at }, everyCommand, screen)).toBe(slide);
  });

  it("keeps only the trail that covers 8px", () => {
    const { trail } = movedStraight(opened(), { x: 200, y: 388 }, 1);
    expect(trail.at(-1)!.travelled - trail[0]!.travelled).toBeCloseTo(8);
  });
});

describe("the levels", () => {
  it("go to the names left of 62% of the width", () => {
    expect(movedStraight(opened(), { x: 243, y: 388 }).level).toBe("letters");
    expect(movedStraight(opened(), { x: 241, y: 388 }).level).toBe("names");
  });

  it("go back to the letters right of 78% of the width", () => {
    expect(movedStraight(atTheNames(), { x: 304, y: 388 }).level).toBe("names");
    expect(movedStraight(atTheNames(), { x: 305, y: 388 }).level).toBe("letters");
  });

  it("move by one name for 14px at the names", () => {
    const goingDown = movedStraight(atTheNames(), { x: 200, y: 397 });
    const further = slideMovedTo(goingDown, { x: 200, y: 411 }, everyCommand, screen);
    expect(further.focus - goingDown.focus).toBeCloseTo(1);
    expect(further.anchor).toEqual({ height: 411, focus: further.focus });
  });

  it("lay the letters out around the name the finger left", () => {
    const named = movedStraight(atTheNames(), { x: 200, y: 460 });
    const back = movedStraight(named, { x: 330, y: 460 });
    expect(back.level).toBe("letters");
    expect(back.focus).toBe(named.focus);
    const atTheTop = movedStraight(back, { x: 330, y: 78 });
    expect(atTheTop.focus).toBeCloseTo(0);
  });

  it("are not there for a list that fits", () => {
    const slide = opened({ x: 350, y: 388 }, shortList);
    const moved = slideMovedTo(slide, { x: 100, y: 418 }, shortList, screen);
    expect(moved.level).toBe("letters");
    expect(moved.anchor).toBeUndefined();
    expect(moved.focus - slide.focus).toBeCloseTo(1);
  });
});
