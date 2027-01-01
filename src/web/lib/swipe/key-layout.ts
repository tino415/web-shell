export const keyHeight = 46;
export const keysAcross = 10;
export const keyRows = 4;

export type KeyKind = "letter" | "sign" | "space" | "erase" | "hide";

export interface Point {
  x: number;
  y: number;
}

export interface Key {
  kind: KeyKind;
  text: string;
  left: number;
  top: number;
  width: number;
}

export interface Layout {
  keyWidth: number;
  keyHeight: number;
  centres: Readonly<Record<string, Point>>;
}

const letterRows = [
  { letters: "qwertyuiop", keysBefore: 0 },
  { letters: "asdfghjkl", keysBefore: 0.5 },
  { letters: "zxcvbnm", keysBefore: 1.5 },
];
const signsOfTheLastRow = [".", "/", "_", "~"];
const spaceInKeys = 4.5;
const hideInKeys = keysAcross - signsOfTheLastRow.length - spaceInKeys;

export function lettersLaidOut(width: number): Layout {
  const keyWidth = width / keysAcross;
  const centres = Object.fromEntries(
    letterPlaces().map(({ letter, row, keysBefore }) => [
      letter,
      { x: (keysBefore + 0.5) * keyWidth, y: (row + 0.5) * keyHeight },
    ]),
  );
  return { keyWidth, keyHeight, centres };
}

export function keysLaidOut({ keyWidth }: Layout): Key[] {
  const keyOf = (kind: KeyKind, text: string, row: number, keysBefore: number, keysWide = 1) => ({
    kind,
    text,
    left: keysBefore * keyWidth,
    top: row * keyHeight,
    width: keysWide * keyWidth,
  });
  return [
    ...letterPlaces().map(({ letter, row, keysBefore }) =>
      keyOf("letter", letter, row, keysBefore),
    ),
    keyOf("sign", "-", 2, 0, 1.5),
    keyOf("erase", "⌫", 2, 8.5, 1.5),
    ...signsOfTheLastRow.map((sign, index) => keyOf("sign", sign, 3, index)),
    keyOf("space", "space", 3, signsOfTheLastRow.length, spaceInKeys),
    keyOf("hide", "hide", 3, signsOfTheLastRow.length + spaceInKeys, hideInKeys),
  ];
}

export function keyAt(point: Point, keys: readonly Key[]): Key | undefined {
  const isBesideTheKeys = keys.every(
    ({ left, width }) => point.x < left || point.x >= left + width,
  );
  if (isBesideTheKeys) return undefined;
  const row = keys.filter(({ top }) => point.y >= top && point.y < top + keyHeight);
  const farFrom = ({ left, width }: Key) => Math.max(left - point.x, point.x - left - width, 0);
  const nearest = Math.min(...row.map(farFrom));
  return row.findLast((key) => farFrom(key) === nearest);
}

function letterPlaces(): Array<{ letter: string; row: number; keysBefore: number }> {
  return letterRows.flatMap(({ letters, keysBefore }, row) =>
    [...letters].map((letter, index) => ({ letter, row, keysBefore: keysBefore + index })),
  );
}
