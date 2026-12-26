import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, "..");
export const DIST_DIR = path.join(ROOT_DIR, "dist");

export function parseEnvFile(filePath) {
  const values = {};
  if (!fs.existsSync(filePath)) return values;

  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();

    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }

    if (key) values[key] = val;
  }

  return values;
}

export function hydrateEnv() {
  const fromEnv = parseEnvFile(path.join(ROOT_DIR, ".env"));
  const fromEnvLocal = parseEnvFile(path.join(ROOT_DIR, ".env.local"));
  const merged = { ...fromEnv, ...fromEnvLocal };

  for (const [key, value] of Object.entries(merged)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function parseBool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  const s = String(value).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
  if (s === "false" || s === "0" || s === "no" || s === "off") return false;
  return fallback;
}

export function resolvePathFromRoot(rawPath, defaultRelative) {
  const candidate = String(rawPath || "").trim() || defaultRelative;
  return path.isAbsolute(candidate) ? candidate : path.resolve(ROOT_DIR, candidate);
}

export function getServerConfig(env = process.env) {
  const host = String(env.LOCAL_HOST || env.HOST || "0.0.0.0").trim() || "0.0.0.0";
  const parsedPort = Number.parseInt(String(env.LOCAL_PORT || env.PORT || "3000"), 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;

  const dataDir = resolvePathFromRoot(env.LOCAL_DATA_DIR, "data");
  const dbPath = resolvePathFromRoot(env.LOCAL_DB_PATH, path.join("data", "portal.db"));
  const attachmentsDir = resolvePathFromRoot(
    env.LOCAL_ATTACHMENTS_DIR,
    path.join("data", "attachments")
  );
  const backupsDir = resolvePathFromRoot(env.LOCAL_BACKUPS_DIR, "backups");

  const captchaRequired = parseBool(env.LOCAL_CAPTCHA_REQUIRED, true);
  const emailEnabled = parseBool(env.EMAIL_ENABLED, false);
  const trustProxy = parseBool(env.LOCAL_TRUST_PROXY, false);

  const initialPasswords = {
    admin: String(env.ROLE_PASSWORD_ADMIN || "Admin@Disduk2026").trim(),
    petugas: String(env.ROLE_PASSWORD_PETUGAS || "Loket@Disduk2026").trim(),
    kabid: String(env.ROLE_PASSWORD_KABID || "Kabid@Disduk2026").trim(),
    sekretaris: String(env.ROLE_PASSWORD_SEKRETARIS || "Sekdin@Disduk2026").trim(),
    kadin: String(env.ROLE_PASSWORD_KADIN || "Kadin@Disduk2026").trim()
  };

  return {
    host,
    port,
    dataDir,
    dbPath,
    attachmentsDir,
    backupsDir,
    captchaRequired,
    emailEnabled,
    trustProxy,
    initialPasswords
  };
}

export function getLocalLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const item of entries) {
      if (!item || item.internal) continue;
      if (item.family !== "IPv4" && item.family !== 4) continue;
      if (item.address.startsWith("169.254.")) continue;
      addresses.push({ interfaceName: name, address: item.address });
    }
  }
  return addresses;
}
