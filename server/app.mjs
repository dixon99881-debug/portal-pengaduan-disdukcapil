import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  DIST_DIR,
  ROOT_DIR,
  getLocalLanAddresses,
  getServerConfig,
  hydrateEnv
} from "./config.mjs";
import { openLocalDatabase } from "./db.mjs";
import { createApiRouter } from "./router.mjs";
import { normalizeIp } from "./security.mjs";

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2"
});

// Strict 100% local/offline security headers (zero external CDN/Google origins)
const LOCAL_SECURITY_HEADERS = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join("; ")
});

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        const err = new Error("Payload terlalu besar.");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function handleStaticFile(req, res, pathname) {
  let relativePath = pathname === "/" ? "/index.html" : pathname;
  try {
    relativePath = decodeURIComponent(relativePath);
  } catch (_) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.resolve(
    DIST_DIR,
    `.${normalized.startsWith(path.sep) ? normalized : `${path.sep}${normalized}`}`
  );

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const isImageAsset = ext === ".png" || ext === ".jpg" || ext === ".jpeg" || ext === ".webp" || ext === ".ico";

  res.writeHead(200, {
    ...LOCAL_SECURITY_HEADERS,
    "Content-Type": contentType,
    "Cache-Control": isImageAsset
      ? "public, max-age=86400"
      : "no-store, no-cache, must-revalidate"
  });
  fs.createReadStream(filePath).pipe(res);
}

export function startLocalServer({ rebuild = true } = {}) {
  hydrateEnv();
  const config = getServerConfig(process.env);

  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.attachmentsDir, { recursive: true });

  if (rebuild || !fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    execFileSync(process.execPath, [path.join(ROOT_DIR, "scripts", "build.mjs")], {
      cwd: ROOT_DIR,
      stdio: "inherit",
      env: process.env
    });
  }

  const { db, newlySeededRoles } = openLocalDatabase(config.dbPath, config.initialPasswords);
  const handleApi = createApiRouter({ db, config });

  const server = http.createServer(async (req, res) => {
    try {
      const hostHeader = req.headers.host || `localhost:${config.port}`;
      const parsedUrl = new URL(req.url || "/", `http://${hostHeader}`);
      const pathname = parsedUrl.pathname;

      if (pathname.startsWith("/api/")) {
        const method = (req.method || "GET").toUpperCase();
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (Array.isArray(value)) headers.set(key, value.join(", "));
          else if (value !== undefined) headers.set(key, value);
        }

        const remoteIp = normalizeIp(req.socket?.remoteAddress || "");
        if (remoteIp) {
          headers.set("x-real-ip", remoteIp);
        }

        const isUpload = pathname === "/api/attachments/upload";
        const maxBytes = isUpload ? Math.ceil(5.5 * 1024 * 1024) : 1024 * 1024;
        const hasBody = method !== "GET" && method !== "HEAD";
        let bodyBuffer;
        if (hasBody) {
          try {
            bodyBuffer = await readRequestBody(req, maxBytes);
          } catch (readErr) {
            const status = readErr?.statusCode === 413 ? 413 : 400;
            res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
            res.end(
              JSON.stringify({
                ok: false,
                reason: status === 413 ? "payload_too_large" : "invalid_body",
                message:
                  status === 413
                    ? "Ukuran data yang dikirim melebihi batas maksimal server."
                    : "Gagal membaca body permintaan."
              })
            );
            return;
          }
        }

        const webRequest = new Request(parsedUrl.toString(), {
          method,
          headers,
          body: hasBody && bodyBuffer && bodyBuffer.length > 0 ? bodyBuffer : undefined
        });

        const webResponse = await handleApi(webRequest);
        const outHeaders = {};
        webResponse.headers.forEach((value, key) => {
          if (key.toLowerCase() !== "set-cookie") {
            outHeaders[key] = value;
          }
        });
        const setCookies =
          typeof webResponse.headers.getSetCookie === "function"
            ? webResponse.headers.getSetCookie()
            : [];
        if (setCookies.length > 0) {
          outHeaders["Set-Cookie"] = setCookies;
        }

        const responseBuffer = Buffer.from(await webResponse.arrayBuffer());
        res.writeHead(webResponse.status, outHeaders);
        res.end(responseBuffer);
        return;
      }

      handleStaticFile(req, res, pathname);
    } catch (error) {
      console.error("[local-host] Unhandled error:", error);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            ok: false,
            reason: "internal_error",
            message: "Terjadi kesalahan internal pada server lokal."
          })
        );
      }
    }
  });

  // Periodic expired session cleanup (every 15 minutes)
  const cleanupTimer = setInterval(() => {
    try {
      db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
    } catch (_) {
      // ignore
    }
  }, 15 * 60 * 1000);
  cleanupTimer.unref();

  const shutdown = (signal) => {
    console.log(`\n[local-host] Menerima ${signal}, menutup server dan database dengan aman...`);
    clearInterval(cleanupTimer);
    server.close(() => {
      try {
        db.close();
      } catch (_) {
        // ignore
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  server.listen(config.port, config.host, () => {
    const lanAddrs = getLocalLanAddresses();
    console.log("");
    console.log("====================================================================");
    console.log("  PORTAL PENGADUAN DISDUKCAPIL KOTA PONTIANAK — MODE HOST LOKAL");
    console.log("====================================================================");
    console.log(`  Akses di laptop ini : http://localhost:${config.port}`);
    if (config.host === "0.0.0.0" && lanAddrs.length > 0) {
      for (const item of lanAddrs) {
        console.log(`  Akses LAN (${item.interfaceName}) : http://${item.address}:${config.port}`);
      }
    } else if (config.host !== "0.0.0.0") {
      console.log(`  Bind address        : http://${config.host}:${config.port}`);
    }
    console.log(`  Database SQLite     : ${config.dbPath}`);
    console.log(`  Folder Lampiran     : ${config.attachmentsDir}`);
    console.log(`  CAPTCHA Lokal SVG   : ${config.captchaRequired ? "Aktif (Offline)" : "Nonaktif"}`);
    console.log(`  Email Keluar        : ${config.emailEnabled ? "Aktif" : "Nonaktif (Mode Intranet)"}`);
    if (newlySeededRoles.length > 0) {
      console.log(`  Peran baru diinisialisasi: ${newlySeededRoles.join(", ")}`);
      console.log("  (Password awal diambil dari .env.local atau default, ubah via 'npm run set-password')");
    }
    console.log("====================================================================");
    console.log("");
  });

  return { server, db, config };
}

// Run directly when invoked via `node server/app.mjs`
const currentFile = fileURLToPath(import.meta.url);
const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile);

if (isEntrypoint) {
  startLocalServer({ rebuild: true });
}
