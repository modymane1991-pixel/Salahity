(() => {
  "use strict";

  const STORAGE_KEY = "salahiyati_pwa_state_v1";
  const THEME_KEY = "salahiyati_theme_v1";
  const IDB_NAME = "salahiyati_db_v1";
  const IDB_VERSION = 1;

  const DEFAULT_CATEGORIES = [
    "ألبان وأجبان",
    "لحوم ومجمدات",
    "مخبوزات",
    "معلبات وبقوليات",
    "مشروبات وعصائر",
    "خضار وفواكه",
    "أدوية ومكملات",
    "عناية وتجميل",
    "أخرى"
  ];
  const DEFAULT_LOCATIONS = [
    "الثلاجة",
    "الفريزر",
    "خزانة المطبخ",
    "خزانة الأدوية",
    "المستودع",
    "الحمام / التسريحة"
  ];

  // --- Date & Helper Utilities ---
  function toISODate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function todayISO() { return toISODate(new Date()); }
  function parseISODate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
    const [y, m, d] = str.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function addDaysISO(baseISO, days) {
    const d = parseISODate(baseISO) || new Date();
    d.setDate(d.getDate() + days);
    return toISODate(d);
  }
  function diffDaysFromToday(isoStr) {
    const target = parseISODate(isoStr);
    if (!target) return null;
    const now = parseISODate(todayISO());
    return Math.round((target.getTime() - now.getTime()) / 86400000);
  }
  function formatDateArabic(isoStr) {
    const d = parseISODate(isoStr);
    if (!d) return "—";
    try {
      return d.toLocaleDateString("ar-SA-u-nu-latn", { year: "numeric", month: "short", day: "numeric" });
    } catch { return isoStr; }
  }
  function formatHeaderDate() {
    try {
      return new Date().toLocaleDateString("ar-SA-u-nu-latn", {
        weekday: "long", year: "numeric", month: "long", day: "numeric"
      });
    } catch { return todayISO(); }
  }
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function uid() {
    return "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  // --- IndexedDB Layer (photos + meta state sync for Service Worker background checks) ---
  let idbPromise = null;
  function openDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      if (!("indexedDB" in window)) return resolve(null);
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos");
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return idbPromise;
  }

  async function idbPut(storeName, key, value) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function idbGetAllPhotos() {
    const db = await openDB();
    if (!db) return {};
    return new Promise((resolve) => {
      const map = {};
      const tx = db.transaction("photos", "readonly");
      const req = tx.objectStore("photos").openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          map[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          resolve(map);
        }
      };
      req.onerror = () => resolve(map);
    });
  }

  async function idbClearPhotos() {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction("photos", "readwrite");
      tx.objectStore("photos").clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // --- Demo Data ---
  function createDemoProducts() {
    const t = todayISO();
    return [
      { id: uid(), name: "حليب طازج كامل الدسم (2 لتر)", category: "ألبان وأجبان", location: "الثلاجة", qty: 2, unit: "عبوة", expiryDate: addDaysISO(t, -2), opened: true, openedDate: addDaysISO(t, -6), paoDays: 4, barcode: "6281007001122", batch: "MK-441", alertDays: null, hasPhoto: false, notes: "يجب التخلص منه فوراً وعدم استخدامه.", createdAt: Date.now() - 86400000 * 6 },
      { id: uid(), name: "خبز توست بر طازج", category: "مخبوزات", location: "خزانة المطبخ", qty: 1, unit: "كيس", expiryDate: addDaysISO(t, 0), opened: true, openedDate: addDaysISO(t, -3), paoDays: 5, barcode: "6281023445109", batch: "BK-092", alertDays: null, hasPhoto: false, notes: "يُفضل استخدامه اليوم أو تجميده.", createdAt: Date.now() - 86400000 * 5 },
      { id: uid(), name: "صدور دجاج مبردة (500 جم)", category: "لحوم ومجمدات", location: "الثلاجة", qty: 2, unit: "عبوة", expiryDate: addDaysISO(t, 2), opened: false, openedDate: "", paoDays: null, barcode: "6281100239841", batch: "CK-778", alertDays: 5, hasPhoto: false, notes: "مناسبة للطبخ اليوم أو النقل للفريزر.", createdAt: Date.now() - 86400000 * 4 },
      { id: uid(), name: "زبادي يوناني طبيعي", category: "ألبان وأجبان", location: "الثلاجة", qty: 4, unit: "علبة", expiryDate: addDaysISO(t, 5), opened: false, openedDate: "", paoDays: null, barcode: "6281007005519", batch: "YG-204", alertDays: null, hasPhoto: false, notes: "يحفظ مبرداً عند 4 درجات.", createdAt: Date.now() - 86400000 * 3 },
      { id: uid(), name: "عصير برتقال طبيعي", category: "مشروبات وعصائر", location: "الثلاجة", qty: 1, unit: "زجاجة", expiryDate: addDaysISO(t, 9), opened: true, openedDate: addDaysISO(t, -2), paoDays: 7, barcode: "6281045581203", batch: "OJ-118", alertDays: null, hasPhoto: false, notes: "رج العبوة قبل الاستخدام.", createdAt: Date.now() - 86400000 * 2 },
      { id: uid(), name: "جبنة شيدر شرائح", category: "ألبان وأجبان", location: "الثلاجة", qty: 2, unit: "عبوة", expiryDate: addDaysISO(t, 13), opened: false, openedDate: "", paoDays: null, barcode: "6281008901234", batch: "CH-310", alertDays: null, hasPhoto: false, notes: "", createdAt: Date.now() - 86400000 * 7 },
      { id: uid(), name: "باراسيتامول 500 ملغ", category: "أدوية ومكملات", location: "خزانة الأدوية", qty: 2, unit: "شريط", expiryDate: addDaysISO(t, 28), opened: false, openedDate: "", paoDays: null, barcode: "6285071001120", batch: "RX-2025A", alertDays: 30, hasPhoto: false, notes: "يُحفظ بعيداً عن متناول الأطفال.", createdAt: Date.now() - 86400000 * 20 },
      { id: uid(), name: "صلصة طماطم عضوية", category: "معلبات وبقوليات", location: "خزانة المطبخ", qty: 3, unit: "زجاجة", expiryDate: addDaysISO(t, 64), opened: false, openedDate: "", paoDays: null, barcode: "6281092201442", batch: "TM-882", alertDays: null, hasPhoto: false, notes: "بعد الفتح تُحفظ في الثلاجة.", createdAt: Date.now() - 86400000 * 14 },
      { id: uid(), name: "كريم واقي شمس SPF50", category: "عناية وتجميل", location: "الحمام / التسريحة", qty: 1, unit: "عبوة", expiryDate: addDaysISO(t, 180), opened: true, openedDate: addDaysISO(t, -120), paoDays: 180, barcode: "3337875597210", batch: "SC-901", alertDays: 30, hasPhoto: false, notes: "فترة الصلاحية بعد الفتح 6 أشهر.", createdAt: Date.now() - 86400000 * 30 },
      { id: uid(), name: "فيتامين د3 (5000 وحدة)", category: "أدوية ومكملات", location: "خزانة الأدوية", qty: 1, unit: "علبة", expiryDate: addDaysISO(t, 240), opened: false, openedDate: "", paoDays: null, barcode: "6285099881123", batch: "VD-552", alertDays: 30, hasPhoto: false, notes: "كبسولة يومياً بعد الوجبة الرئيسية.", createdAt: Date.now() - 86400000 * 12 },
      { id: uid(), name: "تونة بالماء والملح", category: "معلبات وبقوليات", location: "المستودع", qty: 6, unit: "علبة", expiryDate: addDaysISO(t, 410), opened: false, openedDate: "", paoDays: null, barcode: "6281034456789", batch: "TN-305", alertDays: null, hasPhoto: false, notes: "مخزون الوجبات السريعة.", createdAt: Date.now() - 86400000 * 18 }
    ];
  }

  function createDemoHistory() {
    return [
      { id: "h_1", name: "لبن زبادي طازج", category: "ألبان وأجبان", qty: 2, unit: "علبة", action: "consumed", date: addDaysISO(todayISO(), -1) },
      { id: "h_2", name: "سبانخ طازجة مغسولة", category: "خضار وفواكه", qty: 1, unit: "كيس", action: "disposed", date: addDaysISO(todayISO(), -3) },
      { id: "h_3", name: "جبنة موزاريلا مبشورة", category: "ألبان وأجبان", qty: 1, unit: "كيس", action: "consumed", date: addDaysISO(todayISO(), -4) }
    ];
  }

  // --- App State ---
  let state = loadState();
  let photosMap = {}; // id -> dataURL
  let activeTab = "products";
  let viewMode = "grouped"; // "grouped" | "grid" | "list"
  let collapsedCategories = new Set();
  let filters = { search: "", status: "all", category: "all", location: "all", sort: "expiry_asc" };
  let undoSnapshot = null;
  let confirmCallback = null;

  // Camera state
  let activeStream = null;
  let cameraFacing = "environment"; // "environment" | "user"
  let draftPhotoDataUrl = null;
  let draftPhotoRemoved = false;

  // PWA & SW state
  let swRegistration = null;
  let deferredInstallPrompt = null;

  function defaultNotificationsConfig() {
    return {
      enabled: false,
      notifyExpired: true,
      notifyToday: true,
      notifySoon: true,
      reminderTime: "09:00",
      lastNotifiedDate: ""
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.products)) {
          return {
            products: parsed.products,
            history: Array.isArray(parsed.history) ? parsed.history : [],
            categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : [...DEFAULT_CATEGORIES],
            locations: Array.isArray(parsed.locations) && parsed.locations.length ? parsed.locations : [...DEFAULT_LOCATIONS],
            defaultAlertDays: Number(parsed.defaultAlertDays) > 0 ? Number(parsed.defaultAlertDays) : 14,
            notifications: { ...defaultNotificationsConfig(), ...(parsed.notifications || {}) }
          };
        }
      }
    } catch { /* fallback */ }
    return {
      products: createDemoProducts(),
      history: createDemoHistory(),
      categories: [...DEFAULT_CATEGORIES],
      locations: [...DEFAULT_LOCATIONS],
      defaultAlertDays: 14,
      notifications: defaultNotificationsConfig()
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch { /* ignore */ }
    // Also mirror lightweight state into IndexedDB for Service Worker periodicsync
    idbPut("meta", "app_state", {
      products: state.products,
      defaultAlertDays: state.defaultAlertDays,
      notifications: state.notifications
    });
  }

  // --- Theme Handling ---
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") {
      document.documentElement.setAttribute("data-theme", saved);
    }
    updateThemeIcon();
  }
  function toggleTheme() {
    const currentAttr = document.documentElement.getAttribute("data-theme");
    const sysDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDarkNow = currentAttr ? currentAttr === "dark" : sysDark;
    const next = isDarkNow ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
    updateThemeIcon();
  }
  function updateThemeIcon() {
    const currentAttr = document.documentElement.getAttribute("data-theme");
    const sysDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDarkNow = currentAttr ? currentAttr === "dark" : sysDark;
    document.getElementById("themeIcon").innerHTML = isDarkNow
      ? `<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>`
      : `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>`;
  }

  // --- Expiry Calculation ---
  function getEffectiveExpiry(p) {
    const printedDays = diffDaysFromToday(p.expiryDate);
    let paoExpiry = null;
    let paoDaysLeft = null;
    if (p.opened && p.openedDate && Number(p.paoDays) > 0) {
      paoExpiry = addDaysISO(p.openedDate, Number(p.paoDays));
      paoDaysLeft = diffDaysFromToday(paoExpiry);
    }
    if (paoDaysLeft !== null && (printedDays === null || paoDaysLeft < printedDays)) {
      return { effectiveDate: paoExpiry, daysLeft: paoDaysLeft, reason: "pao", printedDate: p.expiryDate, paoExpiry };
    }
    return { effectiveDate: p.expiryDate, daysLeft: printedDays, reason: "printed", printedDate: p.expiryDate, paoExpiry };
  }

  function getProductStatus(p) {
    const eff = getEffectiveExpiry(p);
    const days = eff.daysLeft ?? 0;
    const threshold = Number(p.alertDays) > 0 ? Number(p.alertDays) : state.defaultAlertDays;
    if (days < 0) return { key: "expired", label: "منتهي الصلاحية", badge: "badge-error", color: "var(--error)", ...eff, threshold };
    if (days === 0) return { key: "today", label: "ينتهي اليوم", badge: "badge-error", color: "var(--error)", ...eff, threshold };
    if (days <= threshold) return { key: "soon", label: "قريب الانتهاء", badge: "badge-warning", color: "var(--warning)", ...eff, threshold };
    return { key: "fresh", label: "سليم", badge: "badge-success", color: "var(--success)", ...eff, threshold };
  }

  function formatDaysRemaining(days) {
    if (days === null || Number.isNaN(days)) return "غير محدد";
    if (days < -1) return `منتهي منذ ${Math.abs(days)} يوم`;
    if (days === -1) return "منتهي منذ أمس";
    if (days === 0) return "ينتهي اليوم!";
    if (days === 1) return "متبقي يوم واحد";
    if (days === 2) return "متبقي يومان";
    if (days <= 10) return `متبقي ${days} أيام`;
    return `متبقي ${days} يوم`;
  }

  function shelfLifeRatio(days, threshold) {
    if (days < 0) return 100;
    const cap = Math.max(threshold * 3, 60);
    return Math.max(5, Math.min(100, Math.round((days / cap) * 100)));
  }

  // --- Filtering & Sorting ---
  function getFilteredProducts() {
    const q = filters.search.trim().toLowerCase();
    const list = state.products.filter(p => {
      const st = getProductStatus(p);
      if (filters.status === "expired" && st.key !== "expired") return false;
      if (filters.status === "today" && st.key !== "today") return false;
      if (filters.status === "soon" && !(st.key === "soon" || st.key === "today")) return false;
      if (filters.status === "fresh" && st.key !== "fresh") return false;
      if (filters.status === "opened" && !p.opened) return false;
      if (filters.status === "with_photo" && !photosMap[p.id]) return false;
      if (filters.category !== "all" && p.category !== filters.category) return false;
      if (filters.location !== "all" && p.location !== filters.location) return false;
      if (q) {
        const hay = [p.name, p.category, p.location, p.barcode, p.batch, p.notes].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const ea = getEffectiveExpiry(a).daysLeft ?? 99999;
      const eb = getEffectiveExpiry(b).daysLeft ?? 99999;
      switch (filters.sort) {
        case "expiry_desc": return eb - ea;
        case "name_asc": return a.name.localeCompare(b.name, "ar");
        case "qty_desc": return (Number(b.qty) || 0) - (Number(a.qty) || 0);
        case "created_desc": return (b.createdAt || 0) - (a.createdAt || 0);
        default: return ea - eb;
      }
    });
    return list;
  }

  // --- Image Compression ---
  function compressImageFromSource(imgEl, maxDim = 540, quality = 0.72) {
    const srcW = imgEl.naturalWidth || imgEl.videoWidth || imgEl.width;
    const srcH = imgEl.naturalHeight || imgEl.videoHeight || imgEl.height;
    let w = srcW, h = srcH;
    if (w > maxDim || h > maxDim) {
      if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
      else { w = Math.round((w * maxDim) / h); h = maxDim; }
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(imgEl, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", quality);
  }

  function handleImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("يرجى اختيار ملف صورة صالح", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        draftPhotoDataUrl = compressImageFromSource(img, 540, 0.72);
        draftPhotoRemoved = false;
        renderPhotoPreview();
        stopLiveCamera();
        showToast("تم تجهيز صورة المنتج");
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function renderPhotoPreview() {
    const img = document.getElementById("photoPreviewImg");
    const empty = document.getElementById("photoPreviewEmpty");
    const rmBtn = document.getElementById("btnRemovePhoto");
    if (draftPhotoDataUrl) {
      img.src = draftPhotoDataUrl;
      img.classList.remove("hidden");
      empty.classList.add("hidden");
      rmBtn.classList.remove("hidden");
    } else {
      img.src = "";
      img.classList.add("hidden");
      empty.classList.remove("hidden");
      rmBtn.classList.add("hidden");
    }
  }

  // --- Live Camera (getUserMedia) ---
  async function startLiveCamera() {
    const errEl = document.getElementById("cameraError");
    errEl.classList.add("hidden");
    stopLiveCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      errEl.textContent = "المتصفح الحالي لا يدعم الكاميرا المباشرة. استخدم زر \"كاميرا الهاتف\" أو \"من المعرض\".";
      errEl.classList.remove("hidden");
      return;
    }

    try {
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: cameraFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      const video = document.getElementById("cameraVideo");
      video.srcObject = activeStream;
      await video.play();
      document.getElementById("liveCameraBox").classList.remove("hidden");
    } catch {
      errEl.textContent = "تعذر فتح الكاميرا (تحقق من صلاحية الكاميرا أو وجود HTTPS). يمكنك استخدام زر \"كاميرا الهاتف\" بدلاً منها.";
      errEl.classList.remove("hidden");
    }
  }

  function stopLiveCamera() {
    if (activeStream) {
      activeStream.getTracks().forEach(t => t.stop());
      activeStream = null;
    }
    const video = document.getElementById("cameraVideo");
    if (video) video.srcObject = null;
    document.getElementById("liveCameraBox").classList.add("hidden");
  }

  function captureSnapshot() {
    const video = document.getElementById("cameraVideo");
    if (!video || !video.videoWidth) return;
    draftPhotoDataUrl = compressImageFromSource(video, 540, 0.74);
    draftPhotoRemoved = false;
    renderPhotoPreview();
    stopLiveCamera();
    showToast("تم التقاط صورة المنتج بنجاح");
  }

  // --- Notifications Engine ---
  function getUrgentSummary() {
    let expired = 0, today = 0, soon = 0;
    for (const p of state.products) {
      const st = getProductStatus(p);
      if (st.key === "expired") expired++;
      else if (st.key === "today") today++;
      else if (st.key === "soon") soon++;
    }
    return { expired, today, soon };
  }

  async function showSystemNotification(title, body, tag = "salahiyati-alert") {
    if (!("Notification" in window)) {
      showToast("المتصفح لا يدعم الإشعارات", "warning");
      return false;
    }
    if (Notification.permission !== "granted") {
      showToast("يرجى السماح بالإشعارات أولاً", "warning");
      return false;
    }
    try {
      const reg = swRegistration || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration());
      if (reg && reg.active) {
        reg.active.postMessage({
          type: "SHOW_NOTIFICATION",
          title, body, tag, renotify: true, url: "./index.html?tab=alerts"
        });
        return true;
      }
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: "./icons/icon-192.png",
          badge: "./icons/badge-96.png",
          tag,
          dir: "rtl",
          lang: "ar"
        });
        return true;
      }
      new Notification(title, { body, icon: "./icons/icon-192.png", tag, dir: "rtl", lang: "ar" });
      return true;
    } catch {
      showToast("تعذر إرسال إشعار النظام", "error");
      return false;
    }
  }

  async function requestNotificationPermission() {
    if (!("Notification" in window)) {
      showToast("الإشعارات غير مدعومة في هذا المتصفح", "warning");
      renderNotificationSettings();
      return false;
    }
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      state.notifications.enabled = true;
      saveState();
      registerPeriodicSync();
      showToast("تم تفعيل الإشعارات بنجاح");
      renderNotificationSettings();
      return true;
    }
    state.notifications.enabled = false;
    saveState();
    showToast(perm === "denied" ? "تم رفض إذن الإشعارات من المتصفح" : "لم يتم منح الإذن", "warning");
    renderNotificationSettings();
    return false;
  }

  async function registerPeriodicSync() {
    try {
      const reg = swRegistration || (navigator.serviceWorker && await navigator.serviceWorker.ready);
      if (reg && "periodicSync" in reg) {
        const perm = await navigator.permissions.query({ name: "periodic-background-sync" });
        if (perm.state === "granted") {
          await reg.periodicSync.register("salahiyati-daily-check", { minInterval: 12 * 60 * 60 * 1000 });
        }
      }
    } catch { /* periodicSync optional */ }
  }

  async function checkAndNotifyNow(manual = false) {
    const s = getUrgentSummary();
    const parts = [];
    if ((manual || state.notifications.notifyExpired) && s.expired > 0) parts.push(`${s.expired} منتهي`);
    if ((manual || state.notifications.notifyToday) && s.today > 0) parts.push(`${s.today} ينتهي اليوم`);
    if ((manual || state.notifications.notifySoon) && s.soon > 0) parts.push(`${s.soon} قريب الانتهاء`);

    if (!parts.length) {
      if (manual) showToast("ممتاز! لا توجد منتجات عاجلة تستدعي التنبيه");
      return;
    }

    const today = todayISO();
    if (!manual && state.notifications.lastNotifiedDate === today) return;

    const ok = await showSystemNotification(
      "تنبيه صلاحيتي — منتجات تحتاج متابعة",
      `لديك: ${parts.join(" • ")}. اضغط لمراجعة القائمة.`,
      "salahiyati-daily-summary"
    );
    if (ok) {
      state.notifications.lastNotifiedDate = today;
      saveState();
      if (manual) showToast("تم إرسال إشعار بالمنتجات العاجلة");
    }
  }

  // --- Toast & Confirm ---
  function showToast(message, tone = "success", undoFn = null) {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    const color = tone === "error" ? "var(--error)" : tone === "warning" ? "var(--warning)" : "var(--success)";
    el.innerHTML = `
      <span style="display:flex; align-items:center; gap:8px; min-width:0;">
        <span class="dot" style="background:${color};"></span>
        <span class="truncate">${escapeHtml(message)}</span>
      </span>
      ${undoFn ? `<button type="button" class="toast-undo">تراجع</button>` : ""}
    `;
    container.appendChild(el);
    if (undoFn) {
      el.querySelector(".toast-undo").addEventListener("click", () => { undoFn(); el.remove(); });
    }
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s";
      setTimeout(() => el.remove(), 220);
    }, undoFn ? 5000 : 2800);
  }

  function askConfirm(title, message, onConfirm, confirmText = "تأكيد") {
    document.getElementById("confirmTitle").textContent = title;
    document.getElementById("confirmMessage").textContent = message;
    document.getElementById("confirmOk").textContent = confirmText;
    confirmCallback = onConfirm;
    document.getElementById("confirmModal").classList.remove("hidden");
  }
  function closeConfirm() {
    document.getElementById("confirmModal").classList.add("hidden");
    confirmCallback = null;
  }

  // --- Render Functions ---
  function renderHeaderAndStats() {
    document.getElementById("headerSubtitle").textContent = `اليوم: ${formatHeaderDate()}`;
    document.getElementById("statSoonLabel").textContent = `ينتهي خلال ${state.defaultAlertDays} يوم`;
    document.getElementById("activeThresholdNote").textContent = `حد التنبيه الافتراضي: ${state.defaultAlertDays} يوم`;

    let expired = 0, expiredUnits = 0, todayCount = 0, soon = 0, fresh = 0, totalUnits = 0;
    for (const p of state.products) {
      const st = getProductStatus(p);
      const q = Number(p.qty) || 0;
      totalUnits += q;
      if (st.key === "expired") { expired++; expiredUnits += q; }
      else if (st.key === "today") { todayCount++; soon++; }
      else if (st.key === "soon") soon++;
      else fresh++;
    }
    const total = state.products.length;
    document.getElementById("statExpired").textContent = expired;
    document.getElementById("statExpiredUnits").textContent = `${expiredUnits} وحدة`;
    document.getElementById("statSoon").textContent = soon;
    document.getElementById("statTodayBadge").textContent = `${todayCount} اليوم`;
    document.getElementById("statFresh").textContent = fresh;
    document.getElementById("statFreshPct").textContent = `${total ? Math.round((fresh / total) * 100) : 0}%`;
    document.getElementById("statTotal").textContent = total;
    document.getElementById("statTotalUnits").textContent = `${totalUnits} وحدة`;

    const urgent = expired + soon;
    for (const id of ["navAlertCount", "bnavAlertCount"]) {
      const el = document.getElementById(id);
      if (urgent > 0) { el.textContent = urgent; el.classList.remove("hidden"); }
      else el.classList.add("hidden");
    }

    // Highlight notification bell if active
    const bell = document.getElementById("btnNotifQuick");
    const activeNotif = state.notifications.enabled && "Notification" in window && Notification.permission === "granted";
    bell.style.color = activeNotif ? "var(--primary)" : "";
    bell.style.borderColor = activeNotif ? "color-mix(in srgb, var(--primary) 45%, var(--border))" : "";
  }

  function populateFilterSelects() {
    const catSel = document.getElementById("categoryFilter");
    const locSel = document.getElementById("locationFilter");
    const fCat = document.getElementById("fCategory");
    const fLoc = document.getElementById("fLocation");

    const curCat = catSel.value || filters.category;
    const curLoc = locSel.value || filters.location;

    catSel.innerHTML = `<option value="all">جميع الفئات</option>` + state.categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    locSel.innerHTML = `<option value="all">جميع المواقع</option>` + state.locations.map(l => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
    catSel.value = state.categories.includes(curCat) ? curCat : "all";
    locSel.value = state.locations.includes(curLoc) ? curLoc : "all";
    filters.category = catSel.value;
    filters.location = locSel.value;

    fCat.innerHTML = state.categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    fLoc.innerHTML = state.locations.map(l => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
  }

  function updateFilterChrome() {
    document.querySelectorAll(".chip").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.status === filters.status);
    });
    document.getElementById("viewGroupedBtn").classList.toggle("active", viewMode === "grouped");
    document.getElementById("viewGridBtn").classList.toggle("active", viewMode === "grid");
    document.getElementById("viewListBtn").classList.toggle("active", viewMode === "list");
    document.getElementById("groupActionsWrap").classList.toggle("hidden", viewMode !== "grouped");

    const dirty = filters.search || filters.status !== "all" || filters.category !== "all" || filters.location !== "all";
    document.getElementById("btnResetFilters").classList.toggle("hidden", !dirty);
  }

  function productCardHTML(p) {
    const st = getProductStatus(p);
    const pct = shelfLifeRatio(st.daysLeft, st.threshold);
    const photo = photosMap[p.id];
    const thumbHtml = photo
      ? `<img src="${photo}" alt="${escapeHtml(p.name)}" class="product-thumb" data-zoom="${p.id}" />`
      : `<button type="button" class="product-thumb-placeholder" data-action="photo" data-id="${p.id}" title="أضف صورة">
           <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
             <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
             <circle cx="12" cy="13" r="4"></circle>
           </svg>
         </button>`;

    return `
      <article class="card card-hover product-card">
        <div class="product-head">
          ${thumbHtml}
          <div class="product-title-wrap">
            <div class="product-title-row">
              <h3 class="product-name">${escapeHtml(p.name)}</h3>
              <span class="badge ${st.badge} tabular" style="flex-shrink:0;">${formatDaysRemaining(st.daysLeft)}</span>
            </div>
            <p class="product-sub">${escapeHtml(p.category)} • ${escapeHtml(p.location)}</p>
          </div>
        </div>

        <div>
          <div class="progress-row">
            <span style="color:var(--muted);">${st.reason === "pao" ? "ينتهي (بعد الفتح)" : "تاريخ الانتهاء"}</span>
            <strong class="tabular">${formatDateArabic(st.effectiveDate)}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%; background:${st.color};"></div>
          </div>
        </div>

        <div class="tag-row">
          ${p.opened ? `<span class="badge badge-primary">مفتوح${p.paoDays ? ` • ${p.paoDays} يوم` : ""}</span>` : ""}
          ${st.reason === "pao" ? `<span class="badge badge-neutral tabular">المطبوع: ${formatDateArabic(p.expiryDate)}</span>` : ""}
          ${p.batch ? `<span class="badge badge-neutral tabular">تشغيلة: ${escapeHtml(p.batch)}</span>` : ""}
          ${p.barcode ? `<span class="badge badge-neutral tabular">#${escapeHtml(p.barcode)}</span>` : ""}
        </div>

        ${p.notes ? `<p class="note-box">${escapeHtml(p.notes)}</p>` : ""}

        <div class="product-foot">
          <div class="qty-ctrl">
            <button type="button" class="qty-btn no-print" data-action="dec" data-id="${p.id}">-</button>
            <span class="qty-val tabular">${p.qty} ${escapeHtml(p.unit)}</span>
            <button type="button" class="qty-btn no-print" data-action="inc" data-id="${p.id}">+</button>
          </div>
          <div class="card-actions no-print">
            <button type="button" class="btn btn-sm btn-success" data-action="consume" data-id="${p.id}">استُهلك</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="dispose" data-id="${p.id}">تخلص</button>
            <button type="button" class="btn btn-icon btn-sm" data-action="edit" data-id="${p.id}" title="تعديل">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
            </button>
            <button type="button" class="btn btn-icon btn-sm" data-action="delete" data-id="${p.id}" title="حذف" style="color:var(--error);">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderProducts() {
    const container = document.getElementById("productsContainer");
    const list = getFilteredProducts();
    document.getElementById("resultCount").textContent = `عرض ${list.length} من أصل ${state.products.length} منتج`;

    if (list.length === 0) {
      container.innerHTML = `
        <div class="card empty-state">
          <p style="font-weight:800; font-size:15px;">${state.products.length === 0 ? "لا توجد منتجات مضافة بعد" : "لا توجد نتائج مطابقة"}</p>
          <p style="font-size:12.5px; color:var(--muted);">${state.products.length === 0 ? "اضغط لإضافة منتج جديد وتصويره بالكاميرا." : "جرّب تعديل البحث أو الفلاتر."}</p>
          <button type="button" id="emptyActionBtn" class="btn btn-primary">${state.products.length === 0 ? "إضافة / تصوير منتج" : "إعادة تعيين الفلاتر"}</button>
        </div>
      `;
      container.querySelector("#emptyActionBtn").addEventListener("click", () => {
        if (state.products.length === 0) openProductModal();
        else resetFilters();
      });
      return;
    }

    if (viewMode === "grouped") {
      const groups = new Map();
      for (const p of list) {
        const key = p.category || "أخرى";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(p);
      }

      const entries = [...groups.entries()].sort((a, b) => {
        const minA = Math.min(...a[1].map(x => getEffectiveExpiry(x).daysLeft ?? 99999));
        const minB = Math.min(...b[1].map(x => getEffectiveExpiry(x).daysLeft ?? 99999));
        if (filters.sort === "name_asc") return a[0].localeCompare(b[0], "ar");
        return minA - minB;
      });

      container.innerHTML = entries.map(([cat, items]) => {
        let exp = 0, soon = 0, units = 0;
        for (const p of items) {
          const st = getProductStatus(p);
          units += Number(p.qty) || 0;
          if (st.key === "expired") exp++;
          else if (st.key === "today" || st.key === "soon") soon++;
        }
        const isCollapsed = collapsedCategories.has(cat);
        return `
          <section class="card category-group ${isCollapsed ? "collapsed" : ""}">
            <button type="button" class="category-header" data-toggle-cat="${escapeHtml(cat)}">
              <div class="category-title-wrap">
                <svg class="cat-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"></polyline></svg>
                <strong style="font-size:14.5px;">${escapeHtml(cat)}</strong>
                <span class="badge badge-neutral tabular">${items.length} منتج • ${units} وحدة</span>
              </div>
              <div class="cat-badges">
                ${exp > 0 ? `<span class="badge badge-error tabular">${exp} منتهي</span>` : ""}
                ${soon > 0 ? `<span class="badge badge-warning tabular">${soon} قريب</span>` : ""}
                ${exp === 0 && soon === 0 ? `<span class="badge badge-success">الكل سليم</span>` : ""}
              </div>
            </button>
            <div class="category-body">
              <div class="products-grid">
                ${items.map(productCardHTML).join("")}
              </div>
            </div>
          </section>
        `;
      }).join("");
    } else if (viewMode === "grid") {
      container.innerHTML = `<div class="products-grid">${list.map(productCardHTML).join("")}</div>`;
    } else {
      container.innerHTML = `
        <div class="card table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>المنتج</th>
                <th>الفئة / الموقع</th>
                <th>الانتهاء</th>
                <th>الحالة</th>
                <th>الكمية</th>
                <th class="no-print">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${list.map(p => {
                const st = getProductStatus(p);
                const photo = photosMap[p.id];
                return `
                  <tr>
                    <td>
                      <div style="display:flex; align-items:center; gap:9px; min-width:170px;">
                        ${photo ? `<img src="${photo}" class="tbl-thumb" alt="${escapeHtml(p.name)}" data-zoom="${p.id}" />` : ""}
                        <div>
                          <div style="font-weight:700;">${escapeHtml(p.name)}</div>
                          <div style="font-size:11.5px; color:var(--muted);" class="tabular">${p.batch ? `تشغيلة: ${escapeHtml(p.batch)} ` : ""}${p.barcode ? `#${escapeHtml(p.barcode)}` : ""}</div>
                        </div>
                      </div>
                    </td>
                    <td style="white-space:nowrap;"><div>${escapeHtml(p.category)}</div><div style="color:var(--muted); font-size:11.5px;">${escapeHtml(p.location)}</div></td>
                    <td class="tabular" style="white-space:nowrap;">${formatDateArabic(st.effectiveDate)}</td>
                    <td><span class="badge ${st.badge} tabular">${formatDaysRemaining(st.daysLeft)}</span></td>
                    <td class="tabular" style="white-space:nowrap;">
                      <div class="qty-ctrl">
                        <button type="button" class="qty-btn no-print" data-action="dec" data-id="${p.id}">-</button>
                        <span class="qty-val">${p.qty} ${escapeHtml(p.unit)}</span>
                        <button type="button" class="qty-btn no-print" data-action="inc" data-id="${p.id}">+</button>
                      </div>
                    </td>
                    <td class="no-print" style="white-space:nowrap;">
                      <div class="card-actions">
                        <button type="button" class="btn btn-sm btn-success" data-action="consume" data-id="${p.id}">استهلاك</button>
                        <button type="button" class="btn btn-sm btn-danger" data-action="dispose" data-id="${p.id}">تخلص</button>
                        <button type="button" class="btn btn-sm" data-action="edit" data-id="${p.id}">تعديل</button>
                        <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${p.id}">حذف</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    container.querySelectorAll("[data-toggle-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.toggleCat;
        if (collapsedCategories.has(cat)) collapsedCategories.delete(cat);
        else collapsedCategories.add(cat);
        btn.closest(".category-group").classList.toggle("collapsed");
      });
    });

    container.querySelectorAll("[data-action]").forEach(btn => {
      btn.addEventListener("click", () => handleProductAction(btn.dataset.action, btn.dataset.id));
    });

    container.querySelectorAll("[data-zoom]").forEach(img => {
      img.addEventListener("click", () => {
        const p = state.products.find(x => x.id === img.dataset.zoom);
        if (p && photosMap[p.id]) openLightbox(p.name, photosMap[p.id]);
      });
    });
  }

  function renderAlertsAndCharts() {
    const buckets = [
      { label: "منتهي", count: 0, color: "var(--error)" },
      { label: "اليوم - 7 أيام", count: 0, color: "var(--warning)" },
      { label: "8 - 30 يوماً", count: 0, color: "var(--chart-2)" },
      { label: "1 - 3 أشهر", count: 0, color: "var(--primary)" },
      { label: "3 - 6 أشهر", count: 0, color: "var(--chart-3)" },
      { label: "+6 أشهر", count: 0, color: "var(--success)" }
    ];
    const expiredList = [], weekList = [], monthList = [];
    const catStats = {};

    for (const p of state.products) {
      const st = getProductStatus(p);
      const d = st.daysLeft ?? 0;
      if (d < 0) { buckets[0].count++; expiredList.push({ p, st }); }
      else if (d <= 7) { buckets[1].count++; weekList.push({ p, st }); }
      else if (d <= 30) { buckets[2].count++; monthList.push({ p, st }); }
      else if (d <= 90) buckets[3].count++;
      else if (d <= 180) buckets[4].count++;
      else buckets[5].count++;

      if (!catStats[p.category]) catStats[p.category] = { expired: 0, soon: 0, fresh: 0, total: 0 };
      catStats[p.category].total++;
      if (st.key === "expired") catStats[p.category].expired++;
      else if (st.key === "today" || st.key === "soon") catStats[p.category].soon++;
      else catStats[p.category].fresh++;
    }

    const maxB = Math.max(1, ...buckets.map(b => b.count));
    document.getElementById("forecastChart").innerHTML = buckets.map(b => `
      <div class="bar-row">
        <div class="bar-label"><span>${b.label}</span><strong class="tabular">${b.count} منتج</strong></div>
        <div class="bar-track"><div class="bar-fill" style="width:${b.count ? Math.max(4, Math.round((b.count / maxB) * 100)) : 0}%; background:${b.color};"></div></div>
      </div>
    `).join("");

    const catEntries = Object.entries(catStats).sort((a, b) => b[1].total - a[1].total);
    document.getElementById("categoryChart").innerHTML = catEntries.length === 0
      ? `<p style="font-size:12px; color:var(--muted);">لا توجد بيانات.</p>`
      : catEntries.map(([name, s]) => `
        <div class="bar-row">
          <div class="bar-label"><span>${escapeHtml(name)}</span><span class="tabular" style="color:var(--muted);">${s.total} منتج</span></div>
          <div class="bar-track">
            ${s.expired ? `<div class="bar-fill" style="width:${(s.expired / s.total) * 100}%; background:var(--error);"></div>` : ""}
            ${s.soon ? `<div class="bar-fill" style="width:${(s.soon / s.total) * 100}%; background:var(--warning);"></div>` : ""}
            ${s.fresh ? `<div class="bar-fill" style="width:${(s.fresh / s.total) * 100}%; background:var(--success);"></div>` : ""}
          </div>
        </div>
      `).join("");

    const groups = [
      { title: "منتهية الصلاحية — تتطلب إزالة فورية", items: expiredList, badge: "badge-error", empty: "ممتاز! لا توجد منتجات منتهية الصلاحية." },
      { title: "تنتهي اليوم أو خلال 7 أيام", items: weekList, badge: "badge-warning", empty: "لا توجد منتجات تنتهي خلال الأسبوع القادم." },
      { title: "تنتهي خلال 8 إلى 30 يوماً", items: monthList, badge: "badge-primary", empty: "لا توجد منتجات في هذه الفترة." }
    ];
    document.getElementById("urgentGroups").innerHTML = groups.map(g => `
      <div class="card" style="overflow:hidden;">
        <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 15px; border-bottom:1px solid var(--border); background:var(--card-soft);">
          <strong style="font-size:13.5px;">${g.title}</strong>
          <span class="badge ${g.badge} tabular">${g.items.length}</span>
        </div>
        ${g.items.length === 0 ? `<p style="padding:16px; margin:0; font-size:12.5px; color:var(--muted);">${g.empty}</p>` :
          g.items.sort((a, b) => a.st.daysLeft - b.st.daysLeft).map(({ p, st }) => `
            <div class="list-item">
              <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                ${photosMap[p.id] ? `<img src="${photosMap[p.id]}" class="tbl-thumb" alt="${escapeHtml(p.name)}" data-zoom="${p.id}" />` : ""}
                <div style="min-width:0;">
                  <div style="font-weight:700;">${escapeHtml(p.name)}</div>
                  <div style="font-size:12px; color:var(--muted);" class="tabular">${escapeHtml(p.category)} • ${escapeHtml(p.location)} • ${formatDateArabic(st.effectiveDate)}</div>
                </div>
              </div>
              <div class="card-actions">
                <span class="badge ${st.badge} tabular">${formatDaysRemaining(st.daysLeft)}</span>
                <button type="button" class="btn btn-sm btn-success" data-alert-action="consume" data-id="${p.id}">استُهلك</button>
                <button type="button" class="btn btn-sm btn-danger" data-alert-action="dispose" data-id="${p.id}">تخلص</button>
              </div>
            </div>
          `).join("")}
      </div>
    `).join("");

    document.querySelectorAll("[data-alert-action]").forEach(btn => {
      btn.addEventListener("click", () => handleProductAction(btn.dataset.alertAction, btn.dataset.id));
    });
    document.querySelectorAll("#urgentGroups [data-zoom]").forEach(img => {
      img.addEventListener("click", () => {
        const p = state.products.find(x => x.id === img.dataset.zoom);
        if (p && photosMap[p.id]) openLightbox(p.name, photosMap[p.id]);
      });
    });
  }

  function renderHistory() {
    const consumed = state.history.filter(h => h.action === "consumed").length;
    const disposed = state.history.filter(h => h.action === "disposed").length;
    const total = consumed + disposed;
    document.getElementById("histConsumed").textContent = consumed;
    document.getElementById("histDisposed").textContent = disposed;
    document.getElementById("histEfficiency").textContent = total ? `${Math.round((consumed / total) * 100)}%` : "—";

    const list = document.getElementById("historyList");
    if (!state.history.length) {
      list.innerHTML = `<p style="padding:28px; text-align:center; font-size:12.5px; color:var(--muted); margin:0;">لا توجد عمليات مسجلة بعد.</p>`;
      return;
    }
    list.innerHTML = state.history.slice(0, 100).map(h => `
      <div class="list-item">
        <div>
          <div style="font-weight:700;">${escapeHtml(h.name)}</div>
          <div style="font-size:12px; color:var(--muted);" class="tabular">${escapeHtml(h.category)} • ${h.qty} ${escapeHtml(h.unit)} • ${formatDateArabic(h.date)}</div>
        </div>
        <span class="badge ${h.action === "consumed" ? "badge-success" : "badge-error"}">${h.action === "consumed" ? "تم الاستهلاك" : "تم التخلص (هدر)"}</span>
      </div>
    `).join("");
  }

  function renderNotificationSettings() {
    const badge = document.getElementById("notifStatusBadge");
    const helper = document.getElementById("notifHelperText");
    const perm = "Notification" in window ? Notification.permission : "unsupported";

    if (perm === "unsupported") {
      badge.className = "badge badge-neutral"; badge.textContent = "غير مدعومة";
      helper.textContent = "المتصفح الحالي لا يدعم واجهة الإشعارات.";
    } else if (perm === "denied") {
      badge.className = "badge badge-error"; badge.textContent = "محظورة";
      helper.textContent = "تم رفض الإشعارات. فعّلها من إعدادات الموقع في Chrome ثم أعد المحاولة.";
    } else if (perm === "granted" && state.notifications.enabled) {
      badge.className = "badge badge-success"; badge.textContent = "مفعّلة";
      helper.textContent = "الإشعارات جاهزة! يتم الفحص تلقائياً عند فتح التطبيق وعبر المزامنة الدورية على أندرويد.";
    } else {
      badge.className = "badge badge-warning"; badge.textContent = "غير مفعّلة";
      helper.textContent = "اضغط على \"تفعيل / طلب الإذن\" لتلقي إشعارات المنتجات المنتهية والقريبة.";
    }

    document.getElementById("notifEnabledToggle").checked = Boolean(state.notifications.enabled && perm === "granted");
    document.getElementById("notifExpiredToggle").checked = Boolean(state.notifications.notifyExpired);
    document.getElementById("notifTodayToggle").checked = Boolean(state.notifications.notifyToday);
    document.getElementById("notifSoonToggle").checked = Boolean(state.notifications.notifySoon);
    document.getElementById("notifTimeInput").value = state.notifications.reminderTime || "09:00";
  }

  function renderSettings() {
    document.getElementById("defaultThresholdRange").value = state.defaultAlertDays;
    document.getElementById("defaultThresholdReadout").textContent = `${state.defaultAlertDays} يوم`;
    renderNotificationSettings();

    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    document.getElementById("pwaStatusText").textContent = isStandalone
      ? "التطبيق مثبت ويعمل في الوضع المستقل"
      : deferredInstallPrompt
        ? "جاهز للتثبيت الآن بنقرة واحدة!"
        : "افتحه عبر HTTPS في Chrome على أندرويد لتثبيته";

    document.getElementById("categoriesTags").innerHTML = state.categories.map(c => `
      <span class="tag-chip">${escapeHtml(c)}${state.categories.length > 1 ? `<button type="button" data-del-cat="${escapeHtml(c)}">×</button>` : ""}</span>
    `).join("");
    document.getElementById("locationsTags").innerHTML = state.locations.map(l => `
      <span class="tag-chip">${escapeHtml(l)}${state.locations.length > 1 ? `<button type="button" data-del-loc="${escapeHtml(l)}">×</button>` : ""}</span>
    `).join("");

    document.querySelectorAll("[data-del-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.categories = state.categories.filter(x => x !== btn.dataset.delCat);
        saveState(); renderAll(); showToast("تم حذف الفئة");
      });
    });
    document.querySelectorAll("[data-del-loc]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.locations = state.locations.filter(x => x !== btn.dataset.delLoc);
        saveState(); renderAll(); showToast("تم حذف الموقع");
      });
    });
  }

  function renderTabs() {
    document.querySelectorAll(".tab-btn, .bnav-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.tab === activeTab);
    });
    document.getElementById("tab-products").classList.toggle("hidden", activeTab !== "products");
    document.getElementById("tab-alerts").classList.toggle("hidden", activeTab !== "alerts");
    document.getElementById("tab-history").classList.toggle("hidden", activeTab !== "history");
    document.getElementById("tab-settings").classList.toggle("hidden", activeTab !== "settings");
  }

  function renderAll() {
    populateFilterSelects();
    renderHeaderAndStats();
    renderTabs();
    updateFilterChrome();
    renderProducts();
    if (activeTab === "alerts") renderAlertsAndCharts();
    if (activeTab === "history") renderHistory();
    if (activeTab === "settings") renderSettings();
  }

  // --- Actions ---
  async function handleProductAction(action, id) {
    const idx = state.products.findIndex(p => p.id === id);
    if (idx === -1) return;
    const p = state.products[idx];

    if (action === "inc") {
      p.qty = (Number(p.qty) || 0) + 1;
      saveState(); renderAll();
    } else if (action === "dec") {
      if ((Number(p.qty) || 0) > 1) { p.qty = Number(p.qty) - 1; saveState(); renderAll(); }
      else handleProductAction("consume", id);
    } else if (action === "edit" || action === "photo") {
      openProductModal(p, action === "photo");
    } else if (action === "delete") {
      undoSnapshot = {
        products: JSON.parse(JSON.stringify(state.products)),
        history: JSON.parse(JSON.stringify(state.history)),
        photoId: p.id, photoData: photosMap[p.id] || null
      };
      state.products.splice(idx, 1);
      delete photosMap[p.id];
      await idbDelete("photos", p.id);
      saveState(); renderAll();
      showToast(`تم حذف "${p.name}"`, "warning", async () => {
        if (!undoSnapshot) return;
        state.products = undoSnapshot.products;
        state.history = undoSnapshot.history;
        if (undoSnapshot.photoData) {
          photosMap[undoSnapshot.photoId] = undoSnapshot.photoData;
          await idbPut("photos", undoSnapshot.photoId, undoSnapshot.photoData);
        }
        undoSnapshot = null; saveState(); renderAll(); showToast("تم استعادة المنتج");
      });
    } else if (action === "consume" || action === "dispose") {
      undoSnapshot = {
        products: JSON.parse(JSON.stringify(state.products)),
        history: JSON.parse(JSON.stringify(state.history)),
        photoId: p.id, photoData: photosMap[p.id] || null
      };
      state.history.unshift({
        id: "h_" + Date.now().toString(36),
        name: p.name, category: p.category, qty: p.qty, unit: p.unit,
        action: action === "consume" ? "consumed" : "disposed",
        date: todayISO()
      });
      state.products.splice(idx, 1);
      delete photosMap[p.id];
      await idbDelete("photos", p.id);
      saveState(); renderAll();
      showToast(action === "consume" ? `تم استهلاك "${p.name}"` : `تم التخلص من "${p.name}"`, action === "consume" ? "success" : "error", async () => {
        if (!undoSnapshot) return;
        state.products = undoSnapshot.products;
        state.history = undoSnapshot.history;
        if (undoSnapshot.photoData) {
          photosMap[undoSnapshot.photoId] = undoSnapshot.photoData;
          await idbPut("photos", undoSnapshot.photoId, undoSnapshot.photoData);
        }
        undoSnapshot = null; saveState(); renderAll(); showToast("تم التراجع");
      });
    }
  }

  // --- Modals ---
  function openProductModal(product = null, autoCamera = false) {
    populateFilterSelects();
    document.getElementById("productForm").reset();
    document.getElementById("fNameErr").classList.add("hidden");
    document.getElementById("fExpiryErr").classList.add("hidden");
    document.getElementById("cameraError").classList.add("hidden");
    draftPhotoRemoved = false;

    if (product) {
      document.getElementById("modalTitle").textContent = "تعديل المنتج";
      document.getElementById("btnSaveProduct").textContent = "حفظ التعديلات";
      document.getElementById("editId").value = product.id;
      document.getElementById("fName").value = product.name;
      if (!state.categories.includes(product.category)) { state.categories.push(product.category); populateFilterSelects(); }
      if (!state.locations.includes(product.location)) { state.locations.push(product.location); populateFilterSelects(); }
      document.getElementById("fCategory").value = product.category;
      document.getElementById("fLocation").value = product.location;
      document.getElementById("fQty").value = product.qty;
      document.getElementById("fUnit").value = product.unit || "قطعة";
      document.getElementById("fAlertDays").value = product.alertDays || "";
      document.getElementById("fExpiry").value = product.expiryDate;
      document.getElementById("fOpenedToggle").checked = Boolean(product.opened);
      document.getElementById("fOpenedFields").classList.toggle("hidden", !product.opened);
      document.getElementById("fOpenedDate").value = product.openedDate || "";
      document.getElementById("fPaoDays").value = product.paoDays || "";
      document.getElementById("fBarcode").value = product.barcode || "";
      document.getElementById("fBatch").value = product.batch || "";
      document.getElementById("fNotes").value = product.notes || "";
      draftPhotoDataUrl = photosMap[product.id] || null;
    } else {
      document.getElementById("modalTitle").textContent = "إضافة / تصوير منتج";
      document.getElementById("btnSaveProduct").textContent = "حفظ المنتج";
      document.getElementById("editId").value = "";
      document.getElementById("fQty").value = 1;
      document.getElementById("fExpiry").value = addDaysISO(todayISO(), 14);
      document.getElementById("fOpenedFields").classList.add("hidden");
      draftPhotoDataUrl = null;
    }

    renderPhotoPreview();
    updateFormPreview();
    document.getElementById("productModal").classList.remove("hidden");
    if (autoCamera) startLiveCamera();
    else setTimeout(() => document.getElementById("fName").focus(), 40);
  }

  function closeProductModal() {
    stopLiveCamera();
    document.getElementById("productModal").classList.add("hidden");
  }

  function openLightbox(title, src) {
    document.getElementById("lightboxTitle").textContent = title;
    document.getElementById("lightboxImg").src = src;
    document.getElementById("lightboxModal").classList.remove("hidden");
  }

  function updateFormPreview() {
    const exp = document.getElementById("fExpiry").value;
    const opened = document.getElementById("fOpenedToggle").checked;
    const openedDate = document.getElementById("fOpenedDate").value;
    const paoDays = Number(document.getElementById("fPaoDays").value) || null;
    const alertDays = Number(document.getElementById("fAlertDays").value) || null;

    const banner = document.getElementById("formPreviewBanner");
    const txt = document.getElementById("formPreviewText");
    const daysEl = document.getElementById("formPreviewDays");
    if (!exp) {
      banner.className = "badge badge-neutral";
      txt.textContent = "اختر تاريخ الانتهاء لمعاينة حالة الصلاحية";
      daysEl.textContent = "";
      return;
    }
    const st = getProductStatus({ expiryDate: exp, opened, openedDate, paoDays, alertDays });
    banner.className = `badge ${st.badge}`;
    txt.textContent = `الحالة: ${st.label}${st.reason === "pao" ? " (بعد الفتح)" : ""}`;
    daysEl.textContent = formatDaysRemaining(st.daysLeft);
  }

  function resetFilters() {
    filters = { search: "", status: "all", category: "all", location: "all", sort: "expiry_asc" };
    document.getElementById("searchInput").value = "";
    document.getElementById("categoryFilter").value = "all";
    document.getElementById("locationFilter").value = "all";
    document.getElementById("sortSelect").value = "expiry_asc";
    updateFilterChrome(); renderProducts();
  }

  // --- Export / Import ---
  function exportCSV() {
    const headers = ["اسم المنتج", "الفئة", "الموقع", "الكمية", "الوحدة", "الانتهاء المطبوع", "الانتهاء الفعلي", "الأيام المتبقية", "الحالة", "مفتوح", "التشغيلة", "الباركود", "ملاحظات"];
    const rows = state.products.map(p => {
      const st = getProductStatus(p);
      return [p.name, p.category, p.location, p.qty, p.unit, p.expiryDate, st.effectiveDate, st.daysLeft, st.label, p.opened ? "نعم" : "لا", p.batch || "", p.barcode || "", (p.notes || "").replace(/\n/g, " ")]
        .map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",");
    });
    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `salahiyati_${todayISO()}.csv`);
    showToast("تم تصدير ملف CSV");
  }

  function exportJSON() {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), ...state, photos: photosMap }, null, 2);
    downloadBlob(new Blob([payload], { type: "application/json;charset=utf-8;" }), `salahiyati_backup_${todayISO()}.json`);
    showToast("تم تحميل نسخة JSON مع الصور");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // --- PWA Install Flow ---
  function triggerInstallOrGuide() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(choice => {
        if (choice.outcome === "accepted") {
          showToast("جاري تثبيت تطبيق صلاحيتي على هاتفك!");
          document.getElementById("installBanner").classList.add("hidden");
        }
        deferredInstallPrompt = null;
        renderSettings();
      });
    } else {
      document.getElementById("btnTriggerInstallFromGuide").classList.add("hidden");
      document.getElementById("installGuideModal").classList.remove("hidden");
    }
  }

  // --- Events ---
  document.querySelectorAll(".tab-btn, .bnav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      renderAll();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  document.querySelectorAll("[data-quick-status]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeTab = "products";
      filters.status = btn.dataset.quickStatus;
      renderAll();
    });
  });

  document.getElementById("btnNotifQuick").addEventListener("click", () => { activeTab = "settings"; renderAll(); });
  document.getElementById("btnThemeToggle").addEventListener("click", toggleTheme);

  document.getElementById("searchInput").addEventListener("input", e => {
    filters.search = e.target.value; updateFilterChrome(); renderProducts();
  });
  document.getElementById("btnToggleFilters").addEventListener("click", () => {
    document.getElementById("filterPanel").classList.toggle("collapsed-mobile");
  });

  document.getElementById("viewGroupedBtn").addEventListener("click", () => { viewMode = "grouped"; updateFilterChrome(); renderProducts(); });
  document.getElementById("viewGridBtn").addEventListener("click", () => { viewMode = "grid"; updateFilterChrome(); renderProducts(); });
  document.getElementById("viewListBtn").addEventListener("click", () => { viewMode = "list"; updateFilterChrome(); renderProducts(); });

  document.getElementById("btnExpandAll").addEventListener("click", () => { collapsedCategories.clear(); renderProducts(); });
  document.getElementById("btnCollapseAll").addEventListener("click", () => {
    state.products.forEach(p => collapsedCategories.add(p.category || "أخرى"));
    renderProducts();
  });

  document.querySelectorAll(".chip").forEach(btn => {
    btn.addEventListener("click", () => { filters.status = btn.dataset.status; updateFilterChrome(); renderProducts(); });
  });
  document.getElementById("categoryFilter").addEventListener("change", e => { filters.category = e.target.value; updateFilterChrome(); renderProducts(); });
  document.getElementById("locationFilter").addEventListener("change", e => { filters.location = e.target.value; updateFilterChrome(); renderProducts(); });
  document.getElementById("sortSelect").addEventListener("change", e => { filters.sort = e.target.value; renderProducts(); });
  document.getElementById("btnResetFilters").addEventListener("click", resetFilters);

  // Add/Edit triggers
  document.getElementById("btnOpenAdd").addEventListener("click", () => openProductModal());
  document.getElementById("fabAdd").addEventListener("click", () => openProductModal());
  document.getElementById("btnCloseModal").addEventListener("click", closeProductModal);
  document.getElementById("btnCancelModal").addEventListener("click", closeProductModal);
  document.getElementById("productModal").addEventListener("click", e => { if (e.target.id === "productModal") closeProductModal(); });

  // Camera buttons
  document.getElementById("btnOpenLiveCamera").addEventListener("click", startLiveCamera);
  document.getElementById("btnCaptureSnap").addEventListener("click", captureSnapshot);
  document.getElementById("btnSwitchCamera").addEventListener("click", () => {
    cameraFacing = cameraFacing === "environment" ? "user" : "environment";
    startLiveCamera();
  });
  document.getElementById("btnCloseCamera").addEventListener("click", stopLiveCamera);
  document.getElementById("inputCameraFile").addEventListener("change", e => { if (e.target.files?.[0]) handleImageFile(e.target.files[0]); e.target.value = ""; });
  document.getElementById("inputGalleryFile").addEventListener("change", e => { if (e.target.files?.[0]) handleImageFile(e.target.files[0]); e.target.value = ""; });
  document.getElementById("btnRemovePhoto").addEventListener("click", () => {
    draftPhotoDataUrl = null; draftPhotoRemoved = true; renderPhotoPreview();
  });

  // Lightbox
  document.getElementById("btnCloseLightbox").addEventListener("click", () => document.getElementById("lightboxModal").classList.add("hidden"));
  document.getElementById("lightboxModal").addEventListener("click", e => { if (e.target.id === "lightboxModal") document.getElementById("lightboxModal").classList.add("hidden"); });

  // Form presets & preview
  document.querySelectorAll(".date-preset").forEach(btn => {
    btn.addEventListener("click", () => {
      document.getElementById("fExpiry").value = addDaysISO(todayISO(), Number(btn.dataset.addDays));
      updateFormPreview();
    });
  });
  document.getElementById("fOpenedToggle").addEventListener("change", e => {
    document.getElementById("fOpenedFields").classList.toggle("hidden", !e.target.checked);
    if (e.target.checked && !document.getElementById("fOpenedDate").value) {
      document.getElementById("fOpenedDate").value = todayISO();
    }
    updateFormPreview();
  });
  ["fExpiry", "fOpenedDate", "fPaoDays", "fAlertDays"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateFormPreview);
    document.getElementById(id).addEventListener("change", updateFormPreview);
  });

  // Form submit
  document.getElementById("productForm").addEventListener("submit", async e => {
    e.preventDefault();
    const name = document.getElementById("fName").value.trim();
    const expiryDate = document.getElementById("fExpiry").value;
    let valid = true;
    const nErr = document.getElementById("fNameErr");
    const eErr = document.getElementById("fExpiryErr");
    if (!name) { nErr.textContent = "يرجى إدخال اسم المنتج."; nErr.classList.remove("hidden"); valid = false; } else nErr.classList.add("hidden");
    if (!expiryDate || !parseISODate(expiryDate)) { eErr.textContent = "يرجى اختيار تاريخ صالح."; eErr.classList.remove("hidden"); valid = false; } else eErr.classList.add("hidden");
    if (!valid) return;

    const editId = document.getElementById("editId").value;
    const id = editId || uid();
    const opened = document.getElementById("fOpenedToggle").checked;
    const alertRaw = document.getElementById("fAlertDays").value.trim();
    const paoRaw = document.getElementById("fPaoDays").value.trim();

    if (draftPhotoDataUrl) {
      photosMap[id] = draftPhotoDataUrl;
      await idbPut("photos", id, draftPhotoDataUrl);
    } else if (draftPhotoRemoved && editId) {
      delete photosMap[id];
      await idbDelete("photos", id);
    }

    const payload = {
      id, name,
      category: document.getElementById("fCategory").value,
      location: document.getElementById("fLocation").value,
      qty: Math.max(0, Number(document.getElementById("fQty").value) || 0),
      unit: document.getElementById("fUnit").value,
      expiryDate,
      alertDays: alertRaw ? Math.max(1, Number(alertRaw)) : null,
      opened,
      openedDate: opened ? (document.getElementById("fOpenedDate").value || todayISO()) : "",
      paoDays: opened && paoRaw ? Math.max(1, Number(paoRaw)) : null,
      barcode: document.getElementById("fBarcode").value.trim(),
      batch: document.getElementById("fBatch").value.trim(),
      notes: document.getElementById("fNotes").value.trim(),
      hasPhoto: Boolean(photosMap[id])
    };

    if (editId) {
      const idx = state.products.findIndex(p => p.id === editId);
      if (idx !== -1) state.products[idx] = { ...state.products[idx], ...payload };
      showToast(`تم تحديث "${name}"`);
    } else {
      payload.createdAt = Date.now();
      state.products.unshift(payload);
      showToast(`تمت إضافة "${name}"`);
    }

    saveState();
    closeProductModal();
    renderAll();
  });

  // Notifications controls
  document.getElementById("notifEnabledToggle").addEventListener("change", async e => {
    if (e.target.checked) {
      await requestNotificationPermission();
    } else {
      state.notifications.enabled = false;
      saveState(); renderNotificationSettings(); renderHeaderAndStats();
      showToast("تم إيقاف الإشعارات");
    }
  });
  ["notifExpiredToggle", "notifTodayToggle", "notifSoonToggle"].forEach(id => {
    document.getElementById(id).addEventListener("change", () => {
      state.notifications.notifyExpired = document.getElementById("notifExpiredToggle").checked;
      state.notifications.notifyToday = document.getElementById("notifTodayToggle").checked;
      state.notifications.notifySoon = document.getElementById("notifSoonToggle").checked;
      saveState();
    });
  });
  document.getElementById("notifTimeInput").addEventListener("change", e => {
    state.notifications.reminderTime = e.target.value || "09:00"; saveState();
  });
  document.getElementById("btnRequestNotif").addEventListener("click", requestNotificationPermission);
  document.getElementById("btnTestNotif").addEventListener("click", async () => {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      const ok = await requestNotificationPermission();
      if (!ok) return;
    }
    const sent = await showSystemNotification("إشعار تجريبي — صلاحيتي", "تم تفعيل الإشعارات بنجاح! ستصلك تنبيهات عند اقتراب انتهاء الصلاحية.", "salahiyati-test");
    if (sent) showToast("تم إرسال الإشعار التجريبي");
  });
  document.getElementById("btnCheckNotifNow").addEventListener("click", async () => {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      const ok = await requestNotificationPermission();
      if (!ok) return;
    }
    await checkAndNotifyNow(true);
  });

  // Install buttons
  document.getElementById("btnInstallBanner").addEventListener("click", triggerInstallOrGuide);
  document.getElementById("btnInstallSettings").addEventListener("click", triggerInstallOrGuide);
  document.getElementById("btnTriggerInstallFromGuide").addEventListener("click", triggerInstallOrGuide);
  document.getElementById("btnDismissInstall").addEventListener("click", () => document.getElementById("installBanner").classList.add("hidden"));
  document.getElementById("btnCloseInstallGuide").addEventListener("click", () => document.getElementById("installGuideModal").classList.add("hidden"));
  document.getElementById("btnDoneInstallGuide").addEventListener("click", () => document.getElementById("installGuideModal").classList.add("hidden"));

  // Alert threshold
  document.getElementById("defaultThresholdRange").addEventListener("input", e => {
    state.defaultAlertDays = Number(e.target.value);
    document.getElementById("defaultThresholdReadout").textContent = `${state.defaultAlertDays} يوم`;
    saveState(); renderHeaderAndStats(); renderProducts();
  });
  document.querySelectorAll(".preset-days-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.defaultAlertDays = Number(btn.dataset.presetDays);
      saveState(); renderAll();
      showToast(`تم ضبط التنبيه الافتراضي على ${state.defaultAlertDays} يوم`);
    });
  });

  // Categories & Locations
  document.getElementById("addCategoryForm").addEventListener("submit", e => {
    e.preventDefault();
    const val = document.getElementById("newCategoryInput").value.trim();
    if (!val) return;
    if (state.categories.includes(val)) { showToast("الفئة موجودة مسبقاً", "warning"); return; }
    state.categories.push(val);
    document.getElementById("newCategoryInput").value = "";
    saveState(); renderAll(); showToast(`تمت إضافة "${val}"`);
  });
  document.getElementById("addLocationForm").addEventListener("submit", e => {
    e.preventDefault();
    const val = document.getElementById("newLocationInput").value.trim();
    if (!val) return;
    if (state.locations.includes(val)) { showToast("الموقع موجود مسبقاً", "warning"); return; }
    state.locations.push(val);
    document.getElementById("newLocationInput").value = "";
    saveState(); renderAll(); showToast(`تمت إضافة "${val}"`);
  });

  // Backup / Export / Import
  document.getElementById("btnExportCsv").addEventListener("click", exportCSV);
  document.getElementById("btnExportCsv2").addEventListener("click", exportCSV);
  document.getElementById("btnExportJson").addEventListener("click", exportJSON);
  document.getElementById("btnPrint").addEventListener("click", () => { activeTab = "products"; renderAll(); setTimeout(() => window.print(), 120); });

  document.getElementById("importJsonInput").addEventListener("change", e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!Array.isArray(data.products)) throw new Error("invalid");
        state.products = data.products;
        if (Array.isArray(data.history)) state.history = data.history;
        if (Array.isArray(data.categories) && data.categories.length) state.categories = data.categories;
        if (Array.isArray(data.locations) && data.locations.length) state.locations = data.locations;
        if (Number(data.defaultAlertDays) > 0) state.defaultAlertDays = Number(data.defaultAlertDays);
        if (data.notifications) state.notifications = { ...defaultNotificationsConfig(), ...data.notifications };
        if (data.photos && typeof data.photos === "object") {
          await idbClearPhotos();
          photosMap = {};
          for (const [k, v] of Object.entries(data.photos)) {
            if (typeof v === "string" && v.startsWith("data:image/")) {
              photosMap[k] = v;
              await idbPut("photos", k, v);
            }
          }
        }
        saveState(); renderAll();
        showToast(`تم استيراد ${state.products.length} منتج بنجاح`);
      } catch {
        showToast("ملف JSON غير صالح", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  document.getElementById("btnClearHistory").addEventListener("click", () => {
    if (!state.history.length) return;
    askConfirm("مسح السجل", "هل تريد مسح سجل الاستهلاك والتخلص بالكامل؟", () => {
      state.history = []; saveState(); renderAll(); showToast("تم مسح السجل");
    }, "مسح");
  });
  document.getElementById("btnRestoreDemo").addEventListener("click", () => {
    askConfirm("استعادة البيانات التجريبية", "سيتم استبدال القائمة الحالية ببيانات تجريبية.", async () => {
      await idbClearPhotos(); photosMap = {};
      state.products = createDemoProducts();
      state.history = createDemoHistory();
      state.categories = [...DEFAULT_CATEGORIES];
      state.locations = [...DEFAULT_LOCATIONS];
      saveState(); renderAll(); showToast("تمت استعادة البيانات التجريبية");
    }, "استعادة");
  });
  document.getElementById("btnDeleteAll").addEventListener("click", () => {
    askConfirm("حذف جميع المنتجات", "سيتم حذف جميع المنتجات والصور نهائياً من الجهاز.", async () => {
      await idbClearPhotos(); photosMap = {};
      state.products = [];
      saveState(); renderAll(); showToast("تم حذف الكل", "warning");
    }, "حذف الكل");
  });

  document.getElementById("confirmCancel").addEventListener("click", closeConfirm);
  document.getElementById("confirmOk").addEventListener("click", () => {
    const cb = confirmCallback; closeConfirm();
    if (typeof cb === "function") cb();
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      closeProductModal();
      closeConfirm();
      document.getElementById("lightboxModal").classList.add("hidden");
      document.getElementById("installGuideModal").classList.add("hidden");
    }
  });

  // PWA Events
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.getElementById("installBanner").classList.remove("hidden");
    document.getElementById("btnTriggerInstallFromGuide").classList.remove("hidden");
    if (activeTab === "settings") renderSettings();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    document.getElementById("installBanner").classList.add("hidden");
    showToast("تم تثبيت تطبيق صلاحيتي بنجاح!");
    if (activeTab === "settings") renderSettings();
  });

  // Register Service Worker
  async function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    try {
      swRegistration = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
      navigator.serviceWorker.addEventListener("message", e => {
        if (e.data && e.data.type === "NAVIGATE_TAB" && e.data.tab) {
          activeTab = e.data.tab; renderAll();
        }
      });
      if (state.notifications.enabled && Notification.permission === "granted") {
        registerPeriodicSync();
      }
    } catch { /* running on file:// or non-HTTPS */ }
  }

  // --- Bootstrap ---
  async function init() {
    initTheme();
    photosMap = await idbGetAllPhotos();
    saveState(); // ensures IndexedDB meta mirror is populated for SW

    // Handle Android shortcut params (?tab=alerts or ?action=add)
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") && ["products", "alerts", "history", "settings"].includes(params.get("tab"))) {
      activeTab = params.get("tab");
    }

    renderAll();
    await registerSW();

    if (params.get("action") === "add") {
      openProductModal();
    }

    // Daily automatic check on app open
    if (state.notifications.enabled && "Notification" in window && Notification.permission === "granted") {
      checkAndNotifyNow(false);
    }
  }

  init();
})();
