self.addEventListener("push", (event) => {
  const { title, body, tag, sessionId } = event.data.json();
  const options = { body, tag, icon: "/icon-192.png", data: { sessionId } };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(showShell(event.notification.data.sessionId));
});

async function showShell(sessionId) {
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const page = pages.find(({ url }) => new URL(url).pathname === "/");
  if (!page) {
    const query = sessionId ? `?shell=${encodeURIComponent(sessionId)}` : "";
    return self.clients.openWindow(`/${query}`);
  }
  if (sessionId) page.postMessage({ type: "showShell", sessionId });
  return page.focus();
}
