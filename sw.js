// Service Worker for Kwanza Live device notifications (Android Chrome, Desktop & PWA support)

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("notificationclick", (event) => {
  event.notification?.close();
  const notifData = (event.notification?.data && typeof event.notification.data === "object")
    ? event.notification.data
    : {};
  const targetUrl = notifData.url || "/";

  event.waitUntil((async () => {
    try {
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true
      });
      for (const client of clientList) {
        if (client && typeof client.focus === "function") {
          try {
            await client.focus();
            if (typeof client.postMessage === "function") {
              client.postMessage({ type: "NOTIFICATION_CLICK", data: notifData });
            }
            return;
          } catch (_) {}
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    } catch (_) {}
  })());
});

self.addEventListener("message", (event) => {
  const data = event?.data;
  if (!data || data.type !== "SHOW_NOTIFICATION") return;
  const title = String(data.title || "Kwanza Live");
  const options = data.options && typeof data.options === "object" ? data.options : {};
  event.waitUntil(
    self.registration.showNotification(title, options).catch(() => {})
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    try {
      payload = { body: event.data ? event.data.text() : "" };
    } catch (_) {}
  }
  const title = String(payload.title || "Kwanza Live");
  const options = {
    body: String(payload.body || payload.message || ""),
    tag: payload.tag || "kwanza-alert",
    renotify: true,
    data: { url: payload.url || "/" }
  };
  event.waitUntil(
    self.registration.showNotification(title, options).catch(() => {})
  );
});
