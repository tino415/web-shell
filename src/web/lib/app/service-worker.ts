import type { RegisterWorker } from "./app-update.svelte";

export const registerServiceWorker: RegisterWorker = (events) => {
  if (!("serviceWorker" in navigator)) return async () => undefined;
  const workers = navigator.serviceWorker;
  const pageWasControlled = workers.controller !== null;
  let waiting: ServiceWorker | null = null;

  const offer = (worker: ServiceWorker) => {
    waiting = worker;
    events.newVersionWaiting();
  };
  workers.addEventListener("controllerchange", () => {
    if (pageWasControlled) events.newVersionInControl();
  });
  workers
    .register("/sw.js", { scope: "/" })
    .then((registration) => {
      if (registration.waiting && pageWasControlled) offer(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && workers.controller !== null) offer(installing);
        });
      });
      checkForUpdatesWhenShown(registration);
    })
    .catch(() => undefined);

  return async () => waiting?.postMessage({ type: "SKIP_WAITING" });
};

function checkForUpdatesWhenShown(registration: ServiceWorkerRegistration): void {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") registration.update().catch(() => undefined);
  });
}
