// Service worker: shows forecast alerts and opens the right page when one is tapped.
self.addEventListener("push", (event) => {
  let msg = { title: "Baltic Voyage", body: "", url: "/weather" };
  try {
    msg = { ...msg, ...event.data.json() };
  } catch {}
  event.waitUntil(self.registration.showNotification(msg.title, { body: msg.body, tag: msg.tag, data: { url: msg.url }, icon: "/favicon.ico" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/weather", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) return c.navigate(url).then((w) => (w || c).focus());
      return self.clients.openWindow(url);
    }),
  );
});

// Offline copy of "Where can we go?": the page and the scripts it needs, refreshed while online.
const OFFLINE = "voyage-offline-v1";
const OFFLINE_PAGE = "/nearby";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

/** Fetch the page and every script and font it refers to into the cache; drop scripts of older versions. */
async function refreshOffline() {
  const res = await fetch(OFFLINE_PAGE, { credentials: "same-origin", cache: "no-store" });
  if (!res.ok || res.redirected) return; // signed out: keep the old copy
  const html = await res.clone().text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || [])];
  const cache = await caches.open(OFFLINE);
  await Promise.all(assets.map((a) => cache.match(a).then((hit) => hit || cache.add(a).catch(() => {}))));
  await cache.put(OFFLINE_PAGE, res);
  // The water map for the ways by water: the index and every tile along the route (small, about 1 MB).
  const ixRes = await fetch("/water/index.json", { cache: "no-store" }).catch(() => null);
  if (ixRes && ixRes.ok) {
    const text = await ixRes.text();
    const old = await cache.match("/water/index.json").then((x) => (x ? x.text() : null));
    await cache.put("/water/index.json", new Response(text, { headers: { "Content-Type": "application/json" } }));
    // A new water map (regenerated tiles): fetch every tile again; otherwise only the missing ones.
    for (const k of JSON.parse(text).tiles) {
      const url = `/water/${k}.bin`;
      if (old !== text || !(await cache.match(url))) await cache.add(url).catch(() => {});
    }
  }
  const keep = new Set(assets.map((a) => new URL(a, self.location.origin).href));
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (u.pathname.startsWith("/_next/static/chunks/") && !keep.has(u.href)) await cache.delete(req);
  }
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "refresh-offline") event.waitUntil(refreshOffline().catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate" && url.pathname === OFFLINE_PAGE) {
    // Online: the live page (and keep it). Offline: the saved copy.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(OFFLINE).then((c) => c.put(OFFLINE_PAGE, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(OFFLINE_PAGE)) || Response.error()),
    );
    return;
  }
  if (url.pathname.startsWith("/water/")) {
    // The water map: fresh when online (and kept), the saved copy when not.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(OFFLINE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname)) || Response.error()),
    );
    return;
  }
    if (url.pathname.startsWith("/_next/static/")) {
    // Versioned files never change: the network when online, the saved copy when not.
    event.respondWith(fetch(req).catch(async () => (await caches.match(req)) || Response.error()));
  }
});
