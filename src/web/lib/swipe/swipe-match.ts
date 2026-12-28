import type { CandidateKind } from "../../../shared/completion";
import type { Layout, Point } from "./key-layout";

export const trailSpacingInKeys = 0.35;
export const travelThatMakesASwipeInKeys = 0.6;
export const startMayMissByKeys = 1.5;
export const aLetterWeighsAsPoints = 6;
export const anEndWeighsAsPoints = 12;
export const costOfStoppingEarlyInKeys = 0.12;
export const costOfTheLastRankInKeys = 0.1;
export const ranksThatCount = 40;
export const worstCostShownInKeys = 0.7;

const fewestLetters = 2;

export interface Spelt {
  label: string;
  kind: CandidateKind;
}

export interface SwipeMatch<Word> {
  word: Word;
  cost: number;
  whole: boolean;
}

interface Trail {
  points: readonly Point[];
  keysToLetter(letter: string): readonly number[];
  keysToStretch(from: string, to: string): readonly number[];
}

type Fit = Pick<SwipeMatch<unknown>, "cost" | "whole">;

export function wordsSwiped<Word extends Spelt>(
  points: readonly Point[],
  words: readonly Word[],
  layout: Layout,
): SwipeMatch<Word>[] {
  const trail = trailToMatch(points, layout);
  return words
    .flatMap((word, rank) => {
      const fit = fitOf(trail, lettersToSwipe(spellingOf(word)));
      return fit === undefined
        ? []
        : [{ word, whole: fit.whole, cost: fit.cost + costOfRank(rank) }];
    })
    .filter(({ cost }) => cost <= worstCostShownInKeys)
    .sort((a, b) => a.cost - b.cost);
}

export function isASwipe(points: readonly Point[], layout: Layout): boolean {
  const start = points[0];
  if (start === undefined) return false;
  const farthest = Math.max(...points.map((point) => distance(start, point)));
  return farthest >= travelThatMakesASwipeInKeys * layout.keyWidth;
}

export function canBeSwiped(word: Spelt): boolean {
  return lettersToSwipe(spellingOf(word)).length >= fewestLetters;
}

export function spellingOf({ label, kind }: Spelt): string {
  if (kind !== "file" && kind !== "directory") return label;
  return label.replace(/\/+$/, "").split("/").at(-1)!;
}

export function lettersToSwipe(spelling: string): string {
  return spelling
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1+/g, "$1");
}

function costOfRank(rank: number): number {
  return (costOfTheLastRankInKeys * Math.min(rank, ranksThatCount)) / ranksThatCount;
}

function fitOf(trail: Trail, letters: string): Fit | undefined {
  const length = trail.points.length;
  if (letters.length < fewestLetters || length < fewestLetters) return undefined;
  if (trail.keysToLetter(letters[0]!)[0]! > startMayMissByKeys) return undefined;
  const costs = costsOfEndingOnEachLetter(trail, letters).map(
    (sum, index) => sum / weightOfATrailOver(index + 1, length),
  );
  const whole = costs.at(-1)!;
  const stoppedEarly = Math.min(...costs.slice(fewestLetters - 1, -1)) + costOfStoppingEarlyInKeys;
  if (whole === Infinity && stoppedEarly === Infinity) return undefined;
  return whole <= stoppedEarly
    ? { cost: whole, whole: true }
    : { cost: stoppedEarly, whole: false };
}

function weightOfATrailOver(letterCount: number, pointCount: number): number {
  const pointsOnStretches = pointCount - letterCount;
  const lettersInside = letterCount - 2;
  return pointsOnStretches + aLetterWeighsAsPoints * lettersInside + 2 * anEndWeighsAsPoints;
}

function costsOfEndingOnEachLetter(trail: Trail, letters: string): number[] {
  const toLetters = [...letters].map((letter) => trail.keysToLetter(letter));
  const toStretches = [...letters]
    .slice(1)
    .map((letter, index) => trail.keysToStretch(letters[index]!, letter));
  const lastPoint = trail.points.length - 1;
  const lastLetter = letters.length - 1;
  let onTheLetter = new Array<number>(letters.length).fill(Infinity);
  let pastTheLetter = new Array<number>(letters.length).fill(Infinity);
  let nextOn = new Array<number>(letters.length);
  let nextPast = new Array<number>(letters.length);
  onTheLetter[0] = anEndWeighsAsPoints * toLetters[0]![0]!;
  for (let point = 1; point <= lastPoint; point++) {
    const weight = point === lastPoint ? anEndWeighsAsPoints : aLetterWeighsAsPoints;
    nextOn.fill(Infinity);
    nextPast.fill(Infinity);
    for (let letter = 0; letter <= Math.min(lastLetter, point); letter++) {
      const cameFrom = Math.min(onTheLetter[letter]!, pastTheLetter[letter]!);
      if (letter < lastLetter) nextPast[letter] = cameFrom + toStretches[letter]![point]!;
      if (letter === 0) continue;
      const arrivedFrom = Math.min(onTheLetter[letter - 1]!, pastTheLetter[letter - 1]!);
      nextOn[letter] = arrivedFrom + weight * toLetters[letter]![point]!;
    }
    [onTheLetter, nextOn] = [nextOn, onTheLetter];
    [pastTheLetter, nextPast] = [nextPast, pastTheLetter];
  }
  return onTheLetter;
}

function trailToMatch(points: readonly Point[], layout: Layout): Trail {
  const spaced = evenlySpaced(points, trailSpacingInKeys * layout.keyWidth);
  const { centres, keyWidth } = layout;
  const inKeys = (distanceFrom: (point: Point) => number) =>
    spaced.map((point) => distanceFrom(point) / keyWidth);
  return {
    points: spaced,
    keysToLetter: remembered((letter) => inKeys((point) => distance(point, centres[letter]!))),
    keysToStretch: remembered((from, to) =>
      inKeys((point) => distanceToStretch(point, centres[from]!, centres[to]!)),
    ),
  };
}

function remembered<Result>(
  measure: (...letters: string[]) => Result,
): (...letters: string[]) => Result {
  const known = new Map<string, Result>();
  return (...letters) => {
    const key = letters.join("");
    const before = known.get(key);
    if (before !== undefined) return before;
    const measured = measure(...letters);
    known.set(key, measured);
    return measured;
  };
}

function evenlySpaced(points: readonly Point[], spacing: number): Point[] {
  const [first, ...others] = points;
  if (first === undefined) return [];
  const spaced = [first];
  let from = first;
  let sinceLast = 0;
  for (const to of others) {
    let left = distance(from, to);
    while (sinceLast + left >= spacing) {
      from = pointBetween(from, to, (spacing - sinceLast) / left);
      spaced.push(from);
      left = distance(from, to);
      sinceLast = 0;
    }
    sinceLast += left;
    from = to;
  }
  return endingAt(from, spaced, spacing);
}

function endingAt(last: Point, spaced: Point[], spacing: number): Point[] {
  const isApart = distance(spaced.at(-1)!, last) > spacing / 4;
  return isApart ? [...spaced, last] : [...spaced.slice(0, -1), last];
}

function distanceToStretch(point: Point, from: Point, to: Point): number {
  const along = { x: to.x - from.x, y: to.y - from.y };
  const lengthSquared = along.x ** 2 + along.y ** 2;
  if (lengthSquared === 0) return distance(point, from);
  const share = ((point.x - from.x) * along.x + (point.y - from.y) * along.y) / lengthSquared;
  return distance(point, pointBetween(from, to, Math.min(1, Math.max(0, share))));
}

function pointBetween(from: Point, to: Point, share: number): Point {
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
