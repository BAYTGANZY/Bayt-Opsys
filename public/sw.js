/* Avvecklad service worker. Webbnotiserna är ersatta av SMS (se CLAUDE.md, "SMS-utskick").
   Filen ligger kvar bara för att avregistrera sig själv hos enheter som redan installerat den tidigare versionen. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    try { await self.registration.unregister(); } catch (_) { /* */ }
    const clients = await self.clients.matchAll({ type: "window" });
    clients.forEach((c) => c.navigate(c.url));
  })());
});
