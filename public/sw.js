/* Service worker för webbnotiser (BAYT). Ligger i roten så att scope blir "/". */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { title: "Meddelande", body: event.data ? event.data.text() : "" }; }
  const title = data.title || "Meddelande";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icons/notiser-192.png",
      badge: "/icons/notiser-192.png",
      data: { url: data.url || "/notiser" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/notiser", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && "focus" in c) {
          if ("navigate" in c) return c.navigate(url).then((w) => (w || c).focus());
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
