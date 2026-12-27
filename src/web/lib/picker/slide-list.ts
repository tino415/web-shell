export const slideLists = ["all", "fits"] as const;
export type SlideList = (typeof slideLists)[number];
export const defaultSlideList: SlideList = "all";

const key = "web-shell.slide-list";

export function recallSlideList(): SlideList {
  const stored = localStorage.getItem(key);
  return slideLists.find((list) => list === stored) ?? defaultSlideList;
}

export function rememberSlideList(list: SlideList): void {
  localStorage.setItem(key, list);
}
