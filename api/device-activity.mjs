const BASE_HEADERS = Object.freeze({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff"
});

const ALLOWED_EVENTS = new Set(["visit", "heartbeat", "offline"]);
const ALLOWED_PAGES = new Set([
  "login",
  "overview",
  "complaints",
  "create",
  "users",
  "citizens",
  "notifications",
  "devices"
]);

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 90;
const ipRateBuckets = new Map();

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: BASE_HEADERS
  });
}

function getSupabaseServerConfig() {
  const supabaseUrl = String(
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || ""
  )
    .trim()
    .replace(/\/+$/, "");
  const supabasePublishableKey = String(
    process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ""
  ).trim();
  return { supabaseUrl, supabasePublishableKey };
}

function cleanText(value, maxLen = 80) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function stripQuotes(value) {
  return String(value || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

function normalizeIp(rawIp) {
  const cleaned = cleanText(rawIp, 64);
  if (!cleaned) return "";
  if (cleaned.startsWith("::ffff:")) {
    return cleaned.slice(7);
  }
  return cleaned;
}

function getClientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return normalizeIp(first);
  }
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = vercelForwarded.split(",")[0]?.trim();
    if (first) return normalizeIp(first);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp ? normalizeIp(realIp) : "";
}

function isLocalOrPrivateIp(ip) {
  if (!ip) return false;
  if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.")) return true;
  const match172 = ip.match(/^172\.(\d+)\./);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  return false;
}

function safeDecodeGeoHeader(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return cleanText(decodeURIComponent(raw), 60);
  } catch (_) {
    return cleanText(raw, 60);
  }
}

function getLocationLabel(request, clientIp) {
  const city = safeDecodeGeoHeader(request.headers.get("x-vercel-ip-city"));
  const country = cleanText(request.headers.get("x-vercel-ip-country"), 16).toUpperCase();
  if (city && country) {
    return `${city}, ${country}`;
  }
  if (city) {
    return city;
  }
  if (country) {
    return country;
  }
  if (isLocalOrPrivateIp(clientIp)) {
    return "Jaringan Lokal";
  }
  return "";
}

function checkRateLimit(ipKey) {
  const key = ipKey || "unknown";
  const now = Date.now();

  if (ipRateBuckets.size > 500) {
    for (const [bucketKey, bucket] of ipRateBuckets.entries()) {
      if (now - bucket.windowStart > RATE_WINDOW_MS) {
        ipRateBuckets.delete(bucketKey);
      }
    }
  }

  const current = ipRateBuckets.get(key);
  if (!current || now - current.windowStart > RATE_WINDOW_MS) {
    ipRateBuckets.set(key, { count: 1, windowStart: now });
    return true;
  }

  if (current.count >= RATE_MAX_REQUESTS) {
    return false;
  }

  current.count += 1;
  return true;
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

  // Check Brave via Client Hints / navigator.userAgentData brands
  const braveMatch = brandsStr.match(/Brave[";\s/v=]*(\d+)/i);
  if (braveMatch) {
    return { browserName: "Brave", browserVersion: braveMatch[1] || "" };
  }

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
    if (m) {
      return { browserName: item.name, browserVersion: m[1] || "" };
    }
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

  const isIpad =
    /\biPad\b/i.test(ua) ||
    (/\bMacintosh\b/i.test(ua) && isTouch);
  const isIphone = /\biPhone\b/i.test(ua);
  const isAndroid = /\bAndroid\b/i.test(ua) || /^Android$/i.test(hintPlatform);
  const isWindows = /\bWindows\b/i.test(ua) || /^Windows$/i.test(hintPlatform);
  const isMac = !isIpad && (/\bMacintosh\b|\bMac OS X\b/i.test(ua) || /^macOS$/i.test(hintPlatform));
  const isChromeOs = /\bCrOS\b/i.test(ua) || /^Chrome\s?OS$/i.test(hintPlatform);
  const isLinux = !isAndroid && !isChromeOs && (/\bLinux\b/i.test(ua) || /^Linux$/i.test(hintPlatform));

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
    if (Number.isFinite(majorWin) && majorWin >= 13) {
      osName = "Windows 11";
    } else if (Number.isFinite(majorWin) && majorWin >= 1 && majorWin < 13) {
      osName = "Windows 10";
    } else if (/Windows NT 10\.0/i.test(ua)) {
      osName = "Windows 10/11";
    } else if (/Windows NT 6\.3/i.test(ua)) {
      osName = "Windows 8.1";
    } else if (/Windows NT 6\.1/i.test(ua)) {
      osName = "Windows 7";
    } else {
      osName = "Windows";
    }
    deviceName = deviceType === "mobile" ? "Windows Phone" : `PC ${osName}`;
  } else if (isMac) {
    deviceType = "desktop";
    const verMatch = ua.match(/Mac OS X (\d+)[_.](\d+)/i);
    const hintVerMajor = hintPlatformVersion.split(".")[0];
    if (/^\d+$/.test(hintVerMajor) && Number(hintVerMajor) >= 11) {
      osName = `macOS ${hintVerMajor}`;
    } else if (verMatch && Number(verMatch[1]) >= 11) {
      osName = `macOS ${verMatch[1]}`;
    } else {
      osName = "macOS";
    }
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
  if (/^\d{2,5}×\d{2,5}$/.test(text)) {
    return text;
  }
  return "";
}

async function callSupabaseRecordRpc({
  supabaseUrl,
  supabasePublishableKey,
  accessToken,
  rpcPayload
}) {
  const headers = {
    "Content-Type": "application/json",
    apikey: supabasePublishableKey
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  return fetch(`${supabaseUrl}/rest/v1/rpc/record_device_activity`, {
    method: "POST",
    headers,
    body: JSON.stringify(rpcPayload),
    signal: AbortSignal.timeout(8000)
  });
}

export async function POST(request) {
  const { supabaseUrl, supabasePublishableKey } = getSupabaseServerConfig();
  if (!supabaseUrl || !supabasePublishableKey) {
    return jsonResponse(
      {
        ok: false,
        reason: "server_config_error",
        message: "Konfigurasi Supabase di server belum lengkap."
      },
      500
    );
  }

  const clientIp = getClientIp(request);
  if (!checkRateLimit(clientIp)) {
    return jsonResponse(
      {
        ok: false,
        reason: "rate_limited",
        message: "Terlalu banyak permintaan pembaruan aktivitas."
      },
      429
    );
  }

  let body;
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > 16384) {
      return jsonResponse({ ok: false, reason: "invalid_request" }, 400);
    }
    body = JSON.parse(rawText);
  } catch (_) {
    return jsonResponse({ ok: false, reason: "invalid_json" }, 400);
  }

  const deviceId = cleanText(body?.deviceId, 64);
  if (!DEVICE_ID_RE.test(deviceId)) {
    return jsonResponse({ ok: false, reason: "invalid_device_id" }, 400);
  }

  const rawEvent = cleanText(body?.event, 24).toLowerCase();
  const event = ALLOWED_EVENTS.has(rawEvent) ? rawEvent : "heartbeat";

  const rawPage = cleanText(body?.page, 32).toLowerCase();
  const page = ALLOWED_PAGES.has(rawPage) ? rawPage : "login";

  const authHeader = String(request.headers.get("authorization") || "").trim();
  const authMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken =
    authMatch && authMatch[1].trim().length <= 8192 ? authMatch[1].trim() : "";

  const parsed = parseDeviceInfo(request, body);
  const locationLabel = getLocationLabel(request, clientIp);
  const screenInfo = sanitizeScreenInfo(body?.screen);
  const timezone = cleanText(body?.timezone, 64);
  const language = cleanText(body?.language, 24);

  const rpcPayload = {
    p_device_id: deviceId,
    p_event: event,
    p_device_type: parsed.deviceType,
    p_device_name: parsed.deviceName,
    p_os_name: parsed.osName,
    p_browser_name: parsed.browserName,
    p_browser_version: parsed.browserVersion,
    p_screen_info: screenInfo,
    p_timezone: timezone,
    p_language: language,
    p_page: page,
    p_ip_address: clientIp,
    p_location_label: locationLabel
  };

  try {
    let rpcRes = await callSupabaseRecordRpc({
      supabaseUrl,
      supabasePublishableKey,
      accessToken,
      rpcPayload
    });

    // If an expired JWT was sent on a public/background ping, retry once as anon guest
    if (rpcRes.status === 401 && accessToken) {
      rpcRes = await callSupabaseRecordRpc({
        supabaseUrl,
        supabasePublishableKey,
        accessToken: "",
        rpcPayload
      });
    }

    if (!rpcRes.ok) {
      const errText = await rpcRes.text().catch(() => "");
      console.error(
        "[api/device-activity] Supabase RPC error:",
        rpcRes.status,
        errText.slice(0, 200)
      );
      return jsonResponse({ ok: false, reason: "db_error" }, 502);
    }

    const data = await rpcRes.json().catch(() => ({ ok: true }));
    return jsonResponse(
      {
        ok: true,
        serverTime: data?.server_time || new Date().toISOString()
      },
      200
    );
  } catch (err) {
    console.error("[api/device-activity] Failed recording activity:", err?.message || err);
    return jsonResponse({ ok: false, reason: "network_error" }, 502);
  }
}

export function GET() {
  return jsonResponse(
    {
      ok: false,
      reason: "method_not_allowed",
      message: "Metode tidak diizinkan."
    },
    405
  );
}
