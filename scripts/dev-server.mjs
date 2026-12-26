import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";

const MIME_TYPES = {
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
  ".webp": "image/webp"
};

function parseEnvFile(filePath) {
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

function hydrateProcessEnv() {
  const fromEnv = parseEnvFile(path.join(ROOT_DIR, ".env"));
  const fromEnvLocal = parseEnvFile(path.join(ROOT_DIR, ".env.local"));
  const merged = { ...fromEnv, ...fromEnvLocal };

  for (const [key, value] of Object.entries(merged)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function loadLocalSecurityHeaders() {
  try {
    const vercelConfig = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, "vercel.json"), "utf8")
    );
    const rootRule = Array.isArray(vercelConfig.headers)
      ? vercelConfig.headers.find((h) => h.source === "/(.*)")
      : null;

    const headers = {};
    if (rootRule && Array.isArray(rootRule.headers)) {
      for (const item of rootRule.headers) {
        if (!item?.key) continue;
        let value = String(item.value || "");
        // Avoid upgrading http://localhost assets to https:// during local HTTP dev
        if (item.key.toLowerCase() === "content-security-policy") {
          value = value.replace(/;\s*upgrade-insecure-requests\b/i, "");
        }
        headers[item.key] = value;
      }
    }
    return headers;
  } catch (_) {
    return {};
  }
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    const maxBytes = 1024 * 1024; // 1 MB safety limit

    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function handleApiRoute(req, res, pathname, apiRoutes) {
  const routeModule = apiRoutes.get(pathname);
  if (!routeModule) {
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, reason: "not_found", message: "Endpoint tidak ditemukan." }));
    return;
  }

  const method = (req.method || "GET").toUpperCase();
  const handler = routeModule[method];
  if (typeof handler !== "function") {
    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, reason: "method_not_allowed", message: "Metode tidak diizinkan." }));
    return;
  }

  try {
    const origin = `http://${req.headers.host || `${HOST}:${PORT}`}`;
    const fullUrl = new URL(req.url || pathname, origin).toString();
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        headers.set(key, value.join(", "));
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }
    if (!headers.has("x-forwarded-for") && !headers.has("x-real-ip") && req.socket?.remoteAddress) {
      headers.set("x-real-ip", String(req.socket.remoteAddress));
    }

    const hasBody = method !== "GET" && method !== "HEAD";
    const bodyBuffer = hasBody ? await readRequestBody(req) : undefined;

    const webRequest = new Request(fullUrl, {
      method,
      headers,
      body: hasBody && bodyBuffer.length > 0 ? bodyBuffer : undefined
    });

    const webResponse = await handler(webRequest);
    const outHeaders = {};
    webResponse.headers.forEach((value, key) => {
      outHeaders[key] = value;
    });

    const responseBuffer = Buffer.from(await webResponse.arrayBuffer());
    res.writeHead(webResponse.status, outHeaders);
    res.end(responseBuffer);
  } catch (error) {
    console.error("[dev-server] API handler error:", error);
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, reason: "internal_error", message: "Terjadi kesalahan server lokal." }));
  }
}

function handleStaticFile(req, res, pathname, securityHeaders) {
  let relativePath = pathname === "/" ? "/index.html" : pathname;
  try {
    relativePath = decodeURIComponent(relativePath);
  } catch (_) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.resolve(DIST_DIR, `.${normalized.startsWith(path.sep) ? normalized : `${path.sep}${normalized}`}`);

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

  res.writeHead(200, {
    ...securityHeaders,
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  });
  fs.createReadStream(filePath).pipe(res);
}

async function start() {
  hydrateProcessEnv();

  // Build fresh dist/ bundle before serving
  execFileSync(process.execPath, [path.join(ROOT_DIR, "scripts", "build.mjs")], {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: process.env
  });

  const [loginModule, notifyEmailModule, deviceActivityModule] = await Promise.all([
    import("../api/login.mjs"),
    import("../api/notify-email.mjs"),
    import("../api/device-activity.mjs")
  ]);
  const apiRoutes = new Map([
    ["/api/login", loginModule],
    ["/api/notify-email", notifyEmailModule],
    ["/api/device-activity", deviceActivityModule]
  ]);
  const securityHeaders = loadLocalSecurityHeaders();

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);
    const pathname = parsedUrl.pathname;

    if (pathname.startsWith("/api/")) {
      await handleApiRoute(req, res, pathname, apiRoutes);
      return;
    }

    handleStaticFile(req, res, pathname, securityHeaders);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[dev-server] Portal berjalan di http://localhost:${PORT}`);
    console.log(`[dev-server] API aktif: /api/login, /api/notify-email, /api/device-activity`);
  });
}

start();
