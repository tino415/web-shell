import type { SessionMemory } from "./shell-state.svelte";

const key = "web-shell.session";

export const browserSessionMemory: SessionMemory = {
  recall: () => localStorage.getItem(key) ?? undefined,
  remember: (sessionId) => {
    if (sessionId === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, sessionId);
  },
};
