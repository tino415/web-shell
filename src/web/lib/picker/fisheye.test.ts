import { describe, expect, it } from "vitest";
import {
  fineRow,
  fisheyeFor,
  hasLevels,
  heightOfPlace,
  placeAtHeight,
  rowBetweenLevels,
  rowsAround,
  rowsThatFit,
  trackFor,
  type RowBox,
} from "./fisheye";

const screenHeight = 782;
const track = trackFor(screenHeight);

function rowHolding(rows: RowBox[], height: number): number | undefined {
  return rows.find((row) => row.top <= height && height < row.top + row.height)?.index;
}

describe("the track", () => {
  it("leaves room for the banner and the bottom of the screen", () => {
    expect(track).toEqual({ top: 78, bottom: 698 });
  });

  it("keeps the banner's room on a low screen", () => {
    const low = trackFor(400);
    expect(low.top).toBe(78);
    expect(low.bottom).toBeCloseTo(348);
  });

  it("fits 103 rows in 620px", () => {
    expect(rowsThatFit(track)).toBe(103);
  });
});

describe("the levels", () => {
  it("come with 1260 rows and not with 103", () => {
    expect(hasLevels(fisheyeFor(1260, track, 300))).toBe(true);
    expect(hasLevels(fisheyeFor(103, track, 300))).toBe(false);
  });

  it("differ in the size of a row", () => {
    const fisheye = fisheyeFor(1260, track, 300);
    expect(rowBetweenLevels(fisheye, 0)).toBeCloseTo(fisheye.row);
    expect(rowBetweenLevels(fisheye, 1)).toBeCloseTo(fineRow);
    const halfway = rowBetweenLevels(fisheye, 0.5);
    expect(halfway).toBeGreaterThan(fisheye.row);
    expect(halfway).toBeLessThan(fineRow);
  });
});

describe("a short list", () => {
  it("opens centred on the finger", () => {
    expect(fisheyeFor(10, track, 400)).toEqual({ count: 10, row: 30, top: 250 });
  });

  it("stays on the track beside its ends", () => {
    expect(fisheyeFor(10, track, 100).top).toBe(78);
    expect(fisheyeFor(10, track, 690).top).toBe(398);
  });
});

describe("a place on the letters", () => {
  const long = fisheyeFor(1260, track, 388);
  const anchor = { height: 300, focus: 900 };

  it("is the height's share of the track without an anchor", () => {
    expect(placeAtHeight(388, long, track)).toBeCloseTo(630);
  });

  it.each([
    [78, 0],
    [189, 450],
    [300, 900],
    [499, 1080],
    [698, 1259.999],
  ])("at the height %d is %d around the anchor", (height, place) => {
    expect(placeAtHeight(height, long, track, anchor)).toBeCloseTo(place, 6);
  });

  it.each([
    [450, 189],
    [1080, 499],
  ])("%d sits at the height %d around the anchor", (place, height) => {
    expect(heightOfPlace(place, long, track, anchor)).toBeCloseTo(height, 6);
  });

  it("stays in the list above and below the track", () => {
    expect(placeAtHeight(0, long, track)).toBe(0);
    expect(placeAtHeight(780, long, track)).toBe(1259.999);
    expect(placeAtHeight(0, long, track, anchor)).toBe(0);
    expect(placeAtHeight(780, long, track, anchor)).toBe(1259.999);
  });

  it("keeps the anchor's focus with the anchor at an end of the track", () => {
    expect(placeAtHeight(78, long, track, { height: 78, focus: 500 })).toBe(500);
    expect(placeAtHeight(698, long, track, { height: 698, focus: 500 })).toBe(500);
    expect(heightOfPlace(0, long, track, { height: 300, focus: 0 })).toBe(300);
  });
});

describe("the rows drawn", () => {
  it.each([5, 20, 103, 1260])("of %d entries hold the finger's height in the focus", (count) => {
    const fisheye = fisheyeFor(count, track, 388);
    const end = fisheye.top + count * fisheye.row;
    for (let height = fisheye.top; height < end; height += 0.5) {
      const focus = placeAtHeight(height, fisheye, track);
      const rows = rowsAround(
        { focus, focusHeight: height, row: fisheye.row, ceiling: 0 },
        count,
        782,
      );
      expect(rowHolding(rows, height)).toBe(Math.floor(focus));
    }
  });

  it("are at least 14px high for the focus and two each side in a list of 6px rows", () => {
    const rows = rowsAround(
      { focus: 50.5, focusHeight: 388, row: 6, ceiling: 0 },
      103,
      screenHeight,
    );
    const enlarged = rows.filter(({ index }) => index >= 48 && index <= 52);
    expect(enlarged.map(({ index }) => index)).toEqual([48, 49, 50, 51, 52]);
    for (const { height } of enlarged) expect(height).toBeGreaterThanOrEqual(14);
  });

  it("follow each other without a gap", () => {
    const rows = rowsAround(
      { focus: 50.2, focusHeight: 388, row: 6, ceiling: 0 },
      103,
      screenHeight,
    );
    rows.slice(1).forEach((row, before) => {
      expect(row.index).toBe(rows[before]!.index + 1);
      expect(row.top).toBeCloseTo(rows[before]!.top + rows[before]!.height);
    });
  });

  it("are only the enlarged ones in a list too long to read", () => {
    const rows = rowsAround(
      { focus: 630.5, focusHeight: 388, row: 0.5, ceiling: 0 },
      1260,
      screenHeight,
    );
    expect(rows.map(({ index }) => index)).toEqual([628, 629, 630, 631, 632]);
  });
});

describe("the rows drawn under a ceiling", () => {
  const underTheCeiling = { focusHeight: 80, row: 0.3, ceiling: 78 };
  const rowOf = (rows: RowBox[], index: number) => rows.find((row) => row.index === index)!;

  it("hold the name under the finger a row below the ceiling", () => {
    const rows = rowsAround({ ...underTheCeiling, focus: 4.5 }, 878, screenHeight);
    expect(rowOf(rows, 4).top).toBeCloseTo(101);
    expect(rowOf(rows, 4).height).toBeCloseTo(46);
  });

  it("start the first name at the ceiling", () => {
    const rows = rowsAround({ ...underTheCeiling, focus: 0.9 }, 878, screenHeight);
    expect(rowOf(rows, 0).top).toBeCloseTo(78);
  });

  it("never start the name under the finger above the ceiling", () => {
    for (let focus = 0; focus < 12; focus += 0.01) {
      const rows = rowsAround({ ...underTheCeiling, focus }, 878, screenHeight);
      expect(rowOf(rows, Math.floor(focus)).top).toBeGreaterThanOrEqual(78 - 1e-9);
    }
  });

  it("move no row by a jump when the next name comes under the finger", () => {
    const before = rowsAround({ ...underTheCeiling, focus: 4.999 }, 878, screenHeight);
    const after = rowsAround({ ...underTheCeiling, focus: 5.001 }, 878, screenHeight);
    expect(Math.abs(rowOf(after, 5).top - rowOf(before, 5).top)).toBeLessThan(0.2);
    const first = rowsAround({ ...underTheCeiling, focus: 0.999 }, 878, screenHeight);
    const second = rowsAround({ ...underTheCeiling, focus: 1.001 }, 878, screenHeight);
    expect(Math.abs(rowOf(second, 1).top - rowOf(first, 1).top)).toBeLessThan(0.2);
  });

  it("push the name under the finger no further down than the screen has room for", () => {
    const lowScreen = 151;
    for (let focus = 0; focus < 12; focus += 0.01) {
      const rows = rowsAround({ ...underTheCeiling, ceiling: 108, focus }, 878, lowScreen);
      const { top, height } = rowOf(rows, Math.floor(focus));
      expect(top + height).toBeLessThanOrEqual(lowScreen + 1e-9);
    }
  });

  it("leave the rows at the finger's height on a screen with no room below the ceiling", () => {
    for (let focus = 0; focus < 12; focus += 0.01) {
      const view = { ...underTheCeiling, focus };
      expect(rowsAround(view, 878, 110)).toEqual(rowsAround({ ...view, ceiling: 0 }, 878, 110));
    }
  });

  it("leave the rows at the finger's height further down", () => {
    const rows = rowsAround(
      { ...underTheCeiling, focusHeight: 300, focus: 4.5 },
      878,
      screenHeight,
    );
    expect(rowOf(rows, 4).top).toBeCloseTo(277);
  });
});
