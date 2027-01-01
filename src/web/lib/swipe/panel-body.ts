export const panelBodies = ["list", "keys"] as const;
export type PanelBody = (typeof panelBodies)[number];
export const defaultPanelBody: PanelBody = "list";

const keyOfThePanel = "web-shell.panel-body";
const keyOfTheSheet = "web-shell.sheet-body";

type MediaQuery = (query: string) => { matches: boolean };

export function recallPanelBody(): PanelBody {
  return storedUnder(keyOfThePanel) ?? defaultPanelBody;
}

export function rememberPanelBody(body: PanelBody): void {
  localStorage.setItem(keyOfThePanel, body);
}

export function recallSheetBody(matchMedia: MediaQuery | undefined): PanelBody {
  return storedUnder(keyOfTheSheet) ?? defaultSheetBody(matchMedia);
}

export function rememberSheetBody(body: PanelBody): void {
  localStorage.setItem(keyOfTheSheet, body);
}

function defaultSheetBody(matchMedia: MediaQuery | undefined): PanelBody {
  return matchMedia?.("(pointer: coarse)").matches ? "keys" : "list";
}

function storedUnder(key: string): PanelBody | undefined {
  const stored = localStorage.getItem(key);
  return panelBodies.find((body) => body === stored);
}
