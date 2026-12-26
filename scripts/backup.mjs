import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getServerConfig, hydrateEnv } from "../server/config.mjs";

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      count += copyDirRecursive(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      count += 1;
    }
  }
  return count;
}

hydrateEnv();
const config = getServerConfig(process.env);

if (!fs.existsSync(config.dbPath)) {
  console.error(`[backup] Database belum ditemukan di: ${config.dbPath}`);
  console.error("[backup] Jalankan server terlebih dahulu ('npm start') agar database terbentuk.");
  process.exit(1);
}

const now = new Date();
const stamp = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, "0"),
  String(now.getDate()).padStart(2, "0"),
  "-",
  String(now.getHours()).padStart(2, "0"),
  String(now.getMinutes()).padStart(2, "0"),
  String(now.getSeconds()).padStart(2, "0")
].join("");

const targetDir = path.join(config.backupsDir, `backup-${stamp}`);
fs.mkdirSync(targetDir, { recursive: true });

const targetDbPath = path.join(targetDir, "portal.db");
const escapedTarget = targetDbPath.replace(/'/g, "''");

// Online crash-safe snapshot via SQLite VACUUM INTO (works even while host server is running)
const db = new DatabaseSync(config.dbPath);
db.exec("PRAGMA busy_timeout = 5000;");
db.exec(`VACUUM INTO '${escapedTarget}';`);
db.close();

const attachmentFilesCopied = copyDirRecursive(
  config.attachmentsDir,
  path.join(targetDir, "attachments")
);

const vaultKeyPath = path.join(config.dataDir, ".vault.key");
let vaultKeyCopied = false;
if (fs.existsSync(vaultKeyPath)) {
  fs.copyFileSync(vaultKeyPath, path.join(targetDir, ".vault.key"));
  vaultKeyCopied = true;
}

console.log(`[backup] Backup selesai: ${targetDir}`);
console.log(`[backup] - Database : ${targetDbPath}`);
console.log(`[backup] - Lampiran : ${attachmentFilesCopied} file`);
if (vaultKeyCopied) {
  console.log(`[backup] - Kunci    : .vault.key tersalin`);
}
