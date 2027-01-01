const DEEPEST_INDENT = 8;

export function indentStyle(depth: number): string {
  return `--depth: ${Math.min(depth, DEEPEST_INDENT)}`;
}
