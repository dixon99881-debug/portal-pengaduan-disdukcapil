(function (global) {
  "use strict";

  const DEVICE_ID_KEY = "portal_pengaduan_device_id";
  const OPEN_TABS_KEY = "portal_pengaduan_open_tabs";
  const HEARTBEAT_INTERVAL_MS = 45 * 1000;
  const TAB_STALE_MS = 95 * 1000;
  const VISIBILITY_MIN_GAP_MS = 15 * 1000;
  const PAGE_SWITCH_DEBOUNCE_MS = 2000;

  let memoryDeviceId = "";
  const tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  let started = false;
  let currentPage = "login";
  let heartbeatTimerId = null;
  let pageDebounceTimerId = null;
  let lastSentAt = 0;
  let lastSentPage = "";
  let inFlight = false;
  let skipNextOffline = false;
  let cachedAccessToken = "";
  let cachedUaData = null;
  let uaDataPromise = null;
  let authListenerBound = false;

  function safeGet(store, key) {
    try {
      return store ? store.getItem(key) : null;
    } catch (_) {
      return null;
    }
  }

  function safeSet(store, key, value) {
    try {
      if (store) store.setItem(key, value);
    } catch (_) {
      // Ignore storage restrictions
    }
  }

  function generateRandomHex(bytesLen) {
    const bytes = new Uint8Array(bytesLen);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytesLen; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function getDeviceId() {
    if (memoryDeviceId) return memoryDeviceId;

    const fromLocal = safeGet(global.localStorage, DEVICE_ID_KEY);
    if (fromLocal && /^[A-Za-z0-9_-]{16,64}$/.test(fromLocal)) {
      memoryDeviceId = fromLocal;
      return memoryDeviceId;
    }

    const fromSession = safeGet(global.sessionStorage, DEVICE_ID_KEY);
    if (fromSession && /^[A-Za-z0-9_-]{16,64}$/.test(fromSession)) {
      memoryDeviceId = fromSession;
      safeSet(global.localStorage, DEVICE_ID_KEY, memoryDeviceId);
      return memoryDeviceId;
    }

    memoryDeviceId = `dev_${generateRandomHex(12)}`;
    safeSet(global.localStorage, DEVICE_ID_KEY, memoryDeviceId);
    safeSet(global.sessionStorage, DEVICE_ID_KEY, memoryDeviceId);
    return memoryDeviceId;
  }

  function readOpenTabs() {
    const raw = safeGet(global.localStorage, OPEN_TABS_KEY);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function touchOpenTab() {
    const now = Date.now();
    const tabs = readOpenTabs();
    const next = {};
    Object.keys(tabs).forEach((id) => {
      const ts = Number(tabs[id]);
      if (Number.isFinite(ts) && now - ts < TAB_STALE_MS) {
        next[id] = ts;
      }
    });
    next[tabId] = now;
    safeSet(global.localStorage, OPEN_TABS_KEY, JSON.stringify(next));
  }

  function releaseOpenTabAndCountOthers() {
    const now = Date.now();
    const tabs = readOpenTabs();
    const next = {};
    let otherCount = 0;
    Object.keys(tabs).forEach((id) => {
      if (id === tabId) return;
      const ts = Number(tabs[id]);
      if (Number.isFinite(ts) && now - ts < TAB_STALE_MS) {
        next[id] = ts;
        otherCount += 1;
      }
    });
    safeSet(global.localStorage, OPEN_TABS_KEY, JSON.stringify(next));
    return otherCount;
  }

  function loadUaHighEntropy() {
    if (cachedUaData !== null) return Promise.resolve(cachedUaData);
    if (uaDataPromise) return uaDataPromise;

    const uaData = navigator.userAgentData;
    if (!uaData || typeof uaData.getHighEntropyValues !== "function") {
      cachedUaData = {};
      return Promise.resolve(cachedUaData);
    }

    uaDataPromise = uaData
      .getHighEntropyValues(["platform", "platformVersion", "model", "mobile", "brands"])
      .then((values) => {
        cachedUaData = {
          platform: String(values.platform || uaData.platform || ""),
          platformVersion: String(values.platformVersion || ""),
          model: String(values.model || ""),
          mobile: typeof values.mobile === "boolean" ? values.mobile : Boolean(uaData.mobile),
          brands: Array.isArray(values.brands || uaData.brands)
            ? (values.brands || uaData.brands).slice(0, 6).map((b) => ({
                brand: String(b?.brand || "").slice(0, 40),
                version: String(b?.version || "").slice(0, 16)
              }))
            : []
        };
        return cachedUaData;
      })
      .catch(() => {
        cachedUaData = {
          platform: String(uaData.platform || ""),
          mobile: Boolean(uaData.mobile)
        };
        return cachedUaData;
      });

    return uaDataPromise;
  }

  function getScreenInfo() {
    try {
      const w = Math.round(Number(global.screen?.width) || 0);
      const h = Math.round(Number(global.screen?.height) || 0);
      if (w > 0 && h > 0) return `${w}×${h}`;
    } catch (_) {
      // Ignore
    }
    return "";
  }

  function getTimezone() {
    try {
      return String(Intl.DateTimeFormat().resolvedOptions().timeZone || "").slice(0, 64);
    } catch (_) {
      return "";
    }
  }

  function getLanguage() {
    try {
      return String(navigator.language || "").slice(0, 24);
    } catch (_) {
      return "";
    }
  }

  function bindAuthListener() {
    if (authListenerBound) return;
    const sb = global.PortalSupabase && global.PortalSupabase.client;
    if (!sb || !sb.auth || typeof sb.auth.onAuthStateChange !== "function") return;
    authListenerBound = true;
    sb.auth.onAuthStateChange((_event, session) => {
      cachedAccessToken = String(session?.access_token || "").trim();
    });
  }

  async function resolveAccessToken() {
    bindAuthListener();
    const sb = global.PortalSupabase && global.PortalSupabase.client;
    if (!sb || !sb.auth || typeof sb.auth.getSession !== "function") {
      cachedAccessToken = "";
      return "";
    }
    try {
      const { data } = await sb.auth.getSession();
      cachedAccessToken = String(data?.session?.access_token || "").trim();
      return cachedAccessToken;
    } catch (_) {
      return cachedAccessToken;
    }
  }

  function fallbackParseClientDevice() {
    const ua = String(navigator.userAgent || "");
    const isTouch = Number(navigator.maxTouchPoints || 0) > 0;
    const isIpad = /\biPad\b/i.test(ua) || (/\bMacintosh\b/i.test(ua) && isTouch);
    const isIphone = /\biPhone\b/i.test(ua);
    const isAndroid = /\bAndroid\b/i.test(ua);
    const isWindows = /\bWindows\b/i.test(ua);
    const isMac = !isIpad && /\bMacintosh\b|\bMac OS X\b/i.test(ua);

    let deviceType = "desktop";
    let osName = "Sistem Tidak Dikenal";
    let deviceName = "Perangkat Lain";
    if (isIpad) {
      deviceType = "tablet";
      osName = "iPadOS";
      deviceName = "iPad";
    } else if (isIphone) {
      deviceType = "mobile";
      osName = "iOS";
      deviceName = "iPhone";
    } else if (isAndroid) {
      deviceType = /\bMobile\b/i.test(ua) ? "mobile" : "tablet";
      osName = "Android";
      deviceName = deviceType === "tablet" ? "Tablet Android" : "HP Android";
    } else if (isWindows) {
      deviceType = "desktop";
      osName = "Windows 10/11";
      deviceName = "PC Windows";
    } else if (isMac) {
      deviceType = "desktop";
      osName = "macOS";
      deviceName = "Mac";
    }

    let browserName = "Browser Lain";
    if (/\bEdg(?:A|iOS)?\//i.test(ua)) browserName = "Microsoft Edge";
    else if (/\bOPR\//i.test(ua)) browserName = "Opera";
    else if (/\bSamsungBrowser\//i.test(ua)) browserName = "Samsung Internet";
    else if (/\bFirefox\//i.test(ua)) browserName = "Firefox";
    else if (/\b(?:Chrome|CriOS)\//i.test(ua)) browserName = "Chrome";
    else if (/\bSafari\//i.test(ua)) browserName = "Safari";

    return { deviceType, osName, deviceName, browserName };
  }

  async function fallbackDirectRpc(eventName, pageName) {
    const sb = global.PortalSupabase && global.PortalSupabase.client;
    if (!sb || typeof sb.rpc !== "function") return false;
    const parsed = fallbackParseClientDevice();
    try {
      const { error } = await sb.rpc("record_device_activity", {
        p_device_id: getDeviceId(),
        p_event: eventName,
        p_device_type: parsed.deviceType,
        p_device_name: parsed.deviceName,
        p_os_name: parsed.osName,
        p_browser_name: parsed.browserName,
        p_browser_version: "",
        p_screen_info: getScreenInfo(),
        p_timezone: getTimezone(),
        p_language: getLanguage(),
        p_page: pageName,
        p_ip_address: "",
        p_location_label: ""
      });
      return !error;
    } catch (_) {
      return false;
    }
  }

  function buildPayload(eventName, pageName) {
    return {
      deviceId: getDeviceId(),
      event: eventName,
      page: pageName,
      screen: getScreenInfo(),
      timezone: getTimezone(),
      language: getLanguage(),
      isTouch: Number(navigator.maxTouchPoints || 0) > 0,
      uaData: cachedUaData || {}
    };
  }

  async function sendActivity(eventName, { keepalive = false, page = currentPage } = {}) {
    if (inFlight && !keepalive && eventName === "heartbeat") return false;

    const cleanPage = String(page || currentPage || "login").trim().toLowerCase();
    if (eventName !== "offline") {
      touchOpenTab();
    }

    if (!keepalive && cachedUaData === null) {
      await Promise.race([
        loadUaHighEntropy(),
        new Promise((resolve) => setTimeout(resolve, 250))
      ]);
    }

    const token = keepalive ? cachedAccessToken : await resolveAccessToken();
    const headers = {
      "Content-Type": "application/json"
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const payload = buildPayload(eventName, cleanPage);

    if (!keepalive) inFlight = true;
    try {
      const res = await fetch("/api/device-activity", {
        method: "POST",
        headers,
        credentials: "same-origin",
        keepalive: Boolean(keepalive),
        body: JSON.stringify(payload)
      });

      if (res.status === 404 && !keepalive) {
        const okFallback = await fallbackDirectRpc(eventName, cleanPage);
        if (okFallback) {
          lastSentAt = Date.now();
          lastSentPage = cleanPage;
        }
        return okFallback;
      }

      if (res.ok) {
        lastSentAt = Date.now();
        lastSentPage = cleanPage;
        return true;
      }
      return false;
    } catch (_) {
      return false;
    } finally {
      if (!keepalive) inFlight = false;
    }
  }

  function startHeartbeatLoop() {
    if (heartbeatTimerId) return;
    heartbeatTimerId = setInterval(() => {
      if (document.hidden) return;
      sendActivity("heartbeat", { page: currentPage });
    }, HEARTBEAT_INTERVAL_MS);
  }

  function handleVisibilityChange() {
    if (document.hidden) return;
    touchOpenTab();
    if (Date.now() - lastSentAt >= VISIBILITY_MIN_GAP_MS) {
      sendActivity("heartbeat", { page: currentPage });
    }
  }

  function handlePageHide() {
    if (pageDebounceTimerId) {
      clearTimeout(pageDebounceTimerId);
      pageDebounceTimerId = null;
    }
    const otherTabs = releaseOpenTabAndCountOthers();
    if (skipNextOffline || otherTabs > 0) {
      return;
    }
    sendActivity("offline", { keepalive: true, page: currentPage });
  }

  function start({ page = "login" } = {}) {
    currentPage = String(page || "login").trim().toLowerCase();
    skipNextOffline = false;
    bindAuthListener();
    loadUaHighEntropy();
    touchOpenTab();

    if (!started) {
      started = true;
      document.addEventListener("visibilitychange", handleVisibilityChange);
      global.addEventListener("pagehide", handlePageHide);
      startHeartbeatLoop();
    }

    return sendActivity("visit", { page: currentPage });
  }

  function setPage(page) {
    const next = String(page || "").trim().toLowerCase();
    if (!next || next === currentPage) return;
    currentPage = next;

    if (!started) return;
    if (pageDebounceTimerId) {
      clearTimeout(pageDebounceTimerId);
    }
    pageDebounceTimerId = setTimeout(() => {
      pageDebounceTimerId = null;
      if (!document.hidden && currentPage !== lastSentPage) {
        sendActivity("heartbeat", { page: currentPage });
      }
    }, PAGE_SWITCH_DEBOUNCE_MS);
  }

  function pingNow(eventName = "heartbeat") {
    return sendActivity(eventName, { page: currentPage });
  }

  function markNavigatingInternal() {
    skipNextOffline = true;
  }

  async function markOffline({ force = false } = {}) {
    if (!force) {
      const otherTabs = releaseOpenTabAndCountOthers();
      if (otherTabs > 0) return false;
    } else {
      releaseOpenTabAndCountOthers();
    }
    skipNextOffline = true;
    try {
      await Promise.race([
        sendActivity("offline", { keepalive: true, page: currentPage }),
        new Promise((resolve) => setTimeout(resolve, 1200))
      ]);
      return true;
    } catch (_) {
      return false;
    }
  }

  global.PortalDeviceTracker = {
    getDeviceId,
    start,
    setPage,
    pingNow,
    markNavigatingInternal,
    markOffline
  };
})(window);
