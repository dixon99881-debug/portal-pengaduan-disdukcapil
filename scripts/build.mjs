import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");

const STATIC_FILES = ["index.html", "pengaduan.html", "logo.png", "IconApp.png"];
const STATIC_DIRS = ["css", "js"];
const SKIP_JS_FILES = new Set(["env-config.js", "supabase-client.js"]);

function copyDirectory(srcDir, destDir, skipFileNames = new Set()) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (skipFileNames.has(entry.name)) continue;

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function build() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  for (const fileName of STATIC_FILES) {
    const srcPath = path.join(ROOT_DIR, fileName);
    if (!fs.existsSync(srcPath)) {
      console.error(`[build] File statis tidak ditemukan: ${fileName}`);
      process.exit(1);
    }
    fs.copyFileSync(srcPath, path.join(DIST_DIR, fileName));
  }

  for (const dirName of STATIC_DIRS) {
    const srcDir = path.join(ROOT_DIR, dirName);
    const destDir = path.join(DIST_DIR, dirName);
    const skip = dirName === "js" ? SKIP_JS_FILES : new Set();
    copyDirectory(srcDir, destDir, skip);
  }

  console.log("[build] Berhasil membangun dist/ (Mode Host Lokal 100% Offline).");
}

build();
