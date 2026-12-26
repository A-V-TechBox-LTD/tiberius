// Only one thing is cached: public/updating.html. Page loads go to the network; when the server can't be reached or a
// proxy answers 502/503/504, that page is shown instead of a browser error, and it opens the page once the app is back.
// It says "Updating to a new version" only if an open page saw the server announce a restart (kept by UpdateOverlay
// in the "update-signal" cache); otherwise it says the server can't be reached. Other requests are left to the browser.
const CACHE = "app-v2";
const KEEP = [CACHE, "update-signal"];
const UPDATING = "/updating.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(new Request(UPDATING, { cache: "reload" }))));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !KEEP.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const updatingPage = () => caches.match(UPDATING).then(res => res || Response.error());

self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(
    fetch(e.request)
      .then(res => ([502, 503, 504].includes(res.status) ? updatingPage() : res))
      .catch(updatingPage)
  );
});

self.addEventListener("push", (e) => {
  let data = { title: "Notification", body: "" };
  try { data = e.data?.json() ?? data; } catch { /* use defaults */ }
  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/app-192.png",
      badge: "/icons/badge-96.png",
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      if (list.length > 0) return list[0].focus();
      return clients.openWindow("/");
    })
  );
});
