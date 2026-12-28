import {
  fineRow,
  hasLevels,
  heightOnTrack,
  placeAtHeight,
  placeInList,
  type Anchor,
  type Fisheye,
  type Track,
} from "./fisheye";

export const edgeWidth = 24;
export const travelThatDecides = 4;
export const inwardSlideThatOpens = 14;
export const namesStartShare = 0.62;
export const lettersReturnShare = 0.78;
export const travelThatShowsDirection = 8;

export interface Point {
  x: number;
  y: number;
}

export interface TrailPoint extends Point {
  travelled: number;
}

export interface Screen {
  width: number;
  track: Track;
}

export type Level = "letters" | "names";

export interface Slide {
  at: Point;
  level: Level;
  focus: number;
  anchor: Anchor | undefined;
  cancelling: boolean;
  trail: readonly TrailPoint[];
}

export type Lift = { kind: "picked"; index: number } | { kind: "cancelled" };

export function beginsInTheEdge(at: Point, screenWidth: number): boolean {
  return at.x >= screenWidth - edgeWidth;
}

export function hasLeftTheStart(startedAt: Point, at: Point): boolean {
  return distance(startedAt, at) >= travelThatDecides;
}

export function firstMoveIsInward(startedAt: Point, at: Point): boolean {
  return startedAt.x - at.x > Math.abs(at.y - startedAt.y);
}

export function hasSlidIn(startedAt: Point, at: Point): boolean {
  return startedAt.x - at.x >= inwardSlideThatOpens;
}

export function slideOpenedAt(
  startedAt: Point,
  at: Point,
  fisheye: Fisheye,
  screen: Screen,
): Slide {
  return {
    at,
    level: "letters",
    focus: placeAtHeight(at.y, fisheye, screen.track),
    anchor: undefined,
    cancelling: beginsInTheEdge(at, screen.width),
    trail: trailWith([{ ...startedAt, travelled: 0 }], at),
  };
}

export function slideMovedTo(slide: Slide, at: Point, fisheye: Fisheye, screen: Screen): Slide {
  if (distance(slide.at, at) === 0) return slide;
  const moved: Slide = {
    ...slide,
    at,
    cancelling: beginsInTheEdge(at, screen.width),
    trail: trailWith(slide.trail, at),
  };
  if (hasLevels(fisheye) && isSideways(moved.trail)) {
    return anchoredAtTheFinger({ ...moved, level: levelAt(slide.level, at, screen) }, screen);
  }
  if (slide.level === "names") {
    const focus = placeInList(slide.focus + (at.y - slide.at.y) / fineRow, fisheye);
    return anchoredAtTheFinger({ ...moved, focus }, screen);
  }
  return { ...moved, focus: placeAtHeight(at.y, fisheye, screen.track, slide.anchor) };
}

export function lifted(slide: Slide): Lift {
  if (slide.cancelling) return { kind: "cancelled" };
  return { kind: "picked", index: Math.floor(slide.focus) };
}

function trailWith(trail: readonly TrailPoint[], at: Point): readonly TrailPoint[] {
  const last = trail.at(-1)!;
  const travelled = last.travelled + distance(last, at);
  const longer = [...trail, { ...at, travelled }];
  const oldestNeeded = longer.findLastIndex(
    (point) => travelled - point.travelled >= travelThatShowsDirection,
  );
  return longer.slice(Math.max(0, oldestNeeded));
}

function isSideways(trail: readonly TrailPoint[]): boolean {
  const from = pointTravelledBack(trail, travelThatShowsDirection);
  const newest = trail.at(-1)!;
  return Math.abs(newest.x - from.x) > Math.abs(newest.y - from.y);
}

function pointTravelledBack(trail: readonly TrailPoint[], travel: number): Point {
  const [oldest, next] = [trail[0]!, trail[1]!];
  const wanted = trail.at(-1)!.travelled - travel;
  const share = Math.max(0, (wanted - oldest.travelled) / (next.travelled - oldest.travelled));
  return { x: oldest.x + (next.x - oldest.x) * share, y: oldest.y + (next.y - oldest.y) * share };
}

function levelAt(level: Level, { x }: Point, { width }: Screen): Level {
  if (x < width * namesStartShare) return "names";
  if (x > width * lettersReturnShare) return "letters";
  return level;
}

function anchoredAtTheFinger(slide: Slide, { track }: Screen): Slide {
  const height = heightOnTrack(slide.at.y, track);
  return { ...slide, anchor: { height, focus: slide.focus } };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
