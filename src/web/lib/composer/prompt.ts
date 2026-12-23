export function shortDirectory(cwd: string): string {
  const parts = cwd.split("/").filter((part) => part !== "");
  if (parts.length === 0) return "/";
  if (parts.length <= 2) return "/" + parts.join("/");
  return "…/" + parts.slice(-2).join("/");
}

export function focusOnMount(node: HTMLElement): void {
  node.focus();
}
