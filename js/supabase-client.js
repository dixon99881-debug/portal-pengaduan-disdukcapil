(function (global) {
  "use strict";

  const appConfig = global.__PORTAL_CONFIG__ || {};
  const SUPABASE_URL = String(appConfig.SUPABASE_URL || "").trim();
  const SUPABASE_PUBLISHABLE_KEY = String(appConfig.SUPABASE_PUBLISHABLE_KEY || "").trim();
  const STORAGE_BUCKET = String(appConfig.STORAGE_BUCKET || "pengaduan-attachments").trim();
  const RECAPTCHA_SITE_KEY = String(appConfig.RECAPTCHA_SITE_KEY || "").trim();

  const AUTH_STORAGE_KEY = "portal_pengaduan_sb_auth";
  const PERSIST_MODE_KEY = "portal_pengaduan_auth_persist";

  const ROLE_EMAILS = {
    admin: "admin@pengaduan.disdukcapil.id",
    petugas: "petugas@pengaduan.disdukcapil.id",
    kabid: "kabid@pengaduan.disdukcapil.id",
    sekretaris: "sekretaris@pengaduan.disdukcapil.id",
    kadin: "kadin@pengaduan.disdukcapil.id"
  };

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
      // Ignore storage quota or privacy restrictions
    }
  }

  function safeRemove(store, key) {
    try {
      if (store) store.removeItem(key);
    } catch (_) {
      // Ignore storage restrictions
    }
  }

  function getRememberMode() {
    if (safeGet(global.sessionStorage, PERSIST_MODE_KEY) === "session") {
      return false;
    }
    if (safeGet(global.localStorage, PERSIST_MODE_KEY) === "local") {
      return true;
    }
    // Fallback inference based on where existing token lives
    if (safeGet(global.localStorage, AUTH_STORAGE_KEY)) return true;
    return false;
  }

  function setRememberMode(remember) {
    if (remember) {
      safeSet(global.localStorage, PERSIST_MODE_KEY, "local");
      safeRemove(global.sessionStorage, PERSIST_MODE_KEY);
      safeRemove(global.sessionStorage, AUTH_STORAGE_KEY);
    } else {
      safeSet(global.sessionStorage, PERSIST_MODE_KEY, "session");
      safeRemove(global.localStorage, PERSIST_MODE_KEY);
      safeRemove(global.localStorage, AUTH_STORAGE_KEY);
    }
  }

  function clearPersistMode() {
    safeRemove(global.localStorage, PERSIST_MODE_KEY);
    safeRemove(global.sessionStorage, PERSIST_MODE_KEY);
    safeRemove(global.localStorage, AUTH_STORAGE_KEY);
    safeRemove(global.sessionStorage, AUTH_STORAGE_KEY);
  }

  // Adaptive storage so "Tetap masuk di perangkat ini" switches cleanly
  // between localStorage (persistent) and sessionStorage (tab-scoped).
  const adaptiveStorage = {
    getItem(key) {
      const sessionMode = safeGet(global.sessionStorage, PERSIST_MODE_KEY) === "session";
      if (sessionMode) {
        return safeGet(global.sessionStorage, key);
      }
      const fromLocal = safeGet(global.localStorage, key);
      if (fromLocal !== null) return fromLocal;
      return safeGet(global.sessionStorage, key);
    },
    setItem(key, value) {
      if (getRememberMode()) {
        safeSet(global.localStorage, key, value);
        safeRemove(global.sessionStorage, key);
      } else {
        safeSet(global.sessionStorage, key, value);
        safeRemove(global.localStorage, key);
      }
    },
    removeItem(key) {
      safeRemove(global.localStorage, key);
      safeRemove(global.sessionStorage, key);
    }
  };

  let client = null;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    console.error(
      "Konfigurasi Supabase belum tersedia. Jalankan 'npm run build' secara lokal atau atur SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di Vercel Environment Variables."
    );
  } else if (global.supabase && typeof global.supabase.createClient === "function") {
    client = global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        storage: adaptiveStorage,
        storageKey: AUTH_STORAGE_KEY,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false
      }
    });
  }

  function getRoleEmail(roleKey) {
    const key = String(roleKey || "").trim().toLowerCase();
    return ROLE_EMAILS[key] || "";
  }

  global.PortalSupabase = {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    STORAGE_BUCKET,
    RECAPTCHA_SITE_KEY,
    AUTH_STORAGE_KEY,
    ROLE_EMAILS,
    client,
    isReady() {
      return Boolean(client);
    },
    getRoleEmail,
    getRememberMode,
    setRememberMode,
    clearPersistMode
  };
})(window);
