import { getServerConfig, hydrateEnv } from "../server/config.mjs";
import { openLocalDatabase } from "../server/db.mjs";
import { hashPassword } from "../server/security.mjs";

const ALLOWED_ROLES = new Set(["admin", "petugas", "kabid", "sekretaris", "kadin"]);

function usage() {
  console.error("Pemakaian: npm run set-password -- <peran> <kata_sandi_baru>");
  console.error("Peran valid: admin, petugas, kabid, sekretaris, kadin");
  process.exit(1);
}

const [, , roleArg, passwordArg] = process.argv;
const role = String(roleArg || "").trim().toLowerCase();
const newPassword = String(passwordArg || "");

if (!ALLOWED_ROLES.has(role) || newPassword.length < 6 || newPassword.length > 64) {
  if (role && !ALLOWED_ROLES.has(role)) {
    console.error(`[set-password] Peran tidak valid: "${role}"`);
  } else if (newPassword && (newPassword.length < 6 || newPassword.length > 64)) {
    console.error("[set-password] Kata sandi harus 6 hingga 64 karakter.");
  }
  usage();
}

hydrateEnv();
const config = getServerConfig(process.env);
const { db } = openLocalDatabase(config.dbPath, config.initialPasswords);

const nextHash = hashPassword(newPassword);
const nowIso = new Date().toISOString();
db.prepare("UPDATE portal_roles SET password_hash = ?, updated_at = ? WHERE role = ?").run(
  nextHash,
  nowIso,
  role
);
// Revoke existing sessions for this role so the new password takes effect immediately
db.prepare("DELETE FROM sessions WHERE role = ?").run(role);
db.close();

console.log(
  `[set-password] Kata sandi untuk peran "${role}" berhasil diperbarui (semua sesi lama peran ini telah dikeluarkan).`
);
