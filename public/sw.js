/* Guim's widget must not cache private financial responses. Registration is
 * intentionally limited to lifecycle control; all data remains network-only. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
