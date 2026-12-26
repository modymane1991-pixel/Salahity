/* صلاحيتي — Service Worker (Offline Cache + Android Notifications) */
const CACHE_NAME = "salahiyati-pwa-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/badge-96.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", clone));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      }).catch(() => caches.match("./index.html"));
    })
  );
});

/* Receive notification requests directly from the app */
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "SHOW_NOTIFICATION" && data.title) {
    event.waitUntil(
      self.registration.showNotification(data.title, {
        body: data.body || "",
        icon: "./icons/icon-192.png",
        badge: "./icons/badge-96.png",
        tag: data.tag || "salahiyati-alert",
        renotify: Boolean(data.renotify),
        dir: "rtl",
        lang: "ar",
        vibrate: [150, 80, 150],
        data: { url: data.url || "./index.html?tab=alerts" },
        actions: [
          { action: "open_alerts", title: "عرض التنبيهات" },
          { action: "dismiss", title: "إغلاق" }
        ]
      })
    );
  }
});

/* Future-ready Web Push handler */
self.addEventListener("push", (event) => {
  let payload = {
    title: "تنبيه صلاحيتي",
    body: "لديك منتجات تقترب من تاريخ انتهاء الصلاحية.",
    url: "./index.html?tab=alerts"
  };
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "./icons/icon-192.png",
      badge: "./icons/badge-96.png",
      tag: payload.tag || "salahiyati-push",
      dir: "rtl",
      lang: "ar",
      vibrate: [180, 80, 180],
      data: { url: payload.url }
    })
  );
});

/* Background check on Android Chrome when periodicSync is available */
function readStateFromIDB() {
  return new Promise((resolve) => {
    const req = indexedDB.open("salahiyati_db_v1", 1);
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("meta")) {
        db.close();
        resolve(null);
        return;
      }
      const tx = db.transaction("meta", "readonly");
      const getReq = tx.objectStore("meta").get("app_state");
      getReq.onsuccess = () => {
        db.close();
        resolve(getReq.result || null);
      };
      getReq.onerror = () => {
        db.close();
        resolve(null);
      };
    };
  });
}

function diffDaysLocal(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(y, m - 1, d);
  return Math.round((target - today) / 86400000);
}

function addDaysISO(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag !== "salahiyati-daily-check") return;
  event.waitUntil((async () => {
    const saved = await readStateFromIDB();
    if (!saved || !saved.notifications || !saved.notifications.enabled) return;
    const products = Array.isArray(saved.products) ? saved.products : [];
    const defaultThreshold = Number(saved.defaultAlertDays) || 14;
    let expired = 0, today = 0, soon = 0;

    for (const p of products) {
      let d = diffDaysLocal(p.expiryDate);
      if (p.opened && p.openedDate && Number(p.paoDays) > 0) {
        const pd = diffDaysLocal(addDaysISO(p.openedDate, Number(p.paoDays)));
        if (pd !== null && (d === null || pd < d)) d = pd;
      }
      if (d === null) continue;
      const th = Number(p.alertDays) > 0 ? Number(p.alertDays) : defaultThreshold;
      if (d < 0) expired++;
      else if (d === 0) today++;
      else if (d <= th) soon++;
    }

    const parts = [];
    if (saved.notifications.notifyExpired && expired > 0) parts.push(`${expired} منتهي`);
    if (saved.notifications.notifyToday && today > 0) parts.push(`${today} ينتهي اليوم`);
    if (saved.notifications.notifySoon && soon > 0) parts.push(`${soon} قريب الانتهاء`);
    if (!parts.length) return;

    await self.registration.showNotification("تذكير صلاحيتي اليومي", {
      body: `لديك منتجات تحتاج متابعة: ${parts.join(" • ")}.`,
      icon: "./icons/icon-192.png",
      badge: "./icons/badge-96.png",
      tag: "salahiyati-daily-summary",
      dir: "rtl",
      lang: "ar",
      vibrate: [150, 80, 150],
      data: { url: "./index.html?tab=alerts" }
    });
  })());
});

/* Click notification -> focus or open app */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") return;
  const targetUrl = (event.notification.data && event.notification.data.url) || "./index.html?tab=alerts";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.postMessage({ type: "NAVIGATE_TAB", tab: "alerts" });
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
