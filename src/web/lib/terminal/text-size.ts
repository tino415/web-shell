export const textSizes = [10, 11, 12, 13, 14, 16, 18, 20] as const;
export type TextSize = (typeof textSizes)[number];
export const defaultTextSize: TextSize = 13;

const key = "web-shell.text-size";
const rootFontSizePx = 16;

export function recallTextSize(): TextSize {
  return textSizeFrom(localStorage.getItem(key));
}

export function rememberTextSize(size: TextSize): void {
  localStorage.setItem(key, String(size));
}

export function smallerThan(size: TextSize): TextSize | undefined {
  return textSizes[textSizes.indexOf(size) - 1];
}

export function largerThan(size: TextSize): TextSize | undefined {
  return textSizes[textSizes.indexOf(size) + 1];
}

export function asRem(size: TextSize): string {
  return `${size / rootFontSizePx}rem`;
}

function textSizeFrom(stored: string | null): TextSize {
  return textSizes.find((size) => String(size) === stored) ?? defaultTextSize;
}
