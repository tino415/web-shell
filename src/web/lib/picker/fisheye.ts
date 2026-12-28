export const smallestRow = 6;
export const largestRow = 30;
export const focusRow = 46;
export const fineRow = 14;
export const rowsEnlargedEachSide = 3.5;

const topMargin = 78;
const tallestBottomMargin = 84;
const smallestRowDrawn = 3;
const smallestRowDrawnFarFromTheFocus = 4;
const justBelowTheEnd = 0.001;

export interface Track {
  top: number;
  bottom: number;
}

export interface Fisheye {
  count: number;
  row: number;
  top: number;
}

export interface Anchor {
  height: number;
  focus: number;
}

export interface View {
  focus: number;
  focusHeight: number;
  row: number;
  ceiling: number;
}

export interface RowBox {
  index: number;
  top: number;
  height: number;
}

export function trackFor(screenHeight: number): Track {
  return {
    top: topMargin,
    bottom: screenHeight - Math.min(tallestBottomMargin, screenHeight * 0.13),
  };
}

export function rowsThatFit(track: Track): number {
  return Math.floor(lengthOf(track) / smallestRow);
}

export function fisheyeFor(count: number, track: Track, fingerY: number): Fisheye {
  const row = Math.min(largestRow, lengthOf(track) / count);
  const span = count * row;
  return { count, row, top: clamp(fingerY - span / 2, track.top, track.bottom - span) };
}

export function hasLevels(fisheye: Fisheye): boolean {
  return fisheye.row < smallestRow;
}

export function placeAtHeight(
  height: number,
  fisheye: Fisheye,
  track: Track,
  anchor?: Anchor,
): number {
  const place =
    anchor === undefined
      ? (height - fisheye.top) / fisheye.row
      : placeAroundAnchor(heightOnTrack(height, track), fisheye, track, anchor);
  return placeInList(place, fisheye);
}

export function heightOfPlace(
  place: number,
  fisheye: Fisheye,
  track: Track,
  anchor?: Anchor,
): number {
  if (anchor === undefined) return fisheye.top + place * fisheye.row;
  const { height, focus } = anchor;
  if (place < focus) return track.top + (place / focus) * (height - track.top);
  return height + ((place - focus) / (fisheye.count - focus)) * (track.bottom - height);
}

export function heightOnTrack(height: number, track: Track): number {
  return clamp(height, track.top, track.bottom);
}

export function placeInList(place: number, fisheye: Fisheye): number {
  return clamp(place, 0, fisheye.count - justBelowTheEnd);
}

export function rowBetweenLevels(fisheye: Fisheye, shareOfTheWayToNames: number): number {
  const rowAtNames = Math.max(fineRow, fisheye.row);
  return fisheye.row * Math.pow(rowAtNames / fisheye.row, smooth(shareOfTheWayToNames));
}

export function rowsAround(view: View, count: number, screenHeight: number): RowBox[] {
  const focused = Math.floor(view.focus);
  const heightOf = (index: number) => rowHeight(index, view);
  const reach = view.row < smallestRowDrawnFarFromTheFocus ? enlargedReach : count;
  const focusHeight = focusHeightBelowTheCeiling(view, screenHeight);
  const focusedTop = focusHeight - (view.focus - focused) * heightOf(focused);

  const above: RowBox[] = [];
  let bottom = focusedTop;
  for (let index = focused - 1; index >= 0 && focused - index <= reach && bottom > 0; index--) {
    const height = heightOf(index);
    bottom -= height;
    above.unshift({ index, top: bottom, height });
  }

  const fromTheFocus: RowBox[] = [];
  let top = focusedTop;
  for (
    let index = focused;
    index < count && index - focused <= reach && top <= screenHeight;
    index++
  ) {
    const height = heightOf(index);
    fromTheFocus.push({ index, top, height });
    top += height;
  }

  return [...above, ...fromTheFocus].filter(({ height }) => height >= smallestRowDrawn);
}

const enlargedReach = Math.ceil(rowsEnlargedEachSide) + 1;

function focusHeightBelowTheCeiling(view: View, screenHeight: number): number {
  const room = Math.min(focusRow, heightOfTheListAboveTheFocus(view));
  const lowestWithTheRowOnTheScreen = screenHeight - focusRow;
  return Math.max(view.focusHeight, Math.min(view.ceiling + room, lowestWithTheRowOnTheScreen));
}

function heightOfTheListAboveTheFocus(view: View): number {
  const focused = Math.floor(view.focus);
  let height = (view.focus - focused) * rowHeight(focused, view);
  for (let index = focused - 1; index >= 0 && height < focusRow; index--) {
    height += rowHeight(index, view);
  }
  return height;
}

function placeAroundAnchor(
  height: number,
  { count }: Fisheye,
  track: Track,
  anchor: Anchor,
): number {
  if (height === anchor.height) return anchor.focus;
  if (height < anchor.height) {
    return (anchor.focus * (height - track.top)) / (anchor.height - track.top);
  }
  const shareBelow = (height - anchor.height) / (track.bottom - anchor.height);
  return anchor.focus + (count - anchor.focus) * shareBelow;
}

function rowHeight(index: number, view: View): number {
  const fromFocus = (index + 0.5 - view.focus) / rowsEnlargedEachSide;
  return view.row + (focusRow - view.row) * swellAt(fromFocus);
}

function swellAt(shareOfTheReach: number): number {
  return Math.abs(shareOfTheReach) >= 1 ? 0 : Math.cos((Math.PI * shareOfTheReach) / 2) ** 2;
}

function lengthOf(track: Track): number {
  return track.bottom - track.top;
}

function smooth(share: number): number {
  const kept = clamp(share, 0, 1);
  return kept * kept * (3 - 2 * kept);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
