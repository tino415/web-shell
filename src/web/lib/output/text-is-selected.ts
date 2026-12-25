export function textIsSelected(): boolean {
  return !(getSelection()?.isCollapsed ?? true);
}
