export const notificationChoices = ["on", "off"] as const;
export type NotificationChoice = (typeof notificationChoices)[number];

const key = "web-shell.notifications";

export function recallNotificationChoice(): NotificationChoice {
  return localStorage.getItem(key) === "on" ? "on" : "off";
}

export function rememberNotificationChoice(choice: NotificationChoice): void {
  localStorage.setItem(key, choice);
}

export function serverMayNotKnowOfOff(): boolean {
  return localStorage.getItem(key) === "off";
}

export function forgetNotificationChoice(): void {
  localStorage.removeItem(key);
}

export function followNotificationChoice(follow: (choice: NotificationChoice) => void): () => void {
  const hear = (event: StorageEvent) => {
    if (event.key === key) follow(recallNotificationChoice());
  };
  window.addEventListener("storage", hear);
  return () => window.removeEventListener("storage", hear);
}
