export interface NamePart {
  text: string;
  easilyMissed: boolean;
}

export function partsOfName(name: string): NamePart[] {
  return name
    .split(easilyMissedSpaces)
    .map((text, index) => ({ text: visible(text), easilyMissed: index % 2 === 1 }))
    .filter(({ text }) => text !== "");
}

const easilyMissedSpaces = /(^\s+|\s+$|\s{2,}|[^\S ]|[\u200b\u2060])/;

function visible(text: string): string {
  return text.replace(withoutWidth, (space) => signs[space] ?? "·");
}

const withoutWidth = /[\n\r\t\v\f\u2028\u2029\ufeff\u200b\u2060]/g;
const signs: Record<string, string> = { "\n": "↵", "\r": "␍", "\t": "⇥" };
