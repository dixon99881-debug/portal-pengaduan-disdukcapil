import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  LOGIN_GUARD_CONFIG,
  hashPassword
} from "./security.mjs";

export const DEFAULT_ROLE_DEFS = Object.freeze([
  { id: 1, role: "admin", active: 1 },
  { id: 2, role: "petugas", active: 1 },
  { id: 3, role: "kabid", active: 1 },
  { id: 4, role: "sekretaris", active: 1 },
  { id: 5, role: "kadin", active: 1 }
]);

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS portal_roles (
    id INTEGER PRIMARY KEY,
    role TEXT NOT NULL UNIQUE,
    active INTEGER NOT NULL DEFAULT 1,
    password_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE IF NOT EXISTS portal_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    username TEXT NOT NULL,
    username_key TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL DEFAULT '',
    password_enc TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_portal_users_role ON portal_users(role);

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    user_id INTEGER,
    display_name TEXT NOT NULL DEFAULT '',
    remember INTEGER NOT NULL DEFAULT 0,
    ip_address TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_role ON sessions(role);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS citizens (
    nik TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    no_hp TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE IF NOT EXISTS complaints (
    id TEXT PRIMARY KEY,
    nik TEXT NOT NULL,
    pelapor TEXT NOT NULL,
    kontak TEXT NOT NULL DEFAULT '',
    waktu_lapor TEXT NOT NULL,
    kategori TEXT NOT NULL DEFAULT 'lainnya',
    kategori_label TEXT NOT NULL DEFAULT '',
    tujuan_awal TEXT NOT NULL DEFAULT 'Kabid',
    posisi_saat_ini TEXT NOT NULL DEFAULT 'Kabid',
    status TEXT NOT NULL DEFAULT 'Proses',
    detail TEXT NOT NULL,
    created_at_display TEXT NOT NULL,
    attachments_json TEXT NOT NULL DEFAULT '[]',
    sanggahan_json TEXT NOT NULL DEFAULT '[]',
    opened_by_json TEXT NOT NULL DEFAULT '{}',
    logs_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_complaints_created_at ON complaints(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_complaints_nik ON complaints(nik);

  CREATE TABLE IF NOT EXISTS complaint_attachments (
    id TEXT PRIMARY KEY,
    complaint_id TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'complaint',
    storage_bucket TEXT NOT NULL DEFAULT 'local-attachments',
    storage_path TEXT NOT NULL UNIQUE,
    original_name TEXT NOT NULL,
    safe_name TEXT NOT NULL,
    ext TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'document',
    original_size INTEGER NOT NULL DEFAULT 0,
    file_size INTEGER NOT NULL DEFAULT 1,
    width INTEGER,
    height INTEGER,
    sanitized INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT,
    uploaded_at_display TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_complaint_attachments_cid ON complaint_attachments(complaint_id);

  CREATE TABLE IF NOT EXISTS unit_notification_emails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unit_role TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    recipient_name TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_unit_emails_role ON unit_notification_emails(unit_role);

  CREATE TABLE IF NOT EXISTS device_activity (
    device_id TEXT PRIMARY KEY,
    device_type TEXT NOT NULL DEFAULT 'unknown',
    device_name TEXT NOT NULL DEFAULT '',
    os_name TEXT NOT NULL DEFAULT '',
    browser_name TEXT NOT NULL DEFAULT '',
    browser_version TEXT NOT NULL DEFAULT '',
    screen_info TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    location_label TEXT NOT NULL DEFAULT '',
    last_role TEXT NOT NULL DEFAULT 'guest',
    last_actor TEXT NOT NULL DEFAULT '',
    current_page TEXT NOT NULL DEFAULT 'login',
    is_online INTEGER NOT NULL DEFAULT 1,
    first_seen_at TEXT NOT NULL,
    session_started_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    visit_count INTEGER NOT NULL DEFAULT 1,
    recent_sessions_json TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_device_activity_last_seen ON device_activity(last_seen_at DESC);

  CREATE TABLE IF NOT EXISTS login_attempts (
    attempt_key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    lockout_level INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    last_failed_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS citizen_interactions (
    id TEXT PRIMARY KEY,
    nik TEXT NOT NULL,
    complaint_id TEXT NOT NULL DEFAULT '',
    staff_name TEXT NOT NULL,
    staff_role TEXT NOT NULL DEFAULT 'lainnya',
    staff_role_label TEXT NOT NULL DEFAULT '',
    unit_detail TEXT NOT NULL DEFAULT '',
    interaction_date TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    recorded_by TEXT NOT NULL DEFAULT '',
    recorded_role TEXT NOT NULL DEFAULT '',
    recorded_user_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_citizen_interactions_nik ON citizen_interactions(nik);
  CREATE INDEX IF NOT EXISTS idx_citizen_interactions_cid ON citizen_interactions(complaint_id);
  CREATE INDEX IF NOT EXISTS idx_citizen_interactions_created ON citizen_interactions(created_at DESC);
`;

function safeJsonParse(raw, fallback) {
  try {
    const parsed = JSON.parse(String(raw ?? ""));
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

export function openLocalDatabase(dbPath, initialPasswords = {}) {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
  `);
  db.exec(SCHEMA_SQL);

  // Safe additive column migrations for existing local portal.db databases
  const ensureColumn = (tableName, columnName, definitionSql) => {
    const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
    if (!cols.some((c) => c && c.name === columnName)) {
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
    }
  };
  ensureColumn("portal_users", "password_hash", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("portal_users", "password_enc", "TEXT NOT NULL DEFAULT ''");
  // Enforce global 1 username = 1 division uniqueness on existing databases when safe
  const dupUsernameRow = db
    .prepare("SELECT username_key FROM portal_users GROUP BY username_key HAVING COUNT(*) > 1 LIMIT 1")
    .get();
  if (!dupUsernameRow) {
    db.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_users_username_key_unique ON portal_users(username_key);"
    );
  }
  ensureColumn("sessions", "user_id", "INTEGER");
  ensureColumn("sessions", "display_name", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("device_activity", "last_actor", "TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);");

  // Seed default 5 roles if not already present (never overwrites existing password hashes)
  const checkRoleStmt = db.prepare("SELECT id FROM portal_roles WHERE role = ?");
  const insertRoleStmt = db.prepare(
    "INSERT INTO portal_roles (id, role, active, password_hash) VALUES (?, ?, ?, ?)"
  );

  const newlySeededRoles = [];
  for (const def of DEFAULT_ROLE_DEFS) {
    const existing = checkRoleStmt.get(def.role);
    if (!existing) {
      const plain = String(initialPasswords[def.role] || `${def.role}@Disduk2026`);
      const passwordHash = hashPassword(plain);
      insertRoleStmt.run(def.id, def.role, def.active, passwordHash);
      newlySeededRoles.push(def.role);
    }
  }

  // Clean expired sessions at startup
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());

  return { db, newlySeededRoles };
}

// ==========================================================================
// Row Mappers (Matching Frontend PortalData Contracts 1:1)
// ==========================================================================
export function mapRoleRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    role: String(row.role),
    active: Boolean(row.active)
  };
}

export function mapUserAccountRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    role: String(row.role),
    username: String(row.username || ""),
    active: Boolean(row.active),
    has_password: Boolean(row.password_hash),
    can_reveal_password: Boolean(row.password_enc),
    active_sessions: Number(row.active_sessions || 0),
    last_seen_at: String(row.last_seen_at || ""),
    created_at: String(row.created_at || ""),
    updated_at: String(row.updated_at || "")
  };
}

export function mapCitizenRow(row) {
  if (!row) return null;
  return {
    nik: String(row.nik),
    nama: String(row.nama || ""),
    no_hp: String(row.no_hp || "")
  };
}

export function mapCitizenInteractionRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    nik: String(row.nik || ""),
    complaint_id: String(row.complaint_id || ""),
    staff_name: String(row.staff_name || ""),
    staff_role: String(row.staff_role || "lainnya"),
    staff_role_label: String(row.staff_role_label || ""),
    unit_detail: String(row.unit_detail || ""),
    interaction_date: String(row.interaction_date || ""),
    notes: String(row.notes || ""),
    source: String(row.source || "manual"),
    recorded_by: String(row.recorded_by || ""),
    recorded_role: String(row.recorded_role || ""),
    recorded_user_id: String(row.recorded_user_id || ""),
    created_at: String(row.created_at || "")
  };
}

export function mapComplaintRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    nik: String(row.nik || ""),
    pelapor: String(row.pelapor || ""),
    kontak: String(row.kontak || ""),
    waktu_lapor: String(row.waktu_lapor || ""),
    kategori: String(row.kategori || "lainnya"),
    kategori_label: String(row.kategori_label || ""),
    tujuan_awal: String(row.tujuan_awal || "Kabid"),
    posisi_saat_ini: String(row.posisi_saat_ini || "Kabid"),
    status: String(row.status || "Proses"),
    detail: String(row.detail || ""),
    created_at_display: String(row.created_at_display || row.waktu_lapor || ""),
    attachments: safeJsonParse(row.attachments_json, []),
    sanggahan: safeJsonParse(row.sanggahan_json, []),
    opened_by: safeJsonParse(row.opened_by_json, {}),
    logs: safeJsonParse(row.logs_json, []),
    created_at: String(row.created_at || ""),
    updated_at: String(row.updated_at || "")
  };
}

export function mapNotificationEmailRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    unit_role: String(row.unit_role),
    email: String(row.email),
    recipient_name: String(row.recipient_name || ""),
    active: Boolean(row.active),
    created_at: String(row.created_at || ""),
    updated_at: String(row.updated_at || "")
  };
}

export function mapDeviceActivityRow(row) {
  if (!row) return null;
  return {
    device_id: String(row.device_id),
    device_type: String(row.device_type || "unknown"),
    device_name: String(row.device_name || ""),
    os_name: String(row.os_name || ""),
    browser_name: String(row.browser_name || ""),
    browser_version: String(row.browser_version || ""),
    screen_info: String(row.screen_info || ""),
    timezone: String(row.timezone || ""),
    language: String(row.language || ""),
    ip_address: String(row.ip_address || ""),
    location_label: String(row.location_label || ""),
    last_role: String(row.last_role || "guest"),
    last_actor: String(row.last_actor || ""),
    current_page: String(row.current_page || "login"),
    is_online: Boolean(row.is_online),
    first_seen_at: String(row.first_seen_at || ""),
    session_started_at: String(row.session_started_at || ""),
    last_seen_at: String(row.last_seen_at || ""),
    visit_count: Number(row.visit_count) || 1,
    recent_sessions: safeJsonParse(row.recent_sessions_json, [])
  };
}

// ==========================================================================
// Server-Side Persistent Login Brute-Force Guard (Per IP + Role)
// ==========================================================================
function buildGuardStatus(state, now = Date.now()) {
  const remainingMs = state.lockedUntil > now ? state.lockedUntil - now : 0;
  const isLocked = remainingMs > 0;
  const delayIdx = Math.min(state.attempts, LOGIN_GUARD_CONFIG.attemptDelaysMs.length - 1);
  return {
    isLocked,
    attempts: state.attempts,
    maxAttempts: LOGIN_GUARD_CONFIG.maxAttempts,
    remainingAttempts: isLocked
      ? 0
      : Math.max(0, LOGIN_GUARD_CONFIG.maxAttempts - state.attempts),
    lockoutLevel: state.lockoutLevel,
    lockedUntil: state.lockedUntil,
    remainingMs,
    nextDelayMs: LOGIN_GUARD_CONFIG.attemptDelaysMs[delayIdx]
  };
}

function readNormalizedAttemptState(db, attemptKey, now = Date.now()) {
  const row = db
    .prepare(
      "SELECT attempts, lockout_level, locked_until, last_failed_at FROM login_attempts WHERE attempt_key = ?"
    )
    .get(attemptKey);

  let attempts = row ? Math.max(0, Number(row.attempts) || 0) : 0;
  let lockoutLevel = row ? Math.max(0, Number(row.lockout_level) || 0) : 0;
  let lockedUntil = row ? Math.max(0, Number(row.locked_until) || 0) : 0;
  let lastFailedAt = row ? Math.max(0, Number(row.last_failed_at) || 0) : 0;

  let changed = false;
  if (lockedUntil > 0 && lockedUntil <= now) {
    lockedUntil = 0;
    attempts = 0;
    changed = true;
  }

  if (
    lockedUntil === 0 &&
    lastFailedAt > 0 &&
    now - lastFailedAt > LOGIN_GUARD_CONFIG.resetWindowMs
  ) {
    attempts = 0;
    lockoutLevel = 0;
    lastFailedAt = 0;
    changed = true;
  }

  if (changed) {
    if (attempts === 0 && lockoutLevel === 0 && lockedUntil === 0 && lastFailedAt === 0) {
      db.prepare("DELETE FROM login_attempts WHERE attempt_key = ?").run(attemptKey);
    } else {
      db.prepare(
        `INSERT INTO login_attempts (attempt_key, attempts, lockout_level, locked_until, last_failed_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(attempt_key) DO UPDATE SET
           attempts = excluded.attempts,
           lockout_level = excluded.lockout_level,
           locked_until = excluded.locked_until,
           last_failed_at = excluded.last_failed_at`
      ).run(attemptKey, attempts, lockoutLevel, lockedUntil, lastFailedAt);
    }
  }

  return { attempts, lockoutLevel, lockedUntil, lastFailedAt };
}

export function getServerLoginGuardStatus(db, clientIp) {
  const now = Date.now();
  const key = `ip:${clientIp || "unknown"}`;
  const state = readNormalizedAttemptState(db, key, now);
  return buildGuardStatus(state, now);
}

export function recordServerFailedLogin(db, clientIp) {
  const now = Date.now();
  const key = `ip:${clientIp || "unknown"}`;
  const state = readNormalizedAttemptState(db, key, now);

  if (state.lockedUntil > now) {
    return buildGuardStatus(state, now);
  }

  state.attempts += 1;
  state.lastFailedAt = now;

  if (state.attempts >= LOGIN_GUARD_CONFIG.maxAttempts) {
    state.lockoutLevel += 1;
    const durationIdx = Math.min(
      state.lockoutLevel - 1,
      LOGIN_GUARD_CONFIG.lockoutDurationsMs.length - 1
    );
    state.lockedUntil = now + LOGIN_GUARD_CONFIG.lockoutDurationsMs[durationIdx];
    state.attempts = 0;
  }

  db.prepare(
    `INSERT INTO login_attempts (attempt_key, attempts, lockout_level, locked_until, last_failed_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(attempt_key) DO UPDATE SET
       attempts = excluded.attempts,
       lockout_level = excluded.lockout_level,
       locked_until = excluded.locked_until,
       last_failed_at = excluded.last_failed_at`
  ).run(key, state.attempts, state.lockoutLevel, state.lockedUntil, state.lastFailedAt);

  return buildGuardStatus(state, now);
}

export function resetServerLoginGuard(db, clientIp) {
  const key = `ip:${clientIp || "unknown"}`;
  db.prepare("DELETE FROM login_attempts WHERE attempt_key = ?").run(key);
}

// ==========================================================================
// Device Activity Upsert (Local SQLite record_device_activity)
// ==========================================================================
const NEW_SESSION_GAP_MS = 10 * 60 * 1000; // 10 menit gap dianggap sesi baru

export function recordDeviceActivity(db, payload) {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const existing = db
    .prepare("SELECT * FROM device_activity WHERE device_id = ?")
    .get(payload.deviceId);

  const isOffline = payload.event === "offline";
  const nextOnline = isOffline ? 0 : 1;

  if (!existing) {
    const initialSessions = [
      {
        started_at: nowIso,
        ended_at: nowIso,
        role: payload.role || "guest",
        page: payload.page || "login"
      }
    ];
    db.prepare(
      `INSERT INTO device_activity (
        device_id, device_type, device_name, os_name, browser_name, browser_version,
        screen_info, timezone, language, ip_address, location_label, last_role, last_actor,
        current_page, is_online, first_seen_at, session_started_at, last_seen_at,
        visit_count, recent_sessions_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      payload.deviceId,
      payload.deviceType,
      payload.deviceName,
      payload.osName,
      payload.browserName,
      payload.browserVersion,
      payload.screenInfo,
      payload.timezone,
      payload.language,
      payload.ipAddress,
      payload.locationLabel,
      payload.role || "guest",
      payload.actor || "",
      payload.page || "login",
      nextOnline,
      nowIso,
      nowIso,
      nowIso,
      1,
      JSON.stringify(initialSessions)
    );
    return { ok: true, server_time: nowIso };
  }

  const prevLastSeenMs = Date.parse(existing.last_seen_at || "") || 0;
  const wasOffline = !existing.is_online;
  const gapExceeded = nowMs - prevLastSeenMs > NEW_SESSION_GAP_MS;
  const roleChanged =
    payload.role &&
    payload.role !== "guest" &&
    existing.last_role &&
    existing.last_role !== payload.role;

  const isNewSession =
    !isOffline &&
    ((payload.event === "visit" && (wasOffline || gapExceeded)) || gapExceeded || roleChanged);

  const visitCount = Number(existing.visit_count || 1) + (isNewSession ? 1 : 0);
  const sessionStartedAt = isNewSession ? nowIso : existing.session_started_at || nowIso;
  const effectiveRole =
    payload.role && payload.role !== "guest"
      ? payload.role
      : isOffline
        ? existing.last_role || "guest"
        : payload.role || "guest";
  const effectiveActor =
    payload.role && payload.role !== "guest"
      ? String(payload.actor || "")
      : isOffline
        ? String(existing.last_actor || "")
        : "";

  let recentSessions = safeJsonParse(existing.recent_sessions_json, []);
  if (!Array.isArray(recentSessions)) recentSessions = [];

  if (isNewSession || recentSessions.length === 0) {
    recentSessions.unshift({
      started_at: nowIso,
      ended_at: nowIso,
      role: effectiveRole,
      actor: effectiveActor,
      page: payload.page || existing.current_page || "login"
    });
    recentSessions = recentSessions.slice(0, 10);
  } else {
    recentSessions[0] = {
      started_at: recentSessions[0].started_at || sessionStartedAt,
      ended_at: nowIso,
      role: effectiveRole,
      actor: effectiveActor,
      page: payload.page || recentSessions[0].page || "login"
    };
  }

  db.prepare(
    `UPDATE device_activity SET
      device_type = ?,
      device_name = ?,
      os_name = ?,
      browser_name = ?,
      browser_version = ?,
      screen_info = COALESCE(NULLIF(?, ''), screen_info),
      timezone = COALESCE(NULLIF(?, ''), timezone),
      language = COALESCE(NULLIF(?, ''), language),
      ip_address = COALESCE(NULLIF(?, ''), ip_address),
      location_label = COALESCE(NULLIF(?, ''), location_label),
      last_role = ?,
      last_actor = ?,
      current_page = ?,
      is_online = ?,
      session_started_at = ?,
      last_seen_at = ?,
      visit_count = ?,
      recent_sessions_json = ?
     WHERE device_id = ?`
  ).run(
    payload.deviceType || existing.device_type,
    payload.deviceName || existing.device_name,
    payload.osName || existing.os_name,
    payload.browserName || existing.browser_name,
    payload.browserVersion || existing.browser_version,
    payload.screenInfo || "",
    payload.timezone || "",
    payload.language || "",
    payload.ipAddress || "",
    payload.locationLabel || "",
    effectiveRole,
    effectiveActor,
    payload.page || existing.current_page,
    nextOnline,
    sessionStartedAt,
    nowIso,
    visitCount,
    JSON.stringify(recentSessions),
    payload.deviceId
  );

  return { ok: true, server_time: nowIso };
}
