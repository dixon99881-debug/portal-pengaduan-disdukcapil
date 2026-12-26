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
  let cachedUaData = null;
  let uaDataPromise = null;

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

    const payload = buildPayload(eventName, cleanPage);

    if (!keepalive) inFlight = true;
    try {
      const res = await fetch("/api/device-activity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        keepalive: Boolean(keepalive),
        body: JSON.stringify(payload)
      });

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
