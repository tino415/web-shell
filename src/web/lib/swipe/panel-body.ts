export const panelBodies = ["list", "keys"] as const;
export type PanelBody = (typeof panelBodies)[number];
export const defaultPanelBody: PanelBody = "list";

const key = "web-shell.panel-body";

export function recallPanelBody(): PanelBody {
  const stored = localStorage.getItem(key);
  return panelBodies.find((body) => body === stored) ?? defaultPanelBody;
}

export function rememberPanelBody(body: PanelBody): void {
  localStorage.setItem(key, body);
}
