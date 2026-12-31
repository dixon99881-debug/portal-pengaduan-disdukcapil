import crypto from "node:crypto";
import {
  getServerLoginGuardStatus,
  mapCitizenInteractionRow,
  mapCitizenRow,
  mapComplaintRow,
  mapDeviceActivityRow,
  mapNotificationEmailRow,
  mapRoleRow,
  mapUserAccountRow,
  recordDeviceActivity,
  recordServerFailedLogin,
  resetServerLoginGuard
} from "./db.mjs";
import { getEmailProviderConfig, sendNotificationEmails } from "./mailer.mjs";
import {
  EPHEMERAL_SESSION_TTL_MS,
  LOGIN_GUARD_CONFIG,
  REMEMBER_SESSION_TTL_MS,
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionSetCookieHeader,
  createLocalCaptcha,
  createRateLimiter,
  createSessionToken,
  decryptStoredPassword,
  encryptStoredPassword,
  getClientIp,
  hashPassword,
  hashSessionToken,
  isSameOriginRequest,
  isSecureRequest,
  loadOrCreateVaultKey,
  parseCookies,
  verifyLocalCaptcha,
  verifyPassword
} from "./security.mjs";
import {
  deleteAttachmentFiles,
  normalizeStoragePath,
  readAttachmentFile,
  saveAttachmentFile
} from "./storage.mjs";

const BASE_JSON_HEADERS = Object.freeze({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff"
});

const ROLE_META = Object.freeze({
  admin: { key: "admin", badge: "Admin", handlerTitle: "Administrator" },
  petugas: { key: "petugas", badge: "Petugas Loket", handlerTitle: "Petugas Loket" },
  kabid: { key: "kabid", badge: "Kabid", handlerTitle: "Kabid" },
  sekretaris: { key: "sekretaris", badge: "Sekretaris Dinas", handlerTitle: "Sekretaris Dinas" },
  kadin: { key: "kadin", badge: "Kepala Dinas", handlerTitle: "Kepala Dinas" }
});

const UNIT_META = Object.freeze({
  admin: {
    key: "admin",
    label: "Admin",
    handlerTitle: "Administrator",
    desc: "Menerima notifikasi permintaan bantuan Lupa Akun dari halaman masuk"
  },
  kabid: {
    key: "kabid",
    label: "Kabid",
    handlerTitle: "Kabid",
    desc: "Penanganan layanan Adminduk (Dafduk, Capil & PIAK)"
  },
  sekretaris: {
    key: "sekretaris",
    label: "Sekretaris Dinas",
    handlerTitle: "Sekretaris Dinas",
    desc: "Koordinasi kualitas pelayanan, antrean & eskalasi"
  },
  kadin: {
    key: "kadin",
    label: "Kepala Dinas",
    handlerTitle: "Kepala Dinas",
    desc: "Keputusan akhir & penyelesaian eskalasi Disdukcapil"
  }
});

const EVENT_COPY = Object.freeze({
  new_ticket: {
    badge: "TIKET BARU MASUK",
    badgeColor: "#2563eb",
    badgeBg: "#eff6ff",
    subjectPrefix: "Tiket Pengaduan Baru",
    headline: "Ada tiket pengaduan baru yang diarahkan ke unit Anda."
  },
  escalation: {
    badge: "ESKALASI TIKET",
    badgeColor: "#b45309",
    badgeBg: "#fffbeb",
    subjectPrefix: "Eskalasi Tiket Pengaduan",
    headline: "Sebuah tiket pengaduan telah dieskalasi ke unit Anda untuk tindak lanjut."
  },
  sanggah: {
    badge: "SANGGAHAN MASUK",
    badgeColor: "#dc2626",
    badgeBg: "#fef2f2",
    subjectPrefix: "Sanggahan Tiket Masuk",
    headline: "Pelapor mengajukan sanggahan yang diarahkan ke unit Anda untuk ditinjau ulang."
  },
  sanggah_escalation: {
    badge: "ESKALASI SANGGAHAN",
    badgeColor: "#dc2626",
    badgeBg: "#fef2f2",
    subjectPrefix: "Eskalasi Sanggahan Tiket",
    headline: "Sanggahan tiket telah dieskalasi ke unit Anda untuk keputusan lanjutan."
  }
});

const ALLOWED_EVENTS = new Set(["visit", "heartbeat", "offline"]);
const ALLOWED_PAGES = new Set([
  "login",
  "overview",
  "statistics",
  "complaints",
  "create",
  "presence",
  "users",
  "citizens",
  "notifications",
  "devices"
]);
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUP_ROLES = new Set(["petugas", "kabid", "sekretaris", "kadin"]);
const ROLE_ACCOUNT_LIMITS = Object.freeze({
  kabid: 3,
  sekretaris: 1,
  kadin: 1
});
const USERNAME_ALLOWED_RE = /^[\p{L}\p{N}\s.,'_-]+$/u;

const INTERACTION_STAFF_ROLES = Object.freeze({
  kasi: "Kepala Seksi (Kasi)",
  bawahan_kabid: "Bawahan Kabid / Staf Bidang",
  subkoordinator: "Subkoordinator / Fungsional",
  operator_layanan: "Operator SIAK / Layanan Teknis",
  petugas_loket: "Petugas Loket / Front Office",
  staf_sekretariat: "Staf Sekretariat / Tata Usaha",
  sekretaris: "Sekretaris Dinas",
  kadin: "Kepala Dinas",
  lainnya: "Pegawai / Pihak Lainnya"
});

const INTERACTION_SOURCES = new Set([
  "create_ticket",
  "process_ticket",
  "drawer_add",
  "citizen_profile",
  "manual"
]);

function normalizeInteractionEntry(raw, fallbackSource = "manual") {
  if (!raw || typeof raw !== "object") {
    return { ok: false, message: "Format data pihak terkait tidak valid." };
  }
  const staffName = cleanText(raw.staffName ?? raw.staff_name ?? "", 80);
  if (staffName.length < 2) {
    return { ok: false, message: "Nama pegawai / pihak terkait minimal 2 karakter." };
  }
  const roleKeyRaw = cleanText(raw.staffRole ?? raw.staff_role ?? "lainnya", 40).toLowerCase();
  const staffRole = INTERACTION_STAFF_ROLES[roleKeyRaw] ? roleKeyRaw : "lainnya";
  const staffRoleLabel = INTERACTION_STAFF_ROLES[staffRole];
  const unitDetail = cleanText(raw.unitDetail ?? raw.unit_detail ?? "", 80);
  const interactionDate = cleanText(raw.interactionDate ?? raw.interaction_date ?? "", 32);
  const notes = cleanMultiline(raw.notes ?? "", 500);
  const sourceRaw = cleanText(raw.source ?? fallbackSource, 32).toLowerCase();
  const source = INTERACTION_SOURCES.has(sourceRaw) ? sourceRaw : fallbackSource;

  return {
    ok: true,
    value: {
      staffName,
      staffRole,
      staffRoleLabel,
      unitDetail,
      interactionDate,
      notes,
      source
    }
  };
}

function formatInteractionSummaryLine(item) {
  const unitPart = item.unitDetail ? ` · ${item.unitDetail}` : "";
  const datePart = item.interactionDate ? ` [${item.interactionDate}]` : "";
  const notePart = item.notes ? ` — ${item.notes}` : "";
  return `${item.staffName} (${item.staffRoleLabel}${unitPart})${datePart}${notePart}`;
}

const captchaRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 40 });
const signupRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 20 });
const forgotAccountRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxRequests: 6 });
const deviceRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 120 });

function validateAccountUsername(raw) {
  const cleaned = cleanText(raw, 60);
  if (!cleaned) {
    return { ok: false, message: "Nama (username) wajib diisi." };
  }
  if (cleaned.length < 2) {
    return { ok: false, message: "Nama (username) minimal 2 karakter." };
  }
  if (cleaned.length > 60) {
    return { ok: false, message: "Nama (username) maksimal 60 karakter." };
  }
  if (!USERNAME_ALLOWED_RE.test(cleaned)) {
    return {
      ok: false,
      message: "Nama hanya boleh berisi huruf, angka, spasi, titik, koma, tanda hubung (-), atau apostrof."
    };
  }
  return {
    ok: true,
    username: cleaned,
    usernameKey: cleaned.toLowerCase()
  };
}

const MIN_ACCOUNT_PASSWORD_LENGTH = 4;

function validateAccountPassword(value) {
  if (typeof value !== "string" || value.length === 0 || value.trim().length === 0) {
    return { ok: false, message: "Kata sandi wajib diisi." };
  }
  if (value.length < MIN_ACCOUNT_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `Kata sandi minimal ${MIN_ACCOUNT_PASSWORD_LENGTH} karakter.`
    };
  }
  if (value.length > LOGIN_GUARD_CONFIG.maxPasswordLength) {
    return {
      ok: false,
      message: `Kata sandi maksimal ${LOGIN_GUARD_CONFIG.maxPasswordLength} karakter.`
    };
  }
  return { ok: true, password: value };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...BASE_JSON_HEADERS,
      ...extraHeaders
    }
  });
}

function cleanText(value, maxLen = 80) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(value, maxLen = 1000) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeRoleKey(role) {
  const raw = String(role || "").trim().toLowerCase();
  if (raw === "kabid" || /^kabid[_ ]?[123]$/.test(raw)) return "kabid";
  return raw;
}

function isOfficerRole(role) {
  return role === "kabid" || role === "sekretaris" || role === "kadin";
}

function resolveUnitKeyFromHandler(handlerName) {
  const raw = String(handlerName || "").trim().toLowerCase();
  if (raw === "kabid" || raw.startsWith("kabid ") || raw.startsWith("kepala bidang")) return "kabid";
  if (raw === "sekretaris" || raw === "sekdin" || raw === "sekretaris dinas") return "sekretaris";
  if (raw === "kadin" || raw === "kepala dinas") return "kadin";
  return "";
}

function normalizeNik(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 16);
}

function formatDateTime(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  const hh = String(dateObj.getHours()).padStart(2, "0");
  const mm = String(dateObj.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function validatePhone(value) {
  const clean = cleanText(value, 18);
  if (!clean) return { ok: true, value: "" };
  if (!/^\+?[0-9][0-9\s-]*$/.test(clean)) {
    return {
      ok: false,
      message: "Nomor HP hanya boleh berisi angka, spasi, tanda hubung (-), atau awalan (+)."
    };
  }
  const digits = clean.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    return { ok: false, message: "Nomor HP harus terdiri dari 8 hingga 15 digit angka." };
  }
  return { ok: true, value: clean };
}

function isLocalOrPrivateIp(ip) {
  if (!ip) return false;
  if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.")) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

// ==========================================================================
// Device / UA Parser (Preserved from api/device-activity.mjs)
// ==========================================================================
function stripQuotes(value) {
  return String(value || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

function detectAndroidBrand(modelRaw, ua) {
  const combined = `${modelRaw || ""} ${ua || ""}`;
  if (/\bSM-[A-Z0-9]+|\bSamsung\b|\bGalaxy\b/i.test(combined)) return "Samsung";
  if (/\bRedmi\b/i.test(combined)) return "Redmi";
  if (/\bPOCO\b/i.test(combined)) return "POCO";
  if (/\bXiaomi\b|\bMi\s?\d|\b2[1-9]\d{4,}/i.test(combined)) return "Xiaomi";
  if (/\bOPPO\b|\bCPH\d+/i.test(combined)) return "OPPO";
  if (/\bvivo\b|\bV2\d{3}\b/i.test(combined)) return "vivo";
  if (/\brealme\b|\bRMX\d+/i.test(combined)) return "realme";
  if (/\bPixel\b/i.test(combined)) return "Google Pixel";
  if (/\bInfinix\b|\bX6\d{3}/i.test(combined)) return "Infinix";
  if (/\bTECNO\b/i.test(combined)) return "TECNO";
  if (/\bASUS\b|\bROG\b|\bZenFone\b/i.test(combined)) return "ASUS";
  if (/\bHuawei\b|\bHUAWEI\b/i.test(combined)) return "Huawei";
  if (/\bOnePlus\b/i.test(combined)) return "OnePlus";
  if (/\bNokia\b/i.test(combined)) return "Nokia";
  return "";
}

function parseBrowser(ua, clientHintsBrands) {
  const brandsStr = String(clientHintsBrands || "");
  const braveMatch = brandsStr.match(/Brave[";\s/v=]*(\d+)/i);
  if (braveMatch) return { browserName: "Brave", browserVersion: braveMatch[1] || "" };

  const patterns = [
    { name: "Microsoft Edge", re: /\bEdg(?:A|iOS)?\/(\d+)/i },
    { name: "Opera", re: /\b(?:OPR|OPT|OPiOS)\/(\d+)/i },
    { name: "Samsung Internet", re: /\bSamsungBrowser\/(\d+)/i },
    { name: "Vivaldi", re: /\bVivaldi\/(\d+)/i },
    { name: "UC Browser", re: /\bUCBrowser\/(\d+)/i },
    { name: "Yandex Browser", re: /\bYaBrowser\/(\d+)/i },
    { name: "Firefox", re: /\b(?:Firefox|FxiOS)\/(\d+)/i },
    { name: "Chrome", re: /\b(?:Chrome|CriOS)\/(\d+)/i },
    { name: "Safari", re: /\bVersion\/(\d+)(?:\.\d+)?[^\n]*\bSafari\//i }
  ];

  for (const item of patterns) {
    const m = ua.match(item.re);
    if (m) return { browserName: item.name, browserVersion: m[1] || "" };
  }
  if (/\bSafari\//i.test(ua) && !/\bChrome\/|\bChromium\//i.test(ua)) {
    return { browserName: "Safari", browserVersion: "" };
  }
  if (/\bChromium\/(\d+)/i.test(ua)) {
    const m = ua.match(/\bChromium\/(\d+)/i);
    return { browserName: "Chromium", browserVersion: m ? m[1] : "" };
  }
  return { browserName: "Browser Lain", browserVersion: "" };
}

function parseDeviceInfo(request, body) {
  const ua = cleanText(request.headers.get("user-agent"), 512);
  const hintPlatform = stripQuotes(
    body?.uaData?.platform || request.headers.get("sec-ch-ua-platform") || ""
  );
  const hintPlatformVersion = stripQuotes(
    body?.uaData?.platformVersion || request.headers.get("sec-ch-ua-platform-version") || ""
  );
  const hintModel = stripQuotes(
    body?.uaData?.model || request.headers.get("sec-ch-ua-model") || ""
  );
  const hintMobileRaw =
    typeof body?.uaData?.mobile === "boolean"
      ? body.uaData.mobile
      : request.headers.get("sec-ch-ua-mobile") === "?1";
  const hintBrands = Array.isArray(body?.uaData?.brands)
    ? body.uaData.brands.map((b) => `${b?.brand || ""}/${b?.version || ""}`).join(" ")
    : String(request.headers.get("sec-ch-ua") || "");
  const isTouch = Boolean(body?.isTouch);

  const { browserName, browserVersion } = parseBrowser(ua, hintBrands);

  let deviceType = "desktop";
  let osName = "";
  let deviceName = "";

  const isIpad = /\biPad\b/i.test(ua) || (/\bMacintosh\b/i.test(ua) && isTouch);
  const isIphone = /\biPhone\b/i.test(ua);
  const isAndroid = /\bAndroid\b/i.test(ua) || /^Android$/i.test(hintPlatform);
  const isWindows = /\bWindows\b/i.test(ua) || /^Windows$/i.test(hintPlatform);
  const isMac = !isIpad && (/\bMacintosh\b|\bMac OS X\b/i.test(ua) || /^macOS$/i.test(hintPlatform));
  const isChromeOs = /\bCrOS\b/i.test(ua) || /^Chrome\s?OS$/i.test(hintPlatform);
  const isLinux =
    !isAndroid && !isChromeOs && (/\bLinux\b/i.test(ua) || /^Linux$/i.test(hintPlatform));

  if (isIpad) {
    deviceType = "tablet";
    const verMatch = ua.match(/OS (\d+)_(\d+)/i);
    osName = verMatch ? `iPadOS ${verMatch[1]}` : "iPadOS";
    deviceName = "iPad";
  } else if (isIphone) {
    deviceType = "mobile";
    const verMatch = ua.match(/iPhone OS (\d+)_(\d+)/i);
    osName = verMatch ? `iOS ${verMatch[1]}` : "iOS";
    deviceName = "iPhone";
  } else if (isAndroid) {
    const isTablet =
      /\bTablet\b|\bTab\b|\bSM-T|\bSM-X|\bPad\b/i.test(`${hintModel} ${ua}`) ||
      (!hintMobileRaw && !/\bMobile\b/i.test(ua));
    deviceType = isTablet ? "tablet" : "mobile";
    const verMatch = ua.match(/Android\s+(\d+)/i);
    const hintVerMajor = hintPlatformVersion.split(".")[0];
    const major = (verMatch && verMatch[1]) || (/^\d+$/.test(hintVerMajor) ? hintVerMajor : "");
    osName = major ? `Android ${major}` : "Android";
    const brand = detectAndroidBrand(hintModel, ua);
    if (brand) {
      deviceName = isTablet ? `Tablet ${brand}` : `HP ${brand}`;
    } else if (hintModel && hintModel.length <= 32 && !/^K$/i.test(hintModel)) {
      deviceName = cleanText(hintModel, 40);
    } else {
      deviceName = isTablet ? "Tablet Android" : "HP Android";
    }
  } else if (isWindows) {
    deviceType = /\bWindows Phone\b/i.test(ua) ? "mobile" : "desktop";
    const majorWin = Number(String(hintPlatformVersion || "").split(".")[0]);
    if (Number.isFinite(majorWin) && majorWin >= 13) osName = "Windows 11";
    else if (Number.isFinite(majorWin) && majorWin >= 1 && majorWin < 13) osName = "Windows 10";
    else if (/Windows NT 10\.0/i.test(ua)) osName = "Windows 10/11";
    else if (/Windows NT 6\.3/i.test(ua)) osName = "Windows 8.1";
    else if (/Windows NT 6\.1/i.test(ua)) osName = "Windows 7";
    else osName = "Windows";
    deviceName = deviceType === "mobile" ? "Windows Phone" : `PC ${osName}`;
  } else if (isMac) {
    deviceType = "desktop";
    const verMatch = ua.match(/Mac OS X (\d+)[_.](\d+)/i);
    const hintVerMajor = hintPlatformVersion.split(".")[0];
    if (/^\d+$/.test(hintVerMajor) && Number(hintVerMajor) >= 11) osName = `macOS ${hintVerMajor}`;
    else if (verMatch && Number(verMatch[1]) >= 11) osName = `macOS ${verMatch[1]}`;
    else osName = "macOS";
    deviceName = "Mac";
  } else if (isChromeOs) {
    deviceType = "desktop";
    osName = "ChromeOS";
    deviceName = "Chromebook";
  } else if (isLinux) {
    deviceType = "desktop";
    if (/\bUbuntu\b/i.test(ua)) osName = "Ubuntu Linux";
    else if (/\bFedora\b/i.test(ua)) osName = "Fedora Linux";
    else osName = "Linux";
    deviceName = `PC ${osName}`;
  } else {
    deviceType = hintMobileRaw ? "mobile" : "unknown";
    osName = cleanText(hintPlatform, 40) || "Sistem Tidak Dikenal";
    deviceName = hintMobileRaw ? "Perangkat Mobile" : "Perangkat Lain";
  }

  return {
    deviceType,
    deviceName: cleanText(deviceName, 100),
    osName: cleanText(osName, 60),
    browserName: cleanText(browserName, 60),
    browserVersion: cleanText(browserVersion, 24)
  };
}

function sanitizeScreenInfo(raw) {
  const text = cleanText(raw, 32).replace(/x/gi, "×");
  return /^\d{2,5}×\d{2,5}$/.test(text) ? text : "";
}

// ==========================================================================
// Email Templates (Same Professional Copy as Original)
// ==========================================================================
function isLocalOrIpHostname(hostname) {
  const h = String(hostname || "").trim().toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (h.includes(":")) return true;
  return false;
}

function resolvePortalBaseUrl(request) {
  // Only embed clickable URLs in outbound email when an explicit public HTTPS APP_BASE_URL is set.
  // Embedding http://localhost:3000 or http://10.x.x.x:3000 raw IP links triggers Gmail/Outlook spam filters.
  const explicit = String(process.env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
  if (explicit && /^https:\/\//i.test(explicit)) {
    try {
      const parsed = new URL(explicit);
      if (!isLocalOrIpHostname(parsed.hostname)) {
        return explicit;
      }
    } catch (_) {
      return "";
    }
  }
  return "";
}

function buildTicketEmailContent({ complaint, unitMeta, eventType, actionNote, portalUrl }) {
  const copy = EVENT_COPY[eventType] || EVENT_COPY.new_ticket;
  const ticketId = String(complaint.id || "-");
  const pelapor = String(complaint.pelapor || "-");
  const kategori = String(complaint.kategori_label || complaint.kategori || "Layanan Adminduk");
  const waktuLapor = String(complaint.waktu_lapor || complaint.created_at_display || "-");
  const status = String(complaint.status || "Proses");
  const detailRaw = String(complaint.detail || "").trim();
  const detailSnippet =
    detailRaw.length > 600 ? `${detailRaw.slice(0, 597).trimEnd()}...` : detailRaw || "-";
  const noteRaw = String(actionNote || "").trim();
  const noteSnippet = noteRaw.length > 500 ? `${noteRaw.slice(0, 497).trimEnd()}...` : noteRaw;
  const dashboardUrl = portalUrl ? `${portalUrl}/pengaduan.html` : "";

  const subject = `[${ticketId}] ${copy.subjectPrefix} — Unit ${unitMeta.label}`;
  const textLines = [
    "Sistem Pengaduan Disdukcapil Kota Pontianak",
    "",
    `Yth. Unit ${unitMeta.label},`,
    copy.headline,
    "",
    `Nomor Tiket   : ${ticketId}`,
    `Unit Tujuan   : ${unitMeta.label}`,
    `Status Tiket  : ${status}`,
    `Kategori      : ${kategori}`,
    `Pelapor       : ${pelapor}`,
    `Waktu Melapor : ${waktuLapor}`,
    "",
    "Rincian Keluhan:",
    detailSnippet
  ];
  if (noteSnippet) textLines.push("", "Catatan Tambahan:", noteSnippet);
  if (dashboardUrl) {
    textLines.push("", `Buka Portal Pengaduan: ${dashboardUrl}`);
  } else {
    textLines.push("", "Silakan buka Portal Pengaduan melalui browser komputer kantor untuk menindaklanjuti tiket ini.");
  }
  textLines.push(
    "",
    "--",
    "Email ini dikirim secara otomatis karena alamat email Anda terdaftar sebagai penerima notifikasi Portal Pengaduan Disdukcapil Kota Pontianak."
  );

  const html = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"/></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;"><div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;"><div style="padding:18px 24px;background:#0f172a;color:#f8fafc;"><div style="font-size:12px;color:#94a3b8;font-weight:600;">Disdukcapil Kota Pontianak</div><div style="font-size:17px;font-weight:600;margin-top:4px;">Sistem Pengaduan Layanan Adminduk</div></div><div style="padding:24px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:600;color:${copy.badgeColor};background:${copy.badgeBg};">${escapeHtml(copy.subjectPrefix)}</span><h2 style="margin:14px 0 6px;font-size:16px;">Yth. Unit ${escapeHtml(unitMeta.label)}</h2><p style="margin:0 0 16px;font-size:14px;color:#334155;">${escapeHtml(copy.headline)}</p><p style="font-size:14px;line-height:1.6;"><strong>Nomor Tiket:</strong> ${escapeHtml(ticketId)}<br/><strong>Kategori:</strong> ${escapeHtml(kategori)}<br/><strong>Pelapor:</strong> ${escapeHtml(pelapor)}<br/><strong>Status:</strong> ${escapeHtml(status)}<br/><strong>Waktu:</strong> ${escapeHtml(waktuLapor)}</p><div style="margin-top:14px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;white-space:pre-line;">${escapeHtml(detailSnippet)}</div>${noteSnippet ? `<div style="margin-top:12px;padding:12px 14px;background:#f8fafc;border-left:3px solid ${copy.badgeColor};font-size:14px;white-space:pre-line;">${escapeHtml(noteSnippet)}</div>` : ""}<p style="margin:16px 0 0;font-size:13px;color:#475569;">${dashboardUrl ? `Buka Portal Pengaduan: <a href="${escapeHtml(dashboardUrl)}" style="color:#2563eb;">${escapeHtml(dashboardUrl)}</a>` : "Silakan buka Portal Pengaduan melalui browser komputer kantor untuk menindaklanjuti tiket ini."}</p><hr style="margin:20px 0 12px;border:none;border-top:1px solid #e2e8f0;"/><p style="margin:0;font-size:12px;color:#64748b;">Email ini dikirim otomatis karena alamat Anda terdaftar sebagai penerima notifikasi Portal Pengaduan Disdukcapil Kota Pontianak.</p></div></div></body></html>`;

  return { subject, text: textLines.join("\n"), html };
}

function buildTestEmailContent({ recipientRow, unitMeta, portalUrl }) {
  const recipientName = String(recipientRow.recipient_name || "").trim();
  const greetingName = recipientName
    ? `${recipientName} (${unitMeta.label})`
    : `Unit ${unitMeta.label}`;
  const sentAt = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Pontianak",
    dateStyle: "medium",
    timeStyle: "short"
  });
  const dashboardUrl = portalUrl ? `${portalUrl}/pengaduan.html` : "";
  const unitPurpose =
    unitMeta.key === "admin"
      ? "notifikasi permintaan bantuan Lupa Akun (Unit Admin)"
      : `notifikasi tiket pengaduan unit ${unitMeta.label}`;
  const subject = `Konfirmasi Notifikasi Portal Pengaduan — Unit ${unitMeta.label}`;
  const text = [
    "Sistem Pengaduan Disdukcapil Kota Pontianak",
    "",
    `Yth. ${greetingName},`,
    `Alamat email ${recipientRow.email} telah berhasil terhubung dengan ${unitPurpose}.`,
    "",
    `Waktu Pengiriman : ${sentAt} WIB`,
    ...(dashboardUrl
      ? [`Portal Pengaduan : ${dashboardUrl}`]
      : ["Akses Portal     : Melalui browser komputer kantor pada jaringan lokal."]),
    "",
    "--",
    "Email ini dikirim sebagai uji koneksi notifikasi Portal Pengaduan Disdukcapil Kota Pontianak."
  ].join("\n");
  const html = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"/></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;"><div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;"><div style="padding:18px 24px;background:#0f172a;color:#f8fafc;"><div style="font-size:12px;color:#94a3b8;font-weight:600;">Disdukcapil Kota Pontianak</div><div style="font-size:17px;font-weight:600;margin-top:4px;">Sistem Pengaduan Layanan Adminduk</div></div><div style="padding:24px;"><h2 style="margin:0 0 10px;font-size:16px;">Yth. ${escapeHtml(greetingName)}</h2><p style="margin:0 0 14px;font-size:14px;color:#334155;line-height:1.6;">Alamat email <strong>${escapeHtml(recipientRow.email)}</strong> telah berhasil terhubung dengan ${escapeHtml(unitPurpose)}.</p><div style="padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:14px;"><strong>Waktu Pengiriman:</strong> ${escapeHtml(sentAt)} WIB</div><hr style="margin:20px 0 12px;border:none;border-top:1px solid #e2e8f0;"/><p style="margin:0;font-size:12px;color:#64748b;">Email ini dikirim sebagai konfirmasi pendaftaran notifikasi Portal Pengaduan Disdukcapil Kota Pontianak.</p></div></div></body></html>`;
  return { subject, text, html };
}

function buildForgotAccountEmailContent({ requesterName, matchedAccount, portalUrl }) {
  const sentAt = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Pontianak",
    dateStyle: "medium",
    timeStyle: "short"
  });
  const dashboardUrl = portalUrl ? `${portalUrl}/pengaduan.html` : "";
  const matchNoteText = matchedAccount
    ? `Akun cocok ditemukan : ${matchedAccount.username} (Divisi ${matchedAccount.roleLabel} · Status ${matchedAccount.active ? "Aktif" : "Nonaktif"})`
    : "Kecocokan otomatis   : Tidak ditemukan nama persis di daftar akun — silakan periksa di menu Peran & Akun.";

  const matchNoteHtml = matchedAccount
    ? `<strong>${escapeHtml(matchedAccount.username)}</strong> (Divisi ${escapeHtml(matchedAccount.roleLabel)} · Status ${matchedAccount.active ? "Aktif" : "Nonaktif"})`
    : "Tidak ditemukan nama persis di daftar akun — silakan periksa secara manual di menu <strong>Peran &amp; Akun</strong>.";

  const subject = `[Lupa Akun] Permintaan Bantuan — ${requesterName}`;
  const text = [
    "Sistem Pengaduan Disdukcapil Kota Pontianak",
    "",
    "Yth. Administrator,",
    "Ada petugas yang mengajukan permintaan bantuan Lupa Akun dari halaman masuk portal.",
    "",
    `Atas Nama            : ${requesterName}`,
    `Waktu Pengajuan      : ${sentAt} WIB`,
    matchNoteText,
    "",
    "Tindak Lanjut:",
    "Silakan buka menu Peran & Akun pada Portal Pengaduan di komputer kantor, lalu periksa atau perbarui akses akun petugas tersebut.",
    ...(dashboardUrl ? ["", `Buka Portal Pengaduan: ${dashboardUrl}`] : []),
    "",
    "--",
    "Email ini dikirim secara otomatis karena alamat Anda terdaftar sebagai email Administrator Portal Pengaduan Disdukcapil Kota Pontianak."
  ].join("\n");

  const html = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"/></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;"><div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;"><div style="padding:18px 24px;background:#0f172a;color:#f8fafc;"><div style="font-size:12px;color:#94a3b8;font-weight:600;">Disdukcapil Kota Pontianak</div><div style="font-size:17px;font-weight:600;margin-top:4px;">Sistem Pengaduan Layanan Adminduk</div></div><div style="padding:24px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:600;color:#b45309;background:#fffbeb;">Permintaan Bantuan Lupa Akun</span><h2 style="margin:14px 0 6px;font-size:16px;">Yth. Administrator</h2><p style="margin:0 0 16px;font-size:14px;color:#334155;line-height:1.55;">Ada petugas yang mengajukan permintaan bantuan <strong>Lupa Akun</strong> melalui halaman masuk portal.</p><div style="padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:14px;line-height:1.65;"><div><strong>Atas Nama:</strong> ${escapeHtml(requesterName)}</div><div><strong>Waktu Pengajuan:</strong> ${escapeHtml(sentAt)} WIB</div><div><strong>Pencocokan Sistem:</strong> ${matchNoteHtml}</div></div><p style="margin:16px 0 0;font-size:13px;color:#475569;line-height:1.55;">Silakan buka menu <strong>Peran &amp; Akun</strong> pada Portal Pengaduan di komputer kantor, lalu gunakan tombol <strong>Cek Sandi</strong> atau perbarui akses petugas tersebut.${dashboardUrl ? `<br/><a href="${escapeHtml(dashboardUrl)}" style="color:#2563eb;">Buka Portal Pengaduan</a>` : ""}</p><hr style="margin:20px 0 12px;border:none;border-top:1px solid #e2e8f0;"/><p style="margin:0;font-size:12px;color:#64748b;">Email ini dikirim otomatis karena alamat Anda terdaftar pada unit Admin Portal Pengaduan Disdukcapil Kota Pontianak.</p></div></div></body></html>`;

  return { subject, text, html };
}

// ==========================================================================
// Main API Router Factory
// ==========================================================================
export function createApiRouter({ db, config }) {
  const vaultKey = loadOrCreateVaultKey(config.dataDir, process.env.PORTAL_VAULT_KEY || "");

  function resolveSession(request) {
    const cookies = parseCookies(request.headers.get("cookie"));
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (!rawToken) return { ok: false, reason: "none" };

    const tokenHash = hashSessionToken(rawToken);
    const nowIso = new Date().toISOString();
    const sessionRow = db
      .prepare(
        "SELECT token_hash, role, user_id, display_name, remember, created_at, expires_at, last_seen_at FROM sessions WHERE token_hash = ?"
      )
      .get(tokenHash);

    if (!sessionRow) {
      return { ok: false, reason: "none" };
    }

    if (String(sessionRow.expires_at) <= nowIso) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return { ok: false, reason: "expired" };
    }

    const roleKey = normalizeRoleKey(sessionRow.role);
    const roleRow = db
      .prepare("SELECT id, role, active FROM portal_roles WHERE role = ?")
      .get(roleKey);
    if (!roleRow || !ROLE_META[roleKey]) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return { ok: false, reason: "invalid_role" };
    }

    if (roleKey !== "admin" && !roleRow.active) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return { ok: false, reason: "role_inactive" };
    }

    let accountId = sessionRow.user_id ? Number(sessionRow.user_id) : null;
    let displayName = cleanText(sessionRow.display_name, 60);

    if (roleKey !== "admin" && accountId) {
      const accountRow = db
        .prepare("SELECT id, username, active FROM portal_users WHERE id = ? AND role = ?")
        .get(accountId, roleKey);
      if (!accountRow || !accountRow.active) {
        db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
        return { ok: false, reason: "account_inactive" };
      }
      displayName = cleanText(accountRow.username, 60) || displayName;
    }

    const effectiveName = roleKey === "admin" ? ROLE_META.admin.badge : displayName || ROLE_META[roleKey].badge;

    // Lazily refresh last_seen_at at most once per minute
    const lastSeenMs = Date.parse(sessionRow.last_seen_at || "") || 0;
    if (Date.now() - lastSeenMs > 60 * 1000) {
      db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(nowIso, tokenHash);
    }

    return {
      ok: true,
      rawToken,
      tokenHash,
      role: roleKey,
      accountId,
      username: roleKey === "admin" ? "" : displayName,
      displayName: effectiveName,
      remember: Boolean(sessionRow.remember),
      createdAt: sessionRow.created_at,
      expiresAt: sessionRow.expires_at,
      userId: accountId ? `user_${accountId}` : `local_${roleKey}`,
      badge: ROLE_META[roleKey].badge
    };
  }

  function requireAuth(request) {
    const auth = resolveSession(request);
    if (!auth.ok) {
      const status =
        auth.reason === "role_inactive" || auth.reason === "account_inactive" ? 403 : 401;
      const message =
        auth.reason === "account_inactive"
          ? "Akun Anda telah dinonaktifkan oleh Administrator."
          : auth.reason === "role_inactive"
            ? "Akses untuk peran ini telah dinonaktifkan oleh Administrator."
            : "Sesi autentikasi tidak aktif. Silakan masuk kembali.";
      return {
        ok: false,
        response: jsonResponse({ ok: false, reason: auth.reason, message }, status)
      };
    }
    return { ok: true, auth };
  }

  function checkRoleAccountLimit(roleKey, { excludeUserId = null, forAdmin = false } = {}) {
    const limit = ROLE_ACCOUNT_LIMITS[roleKey] ?? null;
    if (limit === null) {
      return { ok: true, limit: null, count: 0 };
    }
    const row = excludeUserId
      ? db
          .prepare("SELECT COUNT(*) AS cnt FROM portal_users WHERE role = ? AND id != ?")
          .get(roleKey, excludeUserId)
      : db.prepare("SELECT COUNT(*) AS cnt FROM portal_users WHERE role = ?").get(roleKey);
    const count = Number(row?.cnt || 0);
    if (count >= limit) {
      const roleLabel = (ROLE_META[roleKey] && ROLE_META[roleKey].badge) || roleKey;
      const suffix = forAdmin
        ? "Hapus atau pindahkan akun yang ada terlebih dahulu."
        : "Hubungi Administrator jika perlu mengganti akun.";
      return {
        ok: false,
        limit,
        count,
        message: `Kuota akun untuk divisi ${roleLabel} sudah penuh (maksimal ${limit} akun). ${suffix}`
      };
    }
    return { ok: true, limit, count };
  }

  async function readJsonBody(request) {
    try {
      const text = await request.text();
      if (!text) return { ok: true, data: {} };
      return { ok: true, data: JSON.parse(text) };
    } catch (_) {
      return { ok: false, data: null };
    }
  }

  return async function handleApiRequest(request) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = (request.method || "GET").toUpperCase();
    const clientIp = getClientIp(request, config.trustProxy);
    const secureCookie = isSecureRequest(request, config.trustProxy);

    // Same-origin CSRF check on all state-changing API calls
    if (method !== "GET" && method !== "HEAD" && !isSameOriginRequest(request)) {
      return jsonResponse(
        { ok: false, reason: "csrf_rejected", message: "Permintaan lintas-origin ditolak." },
        403
      );
    }

    // ----------------------------------------------------------------------
    // 1. Health Check
    // ----------------------------------------------------------------------
    if (pathname === "/api/health" && method === "GET") {
      const counts = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM portal_roles) AS roles,
            (SELECT COUNT(*) FROM complaints) AS complaints,
            (SELECT COUNT(*) FROM citizens) AS citizens`
        )
        .get();
      return jsonResponse({
        ok: true,
        mode: "local-intranet",
        database: "sqlite",
        captchaRequired: config.captchaRequired,
        counts: {
          roles: Number(counts?.roles || 0),
          complaints: Number(counts?.complaints || 0),
          citizens: Number(counts?.citizens || 0)
        },
        serverTime: new Date().toISOString()
      });
    }

    // ----------------------------------------------------------------------
    // 2. Offline SVG CAPTCHA Challenge
    // ----------------------------------------------------------------------
    if (pathname === "/api/captcha" && method === "GET") {
      if (!captchaRateLimiter(clientIp)) {
        return jsonResponse(
          { ok: false, reason: "rate_limited", message: "Terlalu banyak permintaan kode verifikasi." },
          429
        );
      }
      if (!config.captchaRequired) {
        return jsonResponse({ ok: true, enabled: false });
      }
      const challenge = createLocalCaptcha();
      return jsonResponse({
        ok: true,
        enabled: true,
        captchaId: challenge.captchaId,
        svgDataUrl: challenge.svgDataUrl,
        expiresInSeconds: challenge.expiresInSeconds
      });
    }

    // ----------------------------------------------------------------------
    // 3. Server Login Guard Status
    // ----------------------------------------------------------------------
    if (pathname === "/api/login-guard" && method === "GET") {
      return jsonResponse({
        ok: true,
        guard: getServerLoginGuardStatus(db, clientIp)
      });
    }

    // ----------------------------------------------------------------------
    // 3B. Division Account Quota Summary (Safe Aggregate Counts Only)
    // ----------------------------------------------------------------------
    if (pathname === "/api/signup-quotas" && method === "GET") {
      const roleRows = db.prepare("SELECT role, active FROM portal_roles").all();
      const activeMap = new Map();
      roleRows.forEach((r) => activeMap.set(normalizeRoleKey(r.role), Boolean(r.active)));

      const countRows = db
        .prepare("SELECT role, COUNT(*) AS cnt FROM portal_users GROUP BY role")
        .all();
      const countMap = new Map();
      countRows.forEach((r) => countMap.set(normalizeRoleKey(r.role), Number(r.cnt || 0)));

      const roles = ["petugas", "kabid", "sekretaris", "kadin"].map((rk) => {
        const count = countMap.get(rk) || 0;
        const limit = ROLE_ACCOUNT_LIMITS[rk] ?? null;
        const roleActive = activeMap.has(rk) ? activeMap.get(rk) : true;
        return {
          role: rk,
          label: ROLE_META[rk].badge,
          count,
          limit,
          isFull: limit !== null && count >= limit,
          roleActive
        };
      });

      return jsonResponse({ ok: true, roles });
    }

    // ----------------------------------------------------------------------
    // 3C. Forgot Account Notification to Admin Email (Public, Rate-Limited)
    // ----------------------------------------------------------------------
    if (pathname === "/api/forgot-account" && method === "POST") {
      if (!forgotAccountRateLimiter(clientIp)) {
        return jsonResponse(
          {
            ok: false,
            reason: "rate_limited",
            message: "Terlalu banyak permintaan Lupa Akun. Silakan coba lagi beberapa menit lagi."
          },
          429
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse(
          { ok: false, reason: "invalid_request", message: "Permintaan tidak valid." },
          400
        );
      }

      const requesterName = cleanText(parsed.data.name ?? parsed.data.atasNama ?? "", 100);
      if (requesterName.length < 2) {
        return jsonResponse(
          {
            ok: false,
            reason: "invalid_name",
            message: "Mohon isi kolom Atas Nama minimal 2 karakter."
          },
          400
        );
      }

      const adminRecipients = db
        .prepare(
          "SELECT id, email, recipient_name FROM unit_notification_emails WHERE unit_role = 'admin' AND active = 1 ORDER BY id ASC"
        )
        .all();

      if (adminRecipients.length === 0) {
        return jsonResponse(
          {
            ok: false,
            reason: "no_admin_email",
            message:
              "Belum ada email Administrator yang terdaftar dan aktif. Silakan hubungi Administrator kantor secara langsung."
          },
          503
        );
      }

      const providerConfig = getEmailProviderConfig();
      if (!providerConfig.configured) {
        return jsonResponse(
          {
            ok: false,
            reason: "email_not_configured",
            message:
              "Layanan pengiriman email server belum aktif. Silakan hubungi Administrator kantor secara langsung."
          },
          503
        );
      }

      // Check internal account match purely to assist Admin inside the email (never returned to caller)
      const matchedRow = db
        .prepare("SELECT role, username, active FROM portal_users WHERE username_key = ?")
        .get(requesterName.toLowerCase());
      const matchedAccount = matchedRow
        ? {
            role: normalizeRoleKey(matchedRow.role),
            roleLabel:
              (ROLE_META[normalizeRoleKey(matchedRow.role)] &&
                ROLE_META[normalizeRoleKey(matchedRow.role)].badge) ||
              matchedRow.role,
            username: String(matchedRow.username || ""),
            active: Boolean(matchedRow.active)
          }
        : null;

      const portalUrl = resolvePortalBaseUrl(request);
      const msg = buildForgotAccountEmailContent({ requesterName, matchedAccount, portalUrl });
      const result = await sendNotificationEmails(
        adminRecipients.map((r) => ({ email: r.email, name: r.recipient_name })),
        msg
      );

      if (result.sent.length === 0) {
        return jsonResponse(
          {
            ok: false,
            reason: "delivery_failed",
            message:
              "Gagal mengirim notifikasi email ke Administrator. Silakan coba lagi sebentar lagi atau hubungi Administrator secara langsung."
          },
          502
        );
      }

      return jsonResponse({
        ok: true,
        sentCount: result.sent.length,
        message: `Permintaan bantuan lupa akun atas nama "${requesterName}" telah dikirim ke email Administrator.`
      });
    }

    // ----------------------------------------------------------------------
    // 4. Authentication: Sign Up (Name Only), Login, Session, Logout
    // ----------------------------------------------------------------------
    if (pathname === "/api/signup" && method === "POST") {
      if (!signupRateLimiter(clientIp)) {
        return jsonResponse(
          { ok: false, reason: "rate_limited", message: "Terlalu banyak permintaan pendaftaran. Coba lagi sebentar lagi." },
          429
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse(
          { ok: false, reason: "invalid_request", message: "Permintaan pendaftaran tidak valid." },
          400
        );
      }

      const body = parsed.data;
      const roleKey = normalizeRoleKey(body.role);
      if (!SIGNUP_ROLES.has(roleKey)) {
        return jsonResponse(
          {
            ok: false,
            reason: "invalid_role",
            message:
              roleKey === "admin"
                ? "Peran Admin tidak mendukung pendaftaran mandiri."
                : "Pilih divisi/peran yang valid untuk mendaftar."
          },
          400
        );
      }

      const nameCheck = validateAccountUsername(body.username);
      if (!nameCheck.ok) {
        return jsonResponse(
          { ok: false, reason: "invalid_username", message: nameCheck.message },
          400
        );
      }

      const passwordCheck = validateAccountPassword(body.password);
      if (!passwordCheck.ok) {
        return jsonResponse(
          { ok: false, reason: "invalid_password", message: passwordCheck.message },
          400
        );
      }

      if (config.captchaRequired) {
        const captchaCheck = verifyLocalCaptcha(body.captchaId, body.captchaAnswer);
        if (!captchaCheck.ok) {
          return jsonResponse(
            { ok: false, reason: captchaCheck.reason, message: captchaCheck.message },
            400
          );
        }
      }

      const roleRow = db
        .prepare("SELECT id, role, active FROM portal_roles WHERE role = ?")
        .get(roleKey);
      if (!roleRow || !roleRow.active) {
        return jsonResponse(
          {
            ok: false,
            reason: "role_inactive",
            message: `Pendaftaran untuk divisi ${ROLE_META[roleKey].badge} sedang dinonaktifkan oleh Administrator.`
          },
          403
        );
      }

      const existing = db
        .prepare("SELECT id, role, username FROM portal_users WHERE username_key = ?")
        .get(nameCheck.usernameKey);
      if (existing) {
        const existingRoleKey = normalizeRoleKey(existing.role);
        const existingRoleLabel =
          (ROLE_META[existingRoleKey] && ROLE_META[existingRoleKey].badge) || existing.role;
        const message =
          existingRoleKey === roleKey
            ? `Nama "${existing.username}" sudah terdaftar pada divisi ${existingRoleLabel}. Silakan langsung masuk.`
            : `Nama "${existing.username}" sudah terdaftar di divisi ${existingRoleLabel}. Satu akun hanya dapat digunakan untuk satu divisi.`;
        return jsonResponse(
          {
            ok: false,
            reason: "username_exists",
            existingRole: existingRoleKey,
            existingRoleLabel,
            message
          },
          409
        );
      }

      const limitCheck = checkRoleAccountLimit(roleKey, { forAdmin: false });
      if (!limitCheck.ok) {
        return jsonResponse(
          {
            ok: false,
            reason: "role_limit_reached",
            role: roleKey,
            limit: limitCheck.limit,
            currentCount: limitCheck.count,
            message: limitCheck.message
          },
          409
        );
      }

      const nowIso = new Date().toISOString();
      const passwordHash = hashPassword(passwordCheck.password);
      const passwordEnc = encryptStoredPassword(passwordCheck.password, vaultKey);
      const info = db
        .prepare(
          `INSERT INTO portal_users (role, username, username_key, password_hash, password_enc, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(roleKey, nameCheck.username, nameCheck.usernameKey, passwordHash, passwordEnc, nowIso, nowIso);

      const created = db
        .prepare("SELECT id, role, username, password_hash, password_enc, active, created_at, updated_at FROM portal_users WHERE id = ?")
        .get(Number(info.lastInsertRowid));

      return jsonResponse(
        {
          ok: true,
          user: mapUserAccountRow(created),
          roleLabel: ROLE_META[roleKey].badge
        },
        201
      );
    }

    if (pathname === "/api/login" && method === "POST") {
      const guardBefore = getServerLoginGuardStatus(db, clientIp);
      if (guardBefore.isLocked) {
        return jsonResponse(
          {
            ok: false,
            reason: "locked",
            message: "Terlalu banyak percobaan gagal. Akses dikunci sementara.",
            guard: guardBefore
          },
          429
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse(
          { ok: false, reason: "invalid_request", message: "Permintaan login tidak valid." },
          400
        );
      }

      const body = parsed.data || {};
      const roleKey = normalizeRoleKey(body.role);
      const password = typeof body.password === "string" ? body.password : "";
      const remember = Boolean(body.remember);

      if (!ROLE_META[roleKey]) {
        return jsonResponse(
          { ok: false, reason: "invalid_role", message: "Peran yang dipilih tidak valid." },
          400
        );
      }

      // Non-admin roles require a registered username (person's name); Admin stays unchanged
      let userAccount = null;
      if (roleKey !== "admin") {
        const nameCheck = validateAccountUsername(body.username);
        if (!nameCheck.ok) {
          return jsonResponse(
            {
              ok: false,
              reason: "username_required",
              message: nameCheck.message,
              guard: guardBefore
            },
            400
          );
        }

        if (config.captchaRequired) {
          const captchaCheck = verifyLocalCaptcha(body.captchaId, body.captchaAnswer);
          if (!captchaCheck.ok) {
            return jsonResponse(
              {
                ok: false,
                reason: captchaCheck.reason,
                message: captchaCheck.message,
                guard: guardBefore
              },
              400
            );
          }
        }

        userAccount = db
          .prepare(
            "SELECT id, role, username, password_hash, active FROM portal_users WHERE role = ? AND username_key = ?"
          )
          .get(roleKey, nameCheck.usernameKey);

        if (!userAccount) {
          const otherAccount = db
            .prepare("SELECT id, role, username FROM portal_users WHERE username_key = ?")
            .get(nameCheck.usernameKey);
          if (otherAccount) {
            const regRoleKey = normalizeRoleKey(otherAccount.role);
            const regRoleLabel =
              (ROLE_META[regRoleKey] && ROLE_META[regRoleKey].badge) || otherAccount.role;
            return jsonResponse(
              {
                ok: false,
                reason: "wrong_division",
                registeredRole: regRoleKey,
                registeredRoleLabel: regRoleLabel,
                message: `Akun "${otherAccount.username}" terdaftar pada divisi ${regRoleLabel}, bukan ${ROLE_META[roleKey].badge}. Pilih divisi ${regRoleLabel} untuk masuk.`,
                guard: guardBefore
              },
              404
            );
          }
          return jsonResponse(
            {
              ok: false,
              reason: "user_not_found",
              message: `Nama "${nameCheck.username}" belum terdaftar pada divisi ${ROLE_META[roleKey].badge}. Silakan daftar akun terlebih dahulu.`,
              guard: guardBefore
            },
            404
          );
        }

        if (!userAccount.active) {
          return jsonResponse(
            {
              ok: false,
              reason: "account_inactive",
              message: `Akun "${userAccount.username}" sedang dinonaktifkan oleh Administrator.`,
              guard: guardBefore
            },
            403
          );
        }
      } else if (config.captchaRequired) {
        const captchaCheck = verifyLocalCaptcha(body.captchaId, body.captchaAnswer);
        if (!captchaCheck.ok) {
          return jsonResponse(
            {
              ok: false,
              reason: captchaCheck.reason,
              message: captchaCheck.message,
              guard: guardBefore
            },
            400
          );
        }
      }

      if (password.length === 0 || password.length > LOGIN_GUARD_CONFIG.maxPasswordLength) {
        const nextGuard = recordServerFailedLogin(db, clientIp);
        return jsonResponse(
          {
            ok: false,
            reason: nextGuard.isLocked ? "locked" : "invalid_credentials",
            message: "Kata sandi tidak sesuai.",
            guard: nextGuard
          },
          nextGuard.isLocked ? 429 : 401
        );
      }

      const roleRow = db
        .prepare("SELECT id, role, active, password_hash FROM portal_roles WHERE role = ?")
        .get(roleKey);

      // Admin verifies against portal_roles.password_hash; personnel accounts with personal password verify
      // strictly against portal_users.password_hash (legacy accounts without personal hash fall back to role hash).
      const targetPasswordHash =
        roleKey === "admin"
          ? roleRow?.password_hash
          : userAccount && userAccount.password_hash
            ? userAccount.password_hash
            : roleRow?.password_hash;

      if (!roleRow || !targetPasswordHash || !verifyPassword(password, targetPasswordHash)) {
        const nextGuard = recordServerFailedLogin(db, clientIp);
        return jsonResponse(
          {
            ok: false,
            reason: nextGuard.isLocked ? "locked" : "invalid_credentials",
            message: "Kata sandi tidak sesuai.",
            guard: nextGuard
          },
          nextGuard.isLocked ? 429 : 401
        );
      }

      if (roleKey !== "admin" && !roleRow.active) {
        return jsonResponse(
          {
            ok: false,
            reason: "role_inactive",
            message: "Akses untuk peran ini sedang dinonaktifkan oleh Administrator.",
            guard: guardBefore
          },
          403
        );
      }

      resetServerLoginGuard(db, clientIp);

      // Clean up any previous session cookie on this browser before creating a new session
      // so switching accounts without clicking Logout never leaves orphaned "active" sessions.
      const prevCookies = parseCookies(request.headers.get("cookie"));
      const prevRawToken = prevCookies[SESSION_COOKIE_NAME];
      if (prevRawToken) {
        db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashSessionToken(prevRawToken));
      }

      const { rawToken, tokenHash } = createSessionToken();
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const ttlMs = remember ? REMEMBER_SESSION_TTL_MS : EPHEMERAL_SESSION_TTL_MS;
      const expiresIso = new Date(now + ttlMs).toISOString();
      const ua = cleanText(request.headers.get("user-agent"), 256);

      const accountId = userAccount ? Number(userAccount.id) : null;
      const displayName = userAccount ? String(userAccount.username) : ROLE_META[roleKey].badge;

      db.prepare(
        `INSERT INTO sessions (token_hash, role, user_id, display_name, remember, ip_address, user_agent, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        tokenHash,
        roleKey,
        accountId,
        displayName,
        remember ? 1 : 0,
        clientIp,
        ua,
        nowIso,
        expiresIso,
        nowIso
      );

      const sessionObj = {
        role: roleKey,
        name: displayName,
        username: userAccount ? String(userAccount.username) : "",
        roleLabel: ROLE_META[roleKey].badge,
        accountId,
        userId: accountId ? `user_${accountId}` : `local_${roleKey}`,
        loggedInAt: formatDateTime(new Date(now)),
        remember
      };

      return jsonResponse(
        {
          ok: true,
          session: sessionObj,
          guard: getServerLoginGuardStatus(db, clientIp)
        },
        200,
        {
          "Set-Cookie": buildSessionSetCookieHeader(rawToken, { remember, secure: secureCookie })
        }
      );
    }

    if (pathname === "/api/session" && method === "GET") {
      const auth = resolveSession(request);
      if (!auth.ok) {
        const extra =
          auth.reason === "role_inactive" ||
          auth.reason === "account_inactive" ||
          auth.reason === "expired"
            ? { "Set-Cookie": buildClearSessionCookieHeader({ secure: secureCookie }) }
            : {};
        return jsonResponse({ ok: false, reason: auth.reason, session: null }, 200, extra);
      }
      const extraHeaders = {};
      // Sliding renewal for "Tetap masuk di perangkat ini": if >24h has elapsed since login/renewal,
      // silently extend server expires_at and refresh persistent cookie for another 30 days.
      if (auth.remember && auth.rawToken) {
        const expiresMs = Date.parse(auth.expiresAt || "") || 0;
        const renewThresholdMs = REMEMBER_SESSION_TTL_MS - 24 * 60 * 60 * 1000;
        if (expiresMs - Date.now() < renewThresholdMs) {
          const nextExpiresIso = new Date(Date.now() + REMEMBER_SESSION_TTL_MS).toISOString();
          db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(
            nextExpiresIso,
            auth.tokenHash
          );
          extraHeaders["Set-Cookie"] = buildSessionSetCookieHeader(auth.rawToken, {
            remember: true,
            secure: secureCookie
          });
        }
      }

      return jsonResponse(
        {
          ok: true,
          reason: "ok",
          session: {
            role: auth.role,
            name: auth.displayName,
            username: auth.username,
            roleLabel: auth.badge,
            accountId: auth.accountId,
            userId: auth.userId,
            loggedInAt: formatDateTime(new Date(auth.createdAt || Date.now())),
            remember: auth.remember
          }
        },
        200,
        extraHeaders
      );
    }

    if (pathname === "/api/logout" && method === "POST") {
      const cookies = parseCookies(request.headers.get("cookie"));
      const rawToken = cookies[SESSION_COOKIE_NAME];
      if (rawToken) {
        db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashSessionToken(rawToken));
      }
      return jsonResponse(
        { ok: true },
        200,
        { "Set-Cookie": buildClearSessionCookieHeader({ secure: secureCookie }) }
      );
    }

    // ----------------------------------------------------------------------
    // 4B. Account Active / Inactive Presence Status (Read-Only, ALL Roles)
    // ----------------------------------------------------------------------
    if (pathname === "/api/account-status" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;

      const nowIso = new Date().toISOString();
      // Remove genuinely expired sessions so counts always reflect live logins
      db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(nowIso);

      const roleRows = db.prepare("SELECT role, active FROM portal_roles").all();
      const roleActiveMap = new Map();
      roleRows.forEach((r) => {
        roleActiveMap.set(normalizeRoleKey(r.role), Boolean(r.active));
      });

      const ROLE_ORDER = {
        petugas: 1,
        kabid: 2,
        sekretaris: 3,
        kadin: 4,
        admin: 5
      };

      const adminStats = db
        .prepare(
          `SELECT
            COUNT(*) AS active_sessions,
            MAX(last_seen_at) AS last_seen_at,
            MIN(created_at) AS logged_in_at
           FROM sessions
           WHERE role = 'admin' AND expires_at > ?`
        )
        .get(nowIso);

      const adminSessionCount = Number(adminStats?.active_sessions || 0);
      const items = [
        {
          key: "admin",
          account_id: null,
          role: "admin",
          role_label: ROLE_META.admin.badge,
          username: ROLE_META.admin.badge,
          is_online: adminSessionCount > 0,
          active_sessions: adminSessionCount,
          last_seen_at: adminSessionCount > 0 ? String(adminStats?.last_seen_at || "") : "",
          logged_in_at: adminSessionCount > 0 ? String(adminStats?.logged_in_at || "") : "",
          account_enabled: true,
          division_enabled: true,
          is_current_user: check.auth.role === "admin"
        }
      ];

      const userRows = db
        .prepare(
          `SELECT
            u.id,
            u.role,
            u.username,
            u.active,
            (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions,
            (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS last_seen_at,
            (SELECT MIN(s.created_at) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS logged_in_at
           FROM portal_users u`
        )
        .all(nowIso, nowIso, nowIso);

      for (const row of userRows) {
        const roleKey = normalizeRoleKey(row.role);
        if (!ROLE_META[roleKey]) continue;
        const activeSessions = Number(row.active_sessions || 0);
        const divisionEnabled = roleActiveMap.has(roleKey) ? roleActiveMap.get(roleKey) : true;
        const accountEnabled = Boolean(row.active) && divisionEnabled;
        const numericId = Number(row.id);

        items.push({
          key: `user_${numericId}`,
          account_id: numericId,
          role: roleKey,
          role_label: ROLE_META[roleKey].badge,
          username: String(row.username || "").trim(),
          is_online: activeSessions > 0,
          active_sessions: activeSessions,
          last_seen_at: activeSessions > 0 ? String(row.last_seen_at || "") : "",
          logged_in_at: activeSessions > 0 ? String(row.logged_in_at || "") : "",
          account_enabled: accountEnabled,
          division_enabled: divisionEnabled,
          is_current_user: check.auth.role !== "admin" && check.auth.accountId === numericId
        });
      }

      items.sort((a, b) => {
        if (a.is_online !== b.is_online) return a.is_online ? -1 : 1;
        if (a.is_online && a.is_current_user !== b.is_current_user) {
          return a.is_current_user ? -1 : 1;
        }
        if (a.is_online && b.is_online) {
          const aMs = Date.parse(a.last_seen_at || "") || 0;
          const bMs = Date.parse(b.last_seen_at || "") || 0;
          if (aMs !== bMs) return bMs - aMs;
        }
        const roleDiff = (ROLE_ORDER[a.role] || 99) - (ROLE_ORDER[b.role] || 99);
        if (roleDiff !== 0) return roleDiff;
        return a.username.localeCompare(b.username, "id-ID", { sensitivity: "base" });
      });

      const byRoleKeys = ["petugas", "kabid", "sekretaris", "kadin", "admin"];
      const byRole = byRoleKeys.map((roleKey) => {
        const list = items.filter((it) => it.role === roleKey);
        const online = list.filter((it) => it.is_online).length;
        return {
          role: roleKey,
          role_label: ROLE_META[roleKey].badge,
          total: list.length,
          online,
          offline: list.length - online
        };
      });

      const onlineCount = items.filter((it) => it.is_online).length;
      const totalSessions = items.reduce((sum, it) => sum + it.active_sessions, 0);

      return jsonResponse({
        ok: true,
        serverTime: nowIso,
        summary: {
          total: items.length,
          online: onlineCount,
          offline: items.length - onlineCount,
          totalSessions,
          byRole
        },
        data: items
      });
    }

    // ----------------------------------------------------------------------
    // 5. Device Activity (POST is guest-friendly; GET/DELETE/prune Admin-only)
    // ----------------------------------------------------------------------
    if (pathname === "/api/device-activity" && method === "POST") {
      if (!deviceRateLimiter(clientIp)) {
        return jsonResponse(
          { ok: false, reason: "rate_limited", message: "Terlalu banyak pembaruan aktivitas." },
          429
        );
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse({ ok: false, reason: "invalid_json" }, 400);
      }
      const body = parsed.data;
      const deviceId = cleanText(body.deviceId, 64);
      if (!DEVICE_ID_RE.test(deviceId)) {
        return jsonResponse({ ok: false, reason: "invalid_device_id" }, 400);
      }

      const rawEvent = cleanText(body.event, 24).toLowerCase();
      const event = ALLOWED_EVENTS.has(rawEvent) ? rawEvent : "heartbeat";
      const rawPage = cleanText(body.page, 32).toLowerCase();
      const page = ALLOWED_PAGES.has(rawPage) ? rawPage : "login";

      // Derive role & actor STRICTLY from verified server session cookie (never trust client!)
      const sessionAuth = resolveSession(request);
      const effectiveRole = sessionAuth.ok ? sessionAuth.role : "guest";
      const effectiveActor =
        sessionAuth.ok && sessionAuth.role !== "admin" ? sessionAuth.username || "" : "";

      const info = parseDeviceInfo(request, body);
      const locationLabel =
        clientIp === "127.0.0.1"
          ? "Komputer Host (Lokal)"
          : isLocalOrPrivateIp(clientIp)
            ? "Jaringan Lokal (LAN)"
            : "";

      const result = recordDeviceActivity(db, {
        deviceId,
        event,
        role: effectiveRole,
        actor: effectiveActor,
        page,
        deviceType: info.deviceType,
        deviceName: info.deviceName,
        osName: info.osName,
        browserName: info.browserName,
        browserVersion: info.browserVersion,
        screenInfo: sanitizeScreenInfo(body.screen),
        timezone: cleanText(body.timezone, 64),
        language: cleanText(body.language, 24),
        ipAddress: clientIp,
        locationLabel
      });

      return jsonResponse({ ok: true, serverTime: result.server_time });
    }

    if (pathname === "/api/device-activity" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse({ ok: false, reason: "forbidden", message: "Khusus Administrator." }, 403);
      }
      const limitParam = Number.parseInt(url.searchParams.get("limit") || "200", 10);
      const safeLimit = Math.max(1, Math.min(500, Number.isFinite(limitParam) ? limitParam : 200));
      const rows = db
        .prepare("SELECT * FROM device_activity ORDER BY last_seen_at DESC LIMIT ?")
        .all(safeLimit);
      return jsonResponse({ ok: true, data: rows.map(mapDeviceActivityRow) });
    }

    if (pathname === "/api/device-activity/prune" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse({ ok: false, reason: "forbidden", message: "Khusus Administrator." }, 403);
      }
      const parsed = await readJsonBody(request);
      const rawDays = Number(parsed.data?.olderThanDays || 30);
      const days = Math.max(1, Math.min(365, Number.isFinite(rawDays) ? rawDays : 30));
      const cutoffIso = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const info = db
        .prepare("DELETE FROM device_activity WHERE last_seen_at < ?")
        .run(cutoffIso);
      return jsonResponse({ ok: true, removed: Number(info.changes || 0) });
    }

    if (pathname.startsWith("/api/device-activity/") && method === "DELETE") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse({ ok: false, reason: "forbidden", message: "Khusus Administrator." }, 403);
      }
      const deviceId = decodeURIComponent(pathname.slice("/api/device-activity/".length)).trim();
      if (!deviceId) {
        return jsonResponse({ ok: false, reason: "invalid_device_id" }, 400);
      }
      db.prepare("DELETE FROM device_activity WHERE device_id = ?").run(deviceId);
      return jsonResponse({ ok: true });
    }

    // ----------------------------------------------------------------------
    // 6. Roles Management
    // ----------------------------------------------------------------------
    if (pathname === "/api/roles" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const rows = db
        .prepare("SELECT id, role, active FROM portal_roles ORDER BY id ASC")
        .all();
      return jsonResponse({ ok: true, data: rows.map(mapRoleRow) });
    }

    if (pathname.startsWith("/api/roles/") && method === "PATCH") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat mengubah status peran." },
          403
        );
      }
      const targetRole = normalizeRoleKey(decodeURIComponent(pathname.slice("/api/roles/".length)));
      if (!ROLE_META[targetRole] || targetRole === "admin") {
        return jsonResponse(
          { ok: false, reason: "invalid_role", message: "Peran Admin tidak dapat dinonaktifkan." },
          400
        );
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResponse({ ok: false, reason: "invalid_json" }, 400);
      const nextActive = Boolean(parsed.data?.active);
      const nowIso = new Date().toISOString();

      db.prepare("UPDATE portal_roles SET active = ?, updated_at = ? WHERE role = ?").run(
        nextActive ? 1 : 0,
        nowIso,
        targetRole
      );

      // Immediately revoke all active sessions for the deactivated role
      if (!nextActive) {
        db.prepare("DELETE FROM sessions WHERE role = ?").run(targetRole);
      }

      const updated = db
        .prepare("SELECT id, role, active FROM portal_roles WHERE role = ?")
        .get(targetRole);
      return jsonResponse({ ok: true, data: mapRoleRow(updated) });
    }

    // ----------------------------------------------------------------------
    // 6B. Personnel Accounts Management (Admin-only Full CRUD & Session Control)
    // ----------------------------------------------------------------------
    const fetchUserAccountWithSessionStats = (accountId) => {
      const nowIso = new Date().toISOString();
      return db
        .prepare(
          `SELECT
            u.id, u.role, u.username, u.password_hash, u.password_enc, u.active, u.created_at, u.updated_at,
            (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions,
            (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS last_seen_at
           FROM portal_users u
           WHERE u.id = ?`
        )
        .get(nowIso, nowIso, accountId);
    };

    if (pathname === "/api/users" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat melihat daftar akun." },
          403
        );
      }
      const nowIso = new Date().toISOString();
      const rows = db
        .prepare(
          `SELECT
            u.id, u.role, u.username, u.password_hash, u.password_enc, u.active, u.created_at, u.updated_at,
            (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions,
            (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS last_seen_at
           FROM portal_users u
           ORDER BY u.created_at DESC, u.id DESC`
        )
        .all(nowIso, nowIso);
      return jsonResponse({ ok: true, data: rows.map(mapUserAccountRow) });
    }

    if (pathname === "/api/users" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat menambah akun." },
          403
        );
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) return jsonResponse({ ok: false, reason: "invalid_json" }, 400);

      const roleKey = normalizeRoleKey(parsed.data.role);
      if (!SIGNUP_ROLES.has(roleKey)) {
        return jsonResponse(
          { ok: false, reason: "invalid_role", message: "Pilih divisi yang valid (bukan Admin)." },
          400
        );
      }
      const nameCheck = validateAccountUsername(parsed.data.username);
      if (!nameCheck.ok) {
        return jsonResponse(
          { ok: false, reason: "invalid_username", message: nameCheck.message },
          400
        );
      }
      const passwordCheck = validateAccountPassword(parsed.data.password);
      if (!passwordCheck.ok) {
        return jsonResponse(
          { ok: false, reason: "invalid_password", message: passwordCheck.message },
          400
        );
      }
      const existing = db
        .prepare("SELECT id, role, username FROM portal_users WHERE username_key = ?")
        .get(nameCheck.usernameKey);
      if (existing) {
        const existingRoleKey = normalizeRoleKey(existing.role);
        const existingRoleLabel =
          (ROLE_META[existingRoleKey] && ROLE_META[existingRoleKey].badge) || existing.role;
        const message =
          existingRoleKey === roleKey
            ? `Nama "${existing.username}" sudah terdaftar pada divisi ${existingRoleLabel}.`
            : `Nama "${existing.username}" sudah terdaftar pada divisi ${existingRoleLabel}. Satu akun hanya dapat digunakan untuk satu divisi.`;
        return jsonResponse(
          {
            ok: false,
            reason: "username_exists",
            existingRole: existingRoleKey,
            message
          },
          409
        );
      }

      const limitCheck = checkRoleAccountLimit(roleKey, { forAdmin: true });
      if (!limitCheck.ok) {
        return jsonResponse(
          {
            ok: false,
            reason: "role_limit_reached",
            role: roleKey,
            limit: limitCheck.limit,
            currentCount: limitCheck.count,
            message: limitCheck.message
          },
          409
        );
      }

      const nowIso = new Date().toISOString();
      const passwordHash = hashPassword(passwordCheck.password);
      const passwordEnc = encryptStoredPassword(passwordCheck.password, vaultKey);
      const info = db
        .prepare(
          `INSERT INTO portal_users (role, username, username_key, password_hash, password_enc, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(roleKey, nameCheck.username, nameCheck.usernameKey, passwordHash, passwordEnc, nowIso, nowIso);
      const created = fetchUserAccountWithSessionStats(Number(info.lastInsertRowid));
      return jsonResponse({ ok: true, data: mapUserAccountRow(created) }, 201);
    }

    if (pathname.startsWith("/api/users/") && pathname.endsWith("/password") && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat mengecek kata sandi akun." },
          403
        );
      }
      const idStr = decodeURIComponent(
        pathname.slice("/api/users/".length, -"/password".length)
      ).trim();
      if (!/^\d+$/.test(idStr)) {
        return jsonResponse({ ok: false, message: "ID akun tidak valid." }, 400);
      }
      const numericId = Number.parseInt(idStr, 10);
      if (!Number.isFinite(numericId) || numericId <= 0) {
        return jsonResponse({ ok: false, message: "ID akun tidak valid." }, 400);
      }
      const existing = db
        .prepare("SELECT id, role, username, password_enc FROM portal_users WHERE id = ?")
        .get(numericId);
      if (!existing) {
        return jsonResponse({ ok: false, reason: "not_found", message: "Akun tidak ditemukan." }, 404);
      }
      if (existing.password_enc) {
        const dec = decryptStoredPassword(existing.password_enc, vaultKey);
        if (dec.ok) {
          return jsonResponse({
            ok: true,
            id: Number(existing.id),
            role: normalizeRoleKey(existing.role),
            username: String(existing.username || ""),
            available: true,
            password: dec.password
          });
        }
      }
      return jsonResponse({
        ok: true,
        id: Number(existing.id),
        role: normalizeRoleKey(existing.role),
        username: String(existing.username || ""),
        available: false,
        password: "",
        message:
          "Kata sandi akun ini dibuat sebelum fitur cek kata sandi aktif. Atur ulang kata sandi di bawah agar dapat dilihat kembali."
      });
    }

    if (pathname.startsWith("/api/users/") && pathname.endsWith("/logout") && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat mengeluarkan sesi akun." },
          403
        );
      }
      const idStr = decodeURIComponent(
        pathname.slice("/api/users/".length, -"/logout".length)
      ).trim();
      if (!/^\d+$/.test(idStr)) {
        return jsonResponse({ ok: false, message: "ID akun tidak valid." }, 400);
      }
      const numericId = Number.parseInt(idStr, 10);
      if (!Number.isFinite(numericId) || numericId <= 0) {
        return jsonResponse({ ok: false, message: "ID akun tidak valid." }, 400);
      }
      const existing = db.prepare("SELECT id, username FROM portal_users WHERE id = ?").get(numericId);
      if (!existing) {
        return jsonResponse({ ok: false, reason: "not_found", message: "Akun tidak ditemukan." }, 404);
      }
      const info = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(numericId);
      const updated = fetchUserAccountWithSessionStats(numericId);
      return jsonResponse({
        ok: true,
        revokedCount: Number(info.changes || 0),
        data: mapUserAccountRow(updated)
      });
    }

    if (pathname.startsWith("/api/users/") && (method === "PATCH" || method === "DELETE")) {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat mengelola akun." },
          403
        );
      }
      const idStr = decodeURIComponent(pathname.slice("/api/users/".length)).trim();
      if (!/^\d+$/.test(idStr)) {
        return jsonResponse({ ok: false, message: "ID akun tidak valid." }, 400);
      }
      const numericId = Number.parseInt(idStr, 10);
      if (!Number.isFinite(numericId) || numericId <= 0) {
        return jsonResponse({ ok: false, message: "ID akun tidak valid." }, 400);
      }
      const existing = db
        .prepare("SELECT id, role, username, username_key, password_hash, password_enc, active FROM portal_users WHERE id = ?")
        .get(numericId);
      if (!existing) {
        return jsonResponse({ ok: false, reason: "not_found", message: "Akun tidak ditemukan." }, 404);
      }

      if (method === "DELETE") {
        const revInfo = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(numericId);
        db.prepare("DELETE FROM portal_users WHERE id = ?").run(numericId);
        return jsonResponse({ ok: true, revokedCount: Number(revInfo.changes || 0) });
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) return jsonResponse({ ok: false, reason: "invalid_json" }, 400);

      const nowIso = new Date().toISOString();
      const nextActive =
        parsed.data.active !== undefined ? Boolean(parsed.data.active) : Boolean(existing.active);
      let nextRole = existing.role;
      let nextUsername = existing.username;
      let nextUsernameKey = existing.username_key;
      let nextPasswordHash = String(existing.password_hash || "");
      let nextPasswordEnc = String(existing.password_enc || "");
      let passwordChanged = false;

      if (parsed.data.role !== undefined) {
        const candidateRole = normalizeRoleKey(parsed.data.role);
        if (!SIGNUP_ROLES.has(candidateRole)) {
          return jsonResponse(
            {
              ok: false,
              reason: "invalid_role",
              message: "Divisi tujuan tidak valid (peran Admin tidak dapat diatur dari daftar personel)."
            },
            400
          );
        }
        nextRole = candidateRole;
      }

      if (parsed.data.username !== undefined) {
        const nameCheck = validateAccountUsername(parsed.data.username);
        if (!nameCheck.ok) {
          return jsonResponse(
            { ok: false, reason: "invalid_username", message: nameCheck.message },
            400
          );
        }
        nextUsername = nameCheck.username;
        nextUsernameKey = nameCheck.usernameKey;
      }

      if (parsed.data.password !== undefined && String(parsed.data.password) !== "") {
        const passwordCheck = validateAccountPassword(parsed.data.password);
        if (!passwordCheck.ok) {
          return jsonResponse(
            { ok: false, reason: "invalid_password", message: passwordCheck.message },
            400
          );
        }
        nextPasswordHash = hashPassword(passwordCheck.password);
        nextPasswordEnc = encryptStoredPassword(passwordCheck.password, vaultKey);
        passwordChanged = true;
      }

      // Enforce global 1 username = 1 division uniqueness (excluding this account itself)
      const conflict = db
        .prepare("SELECT id, role, username FROM portal_users WHERE username_key = ? AND id != ?")
        .get(nextUsernameKey, numericId);
      if (conflict) {
        const conflictRoleKey = normalizeRoleKey(conflict.role);
        const conflictRoleLabel =
          (ROLE_META[conflictRoleKey] && ROLE_META[conflictRoleKey].badge) || conflict.role;
        const message =
          conflictRoleKey === nextRole
            ? `Nama "${conflict.username}" sudah terdaftar pada divisi ${conflictRoleLabel}.`
            : `Nama "${conflict.username}" sudah digunakan pada divisi ${conflictRoleLabel}. Satu akun hanya dapat digunakan untuk satu divisi.`;
        return jsonResponse(
          {
            ok: false,
            reason: "username_exists",
            existingRole: conflictRoleKey,
            message
          },
          409
        );
      }

      if (nextRole !== existing.role) {
        const limitCheck = checkRoleAccountLimit(nextRole, {
          excludeUserId: numericId,
          forAdmin: true
        });
        if (!limitCheck.ok) {
          return jsonResponse(
            {
              ok: false,
              reason: "role_limit_reached",
              role: nextRole,
              limit: limitCheck.limit,
              currentCount: limitCheck.count,
              message: limitCheck.message
            },
            409
          );
        }
      }

      db.prepare(
        "UPDATE portal_users SET role = ?, username = ?, username_key = ?, password_hash = ?, password_enc = ?, active = ?, updated_at = ? WHERE id = ?"
      ).run(
        nextRole,
        nextUsername,
        nextUsernameKey,
        nextPasswordHash,
        nextPasswordEnc,
        nextActive ? 1 : 0,
        nowIso,
        numericId
      );

      const roleChanged = nextRole !== existing.role;
      let sessionsRevoked = 0;
      if (!nextActive || roleChanged || passwordChanged) {
        // Immediately revoke active sessions whenever deactivated, moved to another division, or password reset
        const rev = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(numericId);
        sessionsRevoked = Number(rev.changes || 0);
      } else if (nextUsername !== existing.username) {
        db.prepare("UPDATE sessions SET display_name = ? WHERE user_id = ?").run(nextUsername, numericId);
      }

      const updated = fetchUserAccountWithSessionStats(numericId);
      return jsonResponse({
        ok: true,
        roleChanged,
        passwordChanged,
        sessionsRevoked,
        data: mapUserAccountRow(updated)
      });
    }

    // ----------------------------------------------------------------------
    // 7. Citizens Registry
    // ----------------------------------------------------------------------
    if (pathname === "/api/citizens" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const rows = db
        .prepare("SELECT nik, nama, no_hp FROM citizens ORDER BY created_at ASC")
        .all();
      return jsonResponse({ ok: true, data: rows.map(mapCitizenRow) });
    }

    if (pathname.startsWith("/api/citizens/") && method === "PUT") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin" && check.auth.role !== "petugas") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Anda tidak memiliki izin mengubah data masyarakat." },
          403
        );
      }

      const nik = normalizeNik(decodeURIComponent(pathname.slice("/api/citizens/".length)));
      if (nik.length !== 16) {
        return jsonResponse(
          { ok: false, reason: "invalid_nik", message: "NIK harus terdiri dari 16 digit angka." },
          400
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResponse({ ok: false, reason: "invalid_json" }, 400);

      const nama = cleanText(parsed.data?.nama, 100);
      if (nama.length < 2) {
        return jsonResponse(
          { ok: false, reason: "invalid_name", message: "Nama pelapor minimal 2 karakter." },
          400
        );
      }
      const phoneCheck = validatePhone(parsed.data?.no_hp ?? parsed.data?.noHp ?? "");
      if (!phoneCheck.ok) {
        return jsonResponse({ ok: false, reason: "invalid_phone", message: phoneCheck.message }, 400);
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO citizens (nik, nama, no_hp, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(nik) DO UPDATE SET
           nama = excluded.nama,
           no_hp = excluded.no_hp,
           updated_at = excluded.updated_at`
      ).run(nik, nama, phoneCheck.value, nowIso, nowIso);

      const saved = db.prepare("SELECT nik, nama, no_hp FROM citizens WHERE nik = ?").get(nik);
      return jsonResponse({ ok: true, data: mapCitizenRow(saved) });
    }

    if (pathname.startsWith("/api/citizens/") && method === "DELETE") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat menghapus data masyarakat." },
          403
        );
      }
      const nik = normalizeNik(decodeURIComponent(pathname.slice("/api/citizens/".length)));
      if (nik.length !== 16) {
        return jsonResponse({ ok: false, reason: "invalid_nik" }, 400);
      }
      db.prepare("DELETE FROM citizen_interactions WHERE nik = ? AND complaint_id = ''").run(nik);
      db.prepare("DELETE FROM citizens WHERE nik = ?").run(nik);
      return jsonResponse({ ok: true });
    }

    // ----------------------------------------------------------------------
    // 8. Complaints (Tiket Pengaduan)
    // ----------------------------------------------------------------------
    if (pathname === "/api/complaints/next-id" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const year = new Date().getFullYear();
      const prefix = `TK-${year}-`;
      const rows = db.prepare("SELECT id FROM complaints WHERE id LIKE ?").all(`${prefix}%`);
      let maxSeq = 0;
      for (const r of rows) {
        const m = String(r.id || "").match(/(\d+)$/);
        if (m) {
          const n = Number.parseInt(m[1], 10);
          if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
        }
      }
      return jsonResponse({
        ok: true,
        nextId: `${prefix}${String(maxSeq + 1).padStart(3, "0")}`
      });
    }

    if (pathname === "/api/complaints" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const rows = db
        .prepare("SELECT * FROM complaints ORDER BY created_at DESC, id DESC")
        .all();
      return jsonResponse({ ok: true, data: rows.map(mapComplaintRow) });
    }

    if (pathname === "/api/complaints" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "petugas" && check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Petugas Loket atau Admin yang dapat membuat tiket pengaduan." },
          403
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse({ ok: false, reason: "invalid_json" }, 400);
      }
      const b = parsed.data;
      const id = cleanText(b.id, 40);
      const nik = normalizeNik(b.nik);
      const pelapor = cleanText(b.pelapor, 100);
      const phoneCheck = validatePhone(b.kontak || "");
      const detail = cleanMultiline(b.detail, 1000);

      if (!id) return jsonResponse({ ok: false, message: "Nomor tiket wajib diisi." }, 400);
      if (nik.length !== 16) {
        return jsonResponse({ ok: false, message: "NIK pelapor wajib terdiri dari 16 digit angka." }, 400);
      }
      if (pelapor.length < 2) {
        return jsonResponse({ ok: false, message: "Nama pelapor minimal 2 karakter." }, 400);
      }
      if (!phoneCheck.ok) return jsonResponse({ ok: false, message: phoneCheck.message }, 400);
      if (detail.length < 5) {
        return jsonResponse({ ok: false, message: "Rincian keluhan minimal 5 karakter." }, 400);
      }

      const nowIso = new Date().toISOString();
      const createdAtDisplay = cleanText(b.created_at_display || b.waktu_lapor || formatDateTime(), 40);
      const waktuLapor = cleanText(b.waktu_lapor || createdAtDisplay, 40);

      const rawInteractions = Array.isArray(b.interactions) ? b.interactions.slice(0, 15) : [];
      const validatedInteractions = [];
      for (const rawItem of rawInteractions) {
        const checkedItem = normalizeInteractionEntry(rawItem, "create_ticket");
        if (!checkedItem.ok) {
          return jsonResponse({ ok: false, message: checkedItem.message }, 400);
        }
        validatedInteractions.push(checkedItem.value);
      }

      try {
        db.prepare(
          `INSERT INTO complaints (
            id, nik, pelapor, kontak, waktu_lapor, kategori, kategori_label,
            tujuan_awal, posisi_saat_ini, status, detail, created_at_display,
            attachments_json, sanggahan_json, opened_by_json, logs_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          nik,
          pelapor,
          phoneCheck.value,
          waktuLapor,
          cleanText(b.kategori || "lainnya", 60),
          cleanText(b.kategori_label || "", 120),
          cleanText(b.tujuan_awal || "Kabid", 60),
          cleanText(b.posisi_saat_ini || "Kabid", 60),
          cleanText(b.status || "Proses", 30),
          detail,
          createdAtDisplay,
          JSON.stringify(Array.isArray(b.attachments) ? b.attachments : []),
          JSON.stringify(Array.isArray(b.sanggahan) ? b.sanggahan : []),
          JSON.stringify(b.opened_by && typeof b.opened_by === "object" ? b.opened_by : {}),
          JSON.stringify(Array.isArray(b.logs) ? b.logs : []),
          nowIso,
          nowIso
        );
      } catch (err) {
        if (/UNIQUE constraint/i.test(String(err?.message || ""))) {
          return jsonResponse(
            { ok: false, reason: "duplicate_ticket", message: `Nomor tiket ${id} sudah terdaftar.` },
            409
          );
        }
        throw err;
      }

      const savedInteractions = [];
      if (validatedInteractions.length > 0) {
        const insertInteractionStmt = db.prepare(
          `INSERT INTO citizen_interactions (
            id, nik, complaint_id, staff_name, staff_role, staff_role_label,
            unit_detail, interaction_date, notes, source,
            recorded_by, recorded_role, recorded_user_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const item of validatedInteractions) {
          const intId = `int_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
          insertInteractionStmt.run(
            intId,
            nik,
            id,
            item.staffName,
            item.staffRole,
            item.staffRoleLabel,
            item.unitDetail,
            item.interactionDate,
            item.notes,
            "create_ticket",
            check.auth.displayName,
            check.auth.badge,
            check.auth.userId,
            nowIso
          );
          const row = db.prepare("SELECT * FROM citizen_interactions WHERE id = ?").get(intId);
          if (row) savedInteractions.push(mapCitizenInteractionRow(row));
        }
      }

      const created = db.prepare("SELECT * FROM complaints WHERE id = ?").get(id);
      return jsonResponse({ ok: true, data: mapComplaintRow(created), interactions: savedInteractions }, 201);
    }

    if (pathname.startsWith("/api/complaints/") && method === "PUT") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;

      const id = decodeURIComponent(pathname.slice("/api/complaints/".length)).trim();
      const existing = db.prepare("SELECT * FROM complaints WHERE id = ?").get(id);
      if (!existing) {
        return jsonResponse({ ok: false, reason: "not_found", message: "Tiket tidak ditemukan." }, 404);
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse({ ok: false, reason: "invalid_json" }, 400);
      }
      const b = parsed.data;
      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE complaints SET
          nik = ?,
          pelapor = ?,
          kontak = ?,
          waktu_lapor = ?,
          kategori = ?,
          kategori_label = ?,
          tujuan_awal = ?,
          posisi_saat_ini = ?,
          status = ?,
          detail = ?,
          created_at_display = ?,
          attachments_json = ?,
          sanggahan_json = ?,
          opened_by_json = ?,
          logs_json = ?,
          updated_at = ?
         WHERE id = ?`
      ).run(
        normalizeNik(b.nik || existing.nik),
        cleanText(b.pelapor || existing.pelapor, 100),
        cleanText(b.kontak ?? existing.kontak, 18),
        cleanText(b.waktu_lapor || existing.waktu_lapor, 40),
        cleanText(b.kategori || existing.kategori, 60),
        cleanText(b.kategori_label ?? existing.kategori_label, 120),
        cleanText(b.tujuan_awal || existing.tujuan_awal, 60),
        cleanText(b.posisi_saat_ini || existing.posisi_saat_ini, 60),
        cleanText(b.status || existing.status, 30),
        cleanMultiline(b.detail || existing.detail, 1000),
        cleanText(b.created_at_display || existing.created_at_display, 40),
        JSON.stringify(Array.isArray(b.attachments) ? b.attachments : []),
        JSON.stringify(Array.isArray(b.sanggahan) ? b.sanggahan : []),
        JSON.stringify(b.opened_by && typeof b.opened_by === "object" ? b.opened_by : {}),
        JSON.stringify(Array.isArray(b.logs) ? b.logs : []),
        nowIso,
        id
      );

      const updated = db.prepare("SELECT * FROM complaints WHERE id = ?").get(id);
      return jsonResponse({ ok: true, data: mapComplaintRow(updated) });
    }

    if (pathname.startsWith("/api/complaints/") && method === "DELETE") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Hanya Administrator yang dapat menghapus tiket pengaduan." },
          403
        );
      }
      const id = decodeURIComponent(pathname.slice("/api/complaints/".length)).trim();
      const attRows = db
        .prepare("SELECT storage_path FROM complaint_attachments WHERE complaint_id = ?")
        .all(id);
      db.prepare("DELETE FROM complaint_attachments WHERE complaint_id = ?").run(id);
      db.prepare("DELETE FROM citizen_interactions WHERE complaint_id = ?").run(id);
      db.prepare("DELETE FROM complaints WHERE id = ?").run(id);

      const paths = attRows.map((r) => r.storage_path).filter(Boolean);
      if (paths.length > 0) {
        deleteAttachmentFiles(config.attachmentsDir, paths);
      }

      return jsonResponse({ ok: true });
    }

    // ----------------------------------------------------------------------
    // 8B. Citizen Contact / Interaction Records (Selain Kabid: Kasi, Staf, dll.)
    // ----------------------------------------------------------------------
    if (pathname === "/api/interactions" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;

      const nikFilter = normalizeNik(url.searchParams.get("nik") || "");
      const cidFilter = cleanText(url.searchParams.get("complaintId") || "", 40);

      let rows;
      if (nikFilter.length === 16 && cidFilter) {
        rows = db
          .prepare(
            "SELECT * FROM citizen_interactions WHERE nik = ? AND complaint_id = ? ORDER BY created_at DESC, id DESC"
          )
          .all(nikFilter, cidFilter);
      } else if (nikFilter.length === 16) {
        rows = db
          .prepare(
            "SELECT * FROM citizen_interactions WHERE nik = ? ORDER BY created_at DESC, id DESC"
          )
          .all(nikFilter);
      } else if (cidFilter) {
        rows = db
          .prepare(
            "SELECT * FROM citizen_interactions WHERE complaint_id = ? ORDER BY created_at DESC, id DESC"
          )
          .all(cidFilter);
      } else {
        rows = db
          .prepare("SELECT * FROM citizen_interactions ORDER BY created_at DESC, id DESC")
          .all();
      }
      return jsonResponse({ ok: true, data: rows.map(mapCitizenInteractionRow) });
    }

    if (pathname === "/api/interactions" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse({ ok: false, reason: "invalid_json", message: "Payload tidak valid." }, 400);
      }

      const b = parsed.data;
      const complaintId = cleanText(b.complaintId ?? b.complaint_id ?? "", 40);
      let complaintRow = null;
      if (complaintId) {
        complaintRow = db.prepare("SELECT * FROM complaints WHERE id = ?").get(complaintId);
        if (!complaintRow) {
          return jsonResponse(
            { ok: false, reason: "ticket_not_found", message: "Tiket pengaduan tidak ditemukan." },
            404
          );
        }
      }

      const nik = normalizeNik(b.nik || (complaintRow ? complaintRow.nik : ""));
      if (nik.length !== 16) {
        return jsonResponse(
          { ok: false, reason: "invalid_nik", message: "NIK masyarakat wajib terdiri dari 16 digit angka." },
          400
        );
      }
      if (complaintRow && normalizeNik(complaintRow.nik) !== nik) {
        return jsonResponse(
          { ok: false, reason: "nik_mismatch", message: "NIK tidak sesuai dengan pemilik tiket." },
          400
        );
      }

      const fallbackSource = cleanText(b.source || (complaintId ? "drawer_add" : "citizen_profile"), 32);
      const rawItems = Array.isArray(b.items) ? b.items.slice(0, 15) : [b];
      if (rawItems.length === 0) {
        return jsonResponse(
          { ok: false, reason: "empty_items", message: "Minimal satu data pihak terkait wajib diisi." },
          400
        );
      }

      const validatedItems = [];
      for (const rawItem of rawItems) {
        const checked = normalizeInteractionEntry(rawItem, fallbackSource);
        if (!checked.ok) {
          return jsonResponse({ ok: false, reason: "invalid_interaction", message: checked.message }, 400);
        }
        validatedItems.push(checked.value);
      }

      const nowIso = new Date().toISOString();
      const insertStmt = db.prepare(
        `INSERT INTO citizen_interactions (
          id, nik, complaint_id, staff_name, staff_role, staff_role_label,
          unit_detail, interaction_date, notes, source,
          recorded_by, recorded_role, recorded_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const saved = [];
      for (const item of validatedItems) {
        const intId = `int_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
        insertStmt.run(
          intId,
          nik,
          complaintId,
          item.staffName,
          item.staffRole,
          item.staffRoleLabel,
          item.unitDetail,
          item.interactionDate,
          item.notes,
          item.source,
          check.auth.displayName,
          check.auth.badge,
          check.auth.userId,
          nowIso
        );
        const row = db.prepare("SELECT * FROM citizen_interactions WHERE id = ?").get(intId);
        if (row) saved.push(mapCitizenInteractionRow(row));
      }

      let updatedComplaint = null;
      if (complaintRow && b.appendTicketLog === true) {
        let logs = [];
        try {
          const parsedLogs = JSON.parse(String(complaintRow.logs_json || "[]"));
          if (Array.isArray(parsedLogs)) logs = parsedLogs;
        } catch (_) {
          logs = [];
        }
        const summaryText = validatedItems.map(formatInteractionSummaryLine).join("; ");
        logs.push({
          type: "kontak",
          time: formatDateTime(),
          role: check.auth.badge,
          actor: check.auth.displayName,
          action: "Pencatatan Pihak yang Pernah Berurusan",
          note: `Tercatat interaksi masyarakat dengan: ${summaryText}`
        });
        db.prepare("UPDATE complaints SET logs_json = ?, updated_at = ? WHERE id = ?").run(
          JSON.stringify(logs),
          nowIso,
          complaintId
        );
        const freshComplaint = db.prepare("SELECT * FROM complaints WHERE id = ?").get(complaintId);
        updatedComplaint = mapComplaintRow(freshComplaint);
      }

      return jsonResponse(
        {
          ok: true,
          data: saved.length === 1 ? saved[0] : saved,
          items: saved,
          complaint: updatedComplaint
        },
        201
      );
    }

    if (pathname.startsWith("/api/interactions/") && method === "DELETE") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;

      const id = cleanText(decodeURIComponent(pathname.slice("/api/interactions/".length)), 80);
      if (!id) {
        return jsonResponse({ ok: false, message: "ID record interaksi tidak valid." }, 400);
      }

      const existing = db.prepare("SELECT * FROM citizen_interactions WHERE id = ?").get(id);
      if (!existing) {
        return jsonResponse(
          { ok: false, reason: "not_found", message: "Record pihak terkait tidak ditemukan." },
          404
        );
      }

      const isOwner =
        Boolean(existing.recorded_user_id) && existing.recorded_user_id === check.auth.userId;
      if (check.auth.role !== "admin" && !isOwner) {
        return jsonResponse(
          {
            ok: false,
            reason: "forbidden",
            message: "Hanya Administrator atau pencatat asli yang dapat menghapus record ini."
          },
          403
        );
      }

      db.prepare("DELETE FROM citizen_interactions WHERE id = ?").run(id);
      return jsonResponse({ ok: true, id });
    }

    // ----------------------------------------------------------------------
    // 9. Private Local Attachment Storage
    // ----------------------------------------------------------------------
    if (pathname === "/api/attachments/upload" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "petugas" && check.auth.role !== "admin") {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Anda tidak memiliki izin mengunggah lampiran." },
          403
        );
      }

      const id = cleanText(url.searchParams.get("id") || request.headers.get("x-attachment-id"), 80);
      const ticketId = cleanText(
        url.searchParams.get("ticketId") || request.headers.get("x-ticket-id"),
        80
      );
      const scope = cleanText(
        url.searchParams.get("scope") || request.headers.get("x-attachment-scope"),
        24
      );
      const ext = cleanText(
        url.searchParams.get("ext") || request.headers.get("x-attachment-ext"),
        12
      ).toLowerCase();

      const buffer = Buffer.from(await request.arrayBuffer());
      try {
        const saved = saveAttachmentFile(config.attachmentsDir, {
          scope,
          ticketId,
          id,
          ext,
          buffer
        });
        return jsonResponse({ ok: true, ...saved }, 201);
      } catch (err) {
        return jsonResponse(
          { ok: false, reason: "upload_rejected", message: err?.message || "Gagal menyimpan lampiran." },
          400
        );
      }
    }

    if (pathname === "/api/attachments/register" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "petugas" && check.auth.role !== "admin") {
        return jsonResponse({ ok: false, reason: "forbidden" }, 403);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok || !Array.isArray(parsed.data?.rows)) {
        return jsonResponse({ ok: false, reason: "invalid_request" }, 400);
      }

      const stmt = db.prepare(
        `INSERT OR REPLACE INTO complaint_attachments (
          id, complaint_id, scope, storage_bucket, storage_path,
          original_name, safe_name, ext, mime_type, category,
          original_size, file_size, width, height, sanitized,
          sha256, uploaded_at_display, uploaded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const row of parsed.data.rows) {
        if (!row || !row.id || !row.storage_path) continue;
        const cleanPath = normalizeStoragePath(row.storage_path);
        if (!cleanPath) continue;
        stmt.run(
          String(row.id),
          String(row.complaint_id || ""),
          row.scope === "sanggah" ? "sanggah" : "complaint",
          "local-attachments",
          cleanPath,
          cleanText(row.original_name || row.safe_name || "lampiran", 200),
          cleanText(row.safe_name || row.original_name || "lampiran", 200),
          cleanText(row.ext || "jpg", 12).toLowerCase(),
          cleanText(row.mime_type || "application/octet-stream", 120),
          row.category === "image" ? "image" : "document",
          Number(row.original_size) || Number(row.file_size) || 0,
          Number(row.file_size) || 1,
          Number.isFinite(Number(row.width)) ? Number(row.width) : null,
          Number.isFinite(Number(row.height)) ? Number(row.height) : null,
          row.sanitized ? 1 : 0,
          row.sha256 ? String(row.sha256).slice(0, 128) : null,
          cleanText(row.uploaded_at_display || "", 40),
          check.auth.userId
        );
      }

      return jsonResponse({ ok: true });
    }

    if (pathname === "/api/attachments/delete-paths" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      if (check.auth.role !== "admin" && check.auth.role !== "petugas") {
        return jsonResponse({ ok: false, reason: "forbidden" }, 403);
      }
      const parsed = await readJsonBody(request);
      const paths = Array.isArray(parsed.data?.paths) ? parsed.data.paths : [];
      const deleted = deleteAttachmentFiles(config.attachmentsDir, paths);
      return jsonResponse({ ok: true, deleted });
    }

    if (pathname.startsWith("/api/attachments/") && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const attId = decodeURIComponent(pathname.slice("/api/attachments/".length)).trim();

      const row = db
        .prepare("SELECT storage_path, mime_type, original_name FROM complaint_attachments WHERE id = ?")
        .get(attId);

      const hintPath = url.searchParams.get("path") || "";
      const storagePath = (row && row.storage_path) || normalizeStoragePath(hintPath);
      if (!storagePath) {
        return jsonResponse({ ok: false, reason: "not_found", message: "Lampiran tidak ditemukan." }, 404);
      }

      const fileBuffer = readAttachmentFile(config.attachmentsDir, storagePath);
      if (!fileBuffer) {
        return jsonResponse(
          { ok: false, reason: "not_found", message: "File biner lampiran tidak ditemukan di server lokal." },
          404
        );
      }

      const downloadName = cleanText(row?.original_name || "lampiran", 120).replace(/["\\]/g, "_");
      const contentType = String(row?.mime_type || "application/octet-stream");
      return new Response(fileBuffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${downloadName}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store"
        }
      });
    }

    // ----------------------------------------------------------------------
    // 10. Unit Notification Emails (1 Email = Strictly 1 Unit)
    // ----------------------------------------------------------------------
    if (pathname === "/api/notification-emails" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const rows = db
        .prepare(
          "SELECT id, unit_role, email, recipient_name, active, created_at, updated_at FROM unit_notification_emails ORDER BY created_at DESC, id DESC"
        )
        .all();
      return jsonResponse({ ok: true, data: rows.map(mapNotificationEmailRow) });
    }

    if (pathname === "/api/notification-emails/lookup" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
      if (!email) return jsonResponse({ ok: true, data: null });
      const row = db
        .prepare(
          "SELECT id, unit_role, email, recipient_name, active, created_at, updated_at FROM unit_notification_emails WHERE email = ?"
        )
        .get(email);
      return jsonResponse({ ok: true, data: mapNotificationEmailRow(row) });
    }

    if (pathname === "/api/notification-emails" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) return jsonResponse({ ok: false, reason: "invalid_json" }, 400);

      const unitRole = normalizeRoleKey(parsed.data.unitRole || parsed.data.unit_role);
      const unitMeta = UNIT_META[unitRole];
      if (!unitMeta) {
        return jsonResponse({ ok: false, message: "Unit tujuan notifikasi tidak valid." }, 400);
      }

      if (check.auth.role !== "admin" && check.auth.role !== unitRole) {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Anda hanya dapat mendaftarkan email pada unit Anda." },
          403
        );
      }

      const cleanEmail = String(parsed.data.email || "").trim().toLowerCase();
      if (cleanEmail.length < 5 || cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail)) {
        return jsonResponse({ ok: false, message: "Format alamat email tidak valid." }, 400);
      }
      const recipientName = cleanText(parsed.data.recipientName || parsed.data.recipient_name || "", 120);

      const existingOwner = db
        .prepare("SELECT id, unit_role, email FROM unit_notification_emails WHERE email = ?")
        .get(cleanEmail);
      if (existingOwner) {
        const ownerMeta = UNIT_META[existingOwner.unit_role];
        const ownerLabel = ownerMeta ? ownerMeta.label : existingOwner.unit_role;
        const isSameUnit = existingOwner.unit_role === unitRole;
        return jsonResponse(
          {
            ok: false,
            code: "EMAIL_ALREADY_REGISTERED",
            ownerUnitRole: existingOwner.unit_role,
            ownerUnitLabel: ownerLabel,
            isSameUnit,
            message: isSameUnit
              ? `Email ${cleanEmail} sudah terdaftar pada unit ${ownerLabel}.`
              : `Email ${cleanEmail} sudah terdaftar di unit ${ownerLabel}. Satu email hanya boleh didaftarkan untuk satu unit saja.`
          },
          409
        );
      }

      const nowIso = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO unit_notification_emails (unit_role, email, recipient_name, active, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`
        )
        .run(unitRole, cleanEmail, recipientName, nowIso, nowIso);

      const created = db
        .prepare(
          "SELECT id, unit_role, email, recipient_name, active, created_at, updated_at FROM unit_notification_emails WHERE id = ?"
        )
        .get(Number(info.lastInsertRowid));
      return jsonResponse({ ok: true, data: mapNotificationEmailRow(created) }, 201);
    }

    if (pathname.startsWith("/api/notification-emails/") && (method === "PATCH" || method === "DELETE")) {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const numericId = Number.parseInt(
        decodeURIComponent(pathname.slice("/api/notification-emails/".length)),
        10
      );
      if (!Number.isFinite(numericId) || numericId <= 0) {
        return jsonResponse({ ok: false, message: "ID email notifikasi tidak valid." }, 400);
      }
      const existing = db
        .prepare("SELECT * FROM unit_notification_emails WHERE id = ?")
        .get(numericId);
      if (!existing) {
        return jsonResponse({ ok: false, reason: "not_found", message: "Data email tidak ditemukan." }, 404);
      }
      if (check.auth.role !== "admin" && check.auth.role !== existing.unit_role) {
        return jsonResponse(
          { ok: false, reason: "forbidden", message: "Anda tidak memiliki izin mengubah email unit lain." },
          403
        );
      }

      if (method === "DELETE") {
        db.prepare("DELETE FROM unit_notification_emails WHERE id = ?").run(numericId);
        return jsonResponse({ ok: true });
      }

      const parsed = await readJsonBody(request);
      const nextActive = Boolean(parsed.data?.active);
      const nowIso = new Date().toISOString();
      db.prepare("UPDATE unit_notification_emails SET active = ?, updated_at = ? WHERE id = ?").run(
        nextActive ? 1 : 0,
        nowIso,
        numericId
      );
      const updated = db
        .prepare(
          "SELECT id, unit_role, email, recipient_name, active, created_at, updated_at FROM unit_notification_emails WHERE id = ?"
        )
        .get(numericId);
      return jsonResponse({ ok: true, data: mapNotificationEmailRow(updated) });
    }

    // ----------------------------------------------------------------------
    // 11. Email Notification Delivery (/api/notify-email)
    // ----------------------------------------------------------------------
    if (pathname === "/api/notify-email" && method === "GET") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;
      const providerConfig = getEmailProviderConfig();
      return jsonResponse({
        ok: true,
        configured: providerConfig.configured,
        localOfflineMode: Boolean(providerConfig.localOfflineMode),
        provider: providerConfig.provider,
        providerLabel: providerConfig.providerLabel,
        fromEmail: providerConfig.fromEmail || "",
        freeDomainRelayWarning: Boolean(providerConfig.freeDomainRelayWarning)
      });
    }

    if (pathname === "/api/notify-email" && method === "POST") {
      const check = requireAuth(request);
      if (!check.ok) return check.response;

      const parsed = await readJsonBody(request);
      if (!parsed.ok || !parsed.data) {
        return jsonResponse({ ok: false, reason: "invalid_request", message: "Payload tidak valid." }, 400);
      }
      const body = parsed.data;
      const mode = String(body.mode || "ticket").trim().toLowerCase();
      const portalUrl = resolvePortalBaseUrl(request);

      if (mode === "test") {
        const emailId = Number.parseInt(String(body.emailId || ""), 10);
        if (!Number.isFinite(emailId) || emailId <= 0) {
          return jsonResponse({ ok: false, reason: "invalid_email_id", message: "ID email tidak valid." }, 400);
        }
        const recipientRow = db
          .prepare("SELECT id, unit_role, email, recipient_name, active FROM unit_notification_emails WHERE id = ?")
          .get(emailId);
        if (!recipientRow) {
          return jsonResponse({ ok: false, reason: "not_found", message: "Data email penerima tidak ditemukan." }, 404);
        }
        if (check.auth.role !== "admin" && check.auth.role !== recipientRow.unit_role) {
          return jsonResponse(
            { ok: false, reason: "forbidden", message: "Anda hanya dapat menguji email pada unit Anda." },
            403
          );
        }
        const unitMeta = UNIT_META[recipientRow.unit_role];
        const providerConfig = getEmailProviderConfig();
        if (!providerConfig.configured) {
          return jsonResponse(
            {
              ok: false,
              reason: "email_not_configured",
              message: providerConfig.localOfflineMode
                ? "Server berjalan dalam Mode Intranet Lokal (EMAIL_ENABLED=false). Aktifkan EMAIL_ENABLED=true dan isi SMTP internal di .env.local jika ingin mengirim email keluar."
                : "Layanan pengirim email server belum dikonfigurasi di .env.local."
            },
            503
          );
        }

        const msg = buildTestEmailContent({ recipientRow, unitMeta, portalUrl });
        const result = await sendNotificationEmails(
          [{ email: recipientRow.email, name: recipientRow.recipient_name }],
          msg
        );
        if (result.sent.length === 0) {
          return jsonResponse(
            {
              ok: false,
              reason: "delivery_failed",
              message: `Gagal mengirim email uji coba: ${result.failed[0]?.error || "Kesalahan koneksi."}`
            },
            502
          );
        }
        return jsonResponse({
          ok: true,
          mode: "test",
          sentCount: result.sent.length,
          recipient: recipientRow.email,
          unitRole: recipientRow.unit_role,
          unitLabel: unitMeta.label,
          providerLabel: result.providerLabel
        });
      }

      if (mode !== "ticket") {
        return jsonResponse({ ok: false, reason: "invalid_mode", message: "Mode notifikasi tidak valid." }, 400);
      }

      const ticketId = cleanText(body.ticketId, 64);
      const eventTypeRaw = cleanText(body.eventType || "new_ticket", 32).toLowerCase();
      const eventType = EVENT_COPY[eventTypeRaw] ? eventTypeRaw : "new_ticket";
      const actionNote = cleanMultiline(body.actionNote || "", 600);

      const complaint = db.prepare("SELECT * FROM complaints WHERE id = ?").get(ticketId);
      if (!complaint) {
        return jsonResponse({ ok: false, reason: "ticket_not_found", message: "Tiket tidak ditemukan." }, 404);
      }

      const targetUnitKey = resolveUnitKeyFromHandler(complaint.posisi_saat_ini);
      const unitMeta = UNIT_META[targetUnitKey];
      if (!unitMeta) {
        return jsonResponse({ ok: false, reason: "invalid_unit", message: "Unit penangan tidak dikenali." }, 400);
      }

      const activeRecipients = db
        .prepare(
          "SELECT id, email, recipient_name FROM unit_notification_emails WHERE unit_role = ? AND active = 1 ORDER BY id ASC"
        )
        .all(targetUnitKey);

      if (activeRecipients.length === 0) {
        return jsonResponse({
          ok: true,
          skipped: true,
          reason: "no_recipients",
          ticketId: complaint.id,
          unitRole: targetUnitKey,
          unitLabel: unitMeta.label,
          sentCount: 0
        });
      }

      const providerConfig = getEmailProviderConfig();
      if (!providerConfig.configured) {
        return jsonResponse({
          ok: true,
          skipped: true,
          reason: providerConfig.localOfflineMode ? "local_offline_mode" : "email_not_configured",
          ticketId: complaint.id,
          unitRole: targetUnitKey,
          unitLabel: unitMeta.label,
          recipientCount: activeRecipients.length,
          sentCount: 0
        });
      }

      const msg = buildTicketEmailContent({ complaint, unitMeta, eventType, actionNote, portalUrl });
      const result = await sendNotificationEmails(
        activeRecipients.map((r) => ({ email: r.email, name: r.recipient_name })),
        msg
      );

      return jsonResponse(
        {
          ok: result.sent.length > 0,
          partial: Boolean(result.partial),
          ticketId: complaint.id,
          unitRole: targetUnitKey,
          unitLabel: unitMeta.label,
          sentCount: result.sent.length,
          failedCount: result.failed.length,
          providerLabel: result.providerLabel
        },
        result.sent.length > 0 ? 200 : 502
      );
    }

    return jsonResponse(
      { ok: false, reason: "not_found", message: "Endpoint API lokal tidak ditemukan." },
      404
    );
  };
}
