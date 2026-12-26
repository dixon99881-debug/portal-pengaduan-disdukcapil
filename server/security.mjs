import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SESSION_COOKIE_NAME = "portal_local_session";
export const REMEMBER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari
export const EPHEMERAL_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam

export const LOGIN_GUARD_CONFIG = Object.freeze({
  maxAttempts: 5,
  lockoutDurationsMs: [30 * 1000, 120 * 1000, 300 * 1000, 900 * 1000],
  attemptDelaysMs: [250, 500, 800, 1200, 1600],
  resetWindowMs: 15 * 60 * 1000,
  maxPasswordLength: 64
});

// ==========================================================================
// Password Hashing (Native Node.js scrypt + timingSafeEqual)
// ==========================================================================
const SCRYPT_PARAMS = Object.freeze({ N: 16384, r: 8, p: 1 });
const SCRYPT_KEY_LEN = 64;

export function hashPassword(plainPassword) {
  const password = String(plainPassword ?? "");
  if (password.length < 4) {
    throw new Error("Kata sandi minimal 4 karakter.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, SCRYPT_PARAMS).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plainPassword, storedHash) {
  const password = String(plainPassword ?? "");
  const encoded = String(storedHash ?? "");
  const parts = encoded.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const actualBuf = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, SCRYPT_PARAMS);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch (_) {
    return false;
  }
}

// ==========================================================================
// Local Encrypted Password Vault (AES-256-GCM, Strictly Admin Reveal Only)
// ==========================================================================
export function loadOrCreateVaultKey(dataDir, envKey = "") {
  const rawEnv = String(envKey || "").trim();
  if (rawEnv) {
    if (/^[0-9a-fA-F]{64}$/.test(rawEnv)) {
      return Buffer.from(rawEnv, "hex");
    }
    return crypto.createHash("sha256").update(rawEnv).digest();
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const keyFile = path.join(dataDir, ".vault.key");
  if (fs.existsSync(keyFile)) {
    const stored = fs.readFileSync(keyFile, "utf8").trim();
    if (/^[0-9a-fA-F]{64}$/.test(stored)) {
      return Buffer.from(stored, "hex");
    }
  }

  const freshKey = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, `${freshKey.toString("hex")}\n`, { encoding: "utf8", mode: 0o600 });
  return freshKey;
}

export function encryptStoredPassword(plainPassword, keyBuf) {
  const password = String(plainPassword ?? "");
  if (!password || !Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
    return "";
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `encv1$${iv.toString("hex")}$${authTag.toString("hex")}$${encrypted.toString("hex")}`;
}

export function decryptStoredPassword(encoded, keyBuf) {
  const raw = String(encoded ?? "").trim();
  if (!raw || !Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
    return { ok: false, password: "" };
  }
  const parts = raw.split("$");
  if (parts.length !== 4 || parts[0] !== "encv1") {
    return { ok: false, password: "" };
  }
  const [, ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) {
    return { ok: false, password: "" };
  }
  try {
    const iv = Buffer.from(ivHex, "hex");
    const tag = Buffer.from(tagHex, "hex");
    const encrypted = Buffer.from(dataHex, "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuf, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    return { ok: true, password: decrypted };
  } catch (_) {
    return { ok: false, password: "" };
  }
}

// ==========================================================================
// Session Tokens & HttpOnly Cookies
// ==========================================================================
export function createSessionToken() {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

export function parseCookies(cookieHeader) {
  const result = {};
  const raw = String(cookieHeader || "");
  if (!raw) return result;

  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch (_) {
      result[key] = val;
    }
  }
  return result;
}

export function isSecureRequest(request, trustProxy = false) {
  if (trustProxy) {
    const proto = String(request.headers.get("x-forwarded-proto") || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    if (proto === "https") return true;
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch (_) {
    return false;
  }
}

export function buildSessionSetCookieHeader(rawToken, { remember = false, secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax"
  ];
  if (remember) {
    const maxAgeSec = Math.floor(REMEMBER_SESSION_TTL_MS / 1000);
    const expiresUtc = new Date(Date.now() + REMEMBER_SESSION_TTL_MS).toUTCString();
    parts.push(`Max-Age=${maxAgeSec}`);
    parts.push(`Expires=${expiresUtc}`);
  }
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader({ secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT"
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

// ==========================================================================
// Same-Origin CSRF Verification for State-Changing Requests
// ==========================================================================
export function isSameOriginRequest(request) {
  const originHeader = String(request.headers.get("origin") || "").trim();
  if (!originHeader) {
    // Allow same-origin tools or keepalive beacons without Origin header
    return true;
  }
  const hostHeader = String(request.headers.get("host") || "").trim().toLowerCase();
  if (!hostHeader) return true;

  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    return originHost === hostHeader;
  } catch (_) {
    return false;
  }
}

// ==========================================================================
// Client IP Extraction (Safe for LAN / Direct Connections)
// ==========================================================================
export function normalizeIp(rawIp) {
  const cleaned = String(rawIp ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 64);
  if (!cleaned) return "";
  if (cleaned.startsWith("::ffff:")) return cleaned.slice(7);
  if (cleaned === "::1") return "127.0.0.1";
  return cleaned;
}

export function getClientIp(request, trustProxy = false) {
  if (trustProxy) {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return normalizeIp(first);
    }
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp ? normalizeIp(realIp) : "127.0.0.1";
}

// ==========================================================================
// Offline Server-Side SVG CAPTCHA (100% Local, Zero Internet Needed)
// ==========================================================================
const CAPTCHA_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CAPTCHA_LENGTH = 5;
const CAPTCHA_TTL_MS = 5 * 60 * 1000; // 5 menit
const CAPTCHA_MAX_STORE = 2000;
const CAPTCHA_COLORS = ["#f8fafc", "#93c5fd", "#67e8f9", "#fde68a", "#c4b5fd", "#86efac"];

const captchaStore = new Map();

function pruneCaptchas(now = Date.now()) {
  for (const [id, entry] of captchaStore.entries()) {
    if (!entry || entry.expiresAt <= now) {
      captchaStore.delete(id);
    }
  }
  while (captchaStore.size > CAPTCHA_MAX_STORE) {
    const oldestKey = captchaStore.keys().next().value;
    if (oldestKey === undefined) break;
    captchaStore.delete(oldestKey);
  }
}

function randomInt(min, max) {
  return crypto.randomInt(min, max + 1);
}

function buildCaptchaSvg(code) {
  const width = 200;
  const height = 56;
  const lines = [];

  for (let i = 0; i < 5; i += 1) {
    const x1 = randomInt(4, 40);
    const y1 = randomInt(6, height - 6);
    const cx = randomInt(60, 140);
    const cy = randomInt(4, height - 4);
    const x2 = randomInt(160, width - 4);
    const y2 = randomInt(6, height - 6);
    const strokeOpacity = (randomInt(14, 28) / 100).toFixed(2);
    lines.push(
      `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="#94a3b8" stroke-opacity="${strokeOpacity}" stroke-width="1.3" stroke-linecap="round"/>`
    );
  }

  const dots = [];
  for (let i = 0; i < 24; i += 1) {
    const cx = randomInt(6, width - 6);
    const cy = randomInt(6, height - 6);
    const r = (randomInt(8, 16) / 10).toFixed(1);
    const opacity = (randomInt(15, 35) / 100).toFixed(2);
    dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#cbd5e1" fill-opacity="${opacity}"/>`);
  }

  const chars = [];
  const baseStart = 24;
  const step = 33;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const x = baseStart + i * step + randomInt(-3, 3);
    const y = 37 + randomInt(-4, 5);
    const rot = randomInt(-16, 16);
    const fontSize = randomInt(25, 29);
    const color = CAPTCHA_COLORS[randomInt(0, CAPTCHA_COLORS.length - 1)];
    chars.push(
      `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="ui-monospace, Consolas, Menlo, monospace" font-size="${fontSize}" font-weight="700" fill="${color}" letter-spacing="1">${ch}</text>`
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Kode verifikasi keamanan">`,
    "<defs>",
    '<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">',
    '<stop offset="0%" stop-color="#111318"/>',
    '<stop offset="100%" stop-color="#191d26"/>',
    "</linearGradient>",
    "</defs>",
    `<rect width="${width}" height="${height}" rx="8" fill="url(#bg)"/>`,
    ...dots,
    ...lines,
    ...chars,
    "</svg>"
  ].join("");
}

export function createLocalCaptcha() {
  const now = Date.now();
  pruneCaptchas(now);

  let code = "";
  for (let i = 0; i < CAPTCHA_LENGTH; i += 1) {
    code += CAPTCHA_ALPHABET[crypto.randomInt(0, CAPTCHA_ALPHABET.length)];
  }

  const captchaId = `cap_${crypto.randomBytes(12).toString("hex")}`;
  const expiresAt = now + CAPTCHA_TTL_MS;
  const answerHash = crypto.createHash("sha256").update(code).digest("hex");

  captchaStore.set(captchaId, { answerHash, expiresAt });

  const svg = buildCaptchaSvg(code);
  const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

  return {
    captchaId,
    svgDataUrl,
    expiresInSeconds: Math.floor(CAPTCHA_TTL_MS / 1000)
  };
}

export function verifyLocalCaptcha(captchaId, rawAnswer) {
  const id = String(captchaId || "").trim();
  const answer = String(rawAnswer || "")
    .replace(/\s+/g, "")
    .toUpperCase();

  if (!id || !answer) {
    return {
      ok: false,
      reason: "captcha_required",
      message: "Masukkan kode verifikasi keamanan terlebih dahulu."
    };
  }

  const now = Date.now();
  const record = captchaStore.get(id);
  // Single-use: immediately consume challenge
  captchaStore.delete(id);

  if (!record) {
    return {
      ok: false,
      reason: "captcha_expired",
      message: "Kode verifikasi tidak ditemukan atau sudah digunakan. Silakan muat ulang kode."
    };
  }

  if (record.expiresAt <= now) {
    return {
      ok: false,
      reason: "captcha_expired",
      message: "Kode verifikasi sudah kedaluwarsa. Silakan masukkan kode baru."
    };
  }

  const providedHash = crypto.createHash("sha256").update(answer).digest("hex");
  const expectedBuf = Buffer.from(record.answerHash, "hex");
  const providedBuf = Buffer.from(providedHash, "hex");

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return {
      ok: false,
      reason: "captcha_failed",
      message: "Kode verifikasi tidak sesuai. Silakan coba kode baru."
    };
  }

  return { ok: true };
}

// ==========================================================================
// In-Memory Sliding Window Rate Limiter (for CAPTCHA & Device Activity)
// ==========================================================================
export function createRateLimiter({ windowMs = 60 * 1000, maxRequests = 90 } = {}) {
  const buckets = new Map();

  return function allowRequest(keyRaw) {
    const key = String(keyRaw || "unknown");
    const now = Date.now();

    if (buckets.size > 1000) {
      for (const [k, b] of buckets.entries()) {
        if (now - b.windowStart > windowMs) {
          buckets.delete(k);
        }
      }
    }

    const current = buckets.get(key);
    if (!current || now - current.windowStart > windowMs) {
      buckets.set(key, { count: 1, windowStart: now });
      return true;
    }

    if (current.count >= maxRequests) {
      return false;
    }

    current.count += 1;
    return true;
  };
}
