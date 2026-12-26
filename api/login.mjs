const ROLE_EMAILS = Object.freeze({
  admin: "admin@pengaduan.disdukcapil.id",
  petugas: "petugas@pengaduan.disdukcapil.id",
  kabid: "kabid@pengaduan.disdukcapil.id",
  sekretaris: "sekretaris@pengaduan.disdukcapil.id",
  kadin: "kadin@pengaduan.disdukcapil.id"
});

const GOOGLE_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";
const GOOGLE_TEST_SECRET_KEY = "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe";
const MAX_PASSWORD_LENGTH = 64;
const MAX_TOKEN_LENGTH = 4096;

const BASE_HEADERS = Object.freeze({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff"
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: BASE_HEADERS
  });
}

function getClientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "";
}

function normalizeHostname(rawHost) {
  const host = String(rawHost || "").trim().toLowerCase();
  if (!host) return "";
  // Strip IPv6 brackets or :port suffix
  if (host.startsWith("[")) {
    const closing = host.indexOf("]");
    return closing > 0 ? host.slice(1, closing) : host;
  }
  return host.replace(/:\d+$/, "");
}

function isAllowedRecaptchaHostname(verifiedHostname, request) {
  const verified = normalizeHostname(verifiedHostname);
  if (!verified) return true;

  const extraAllowed = String(process.env.RECAPTCHA_ALLOWED_HOSTNAMES || "")
    .split(",")
    .map((item) => normalizeHostname(item))
    .filter(Boolean);

  if (extraAllowed.includes(verified)) {
    return true;
  }

  const requestHost = normalizeHostname(
    request.headers.get("x-forwarded-host") || request.headers.get("host")
  );
  if (!requestHost) return true;
  if (verified === requestHost) return true;

  const localHosts = new Set(["localhost", "127.0.0.1"]);
  if (localHosts.has(verified) && localHosts.has(requestHost)) {
    return true;
  }

  return false;
}

async function verifyRecaptchaToken(token, request, secretKey) {
  const params = new URLSearchParams();
  params.set("secret", secretKey);
  params.set("response", token);

  const clientIp = getClientIp(request);
  if (clientIp) {
    params.set("remoteip", clientIp);
  }

  let verifyRes;
  try {
    verifyRes = await fetch(GOOGLE_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: params.toString(),
      signal: AbortSignal.timeout(8000)
    });
  } catch (error) {
    console.error("[api/login] reCAPTCHA verification request failed:", error?.message || error);
    return {
      ok: false,
      status: 502,
      reason: "recaptcha_unavailable",
      message: "Gagal menghubungi server verifikasi reCAPTCHA. Silakan coba lagi."
    };
  }

  if (!verifyRes.ok) {
    console.error("[api/login] Google siteverify returned HTTP status:", verifyRes.status);
    return {
      ok: false,
      status: 502,
      reason: "recaptcha_unavailable",
      message: "Layanan verifikasi reCAPTCHA sedang tidak tersedia. Silakan coba lagi."
    };
  }

  let verifyData;
  try {
    verifyData = await verifyRes.json();
  } catch (error) {
    console.error("[api/login] Invalid JSON from Google siteverify:", error?.message || error);
    return {
      ok: false,
      status: 502,
      reason: "recaptcha_unavailable",
      message: "Respons server reCAPTCHA tidak valid. Silakan coba lagi."
    };
  }

  const errorCodes = Array.isArray(verifyData?.["error-codes"])
    ? verifyData["error-codes"]
    : [];

  if (!verifyData?.success) {
    console.warn("[api/login] reCAPTCHA verification rejected:", errorCodes);

    if (
      errorCodes.includes("missing-input-secret") ||
      errorCodes.includes("invalid-input-secret")
    ) {
      console.error("[api/login] Invalid RECAPTCHA_SECRET_KEY configuration on server.");
      return {
        ok: false,
        status: 500,
        reason: "server_config_error",
        message: "Konfigurasi reCAPTCHA di server belum valid. Hubungi administrator."
      };
    }

    if (errorCodes.includes("timeout-or-duplicate")) {
      return {
        ok: false,
        status: 400,
        reason: "recaptcha_expired",
        message: "Verifikasi reCAPTCHA sudah kedaluwarsa atau pernah digunakan. Silakan centang ulang."
      };
    }

    return {
      ok: false,
      status: 400,
      reason: "recaptcha_failed",
      message: "Verifikasi reCAPTCHA gagal. Silakan centang ulang kotak verifikasi."
    };
  }

  const isGoogleTestKey = secretKey === GOOGLE_TEST_SECRET_KEY;
  if (isGoogleTestKey) {
    if (process.env.VERCEL_ENV === "production") {
      console.warn(
        "[api/login] Production is using Google's official reCAPTCHA test key. Replace RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY with production keys."
      );
    }
  } else if (!isAllowedRecaptchaHostname(verifyData.hostname, request)) {
    console.warn("[api/login] reCAPTCHA hostname mismatch:", {
      verifiedHostname: verifyData.hostname,
      requestHost: request.headers.get("x-forwarded-host") || request.headers.get("host")
    });
    return {
      ok: false,
      status: 403,
      reason: "recaptcha_hostname_mismatch",
      message: "Domain verifikasi reCAPTCHA tidak sesuai. Silakan muat ulang halaman."
    };
  }

  return { ok: true };
}

export async function POST(request) {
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
  const recaptchaSecretKey = String(process.env.RECAPTCHA_SECRET_KEY || "").trim();

  if (!supabaseUrl || !supabasePublishableKey || !recaptchaSecretKey) {
    console.error("[api/login] Missing required server environment variables:", {
      hasSupabaseUrl: Boolean(supabaseUrl),
      hasSupabasePublishableKey: Boolean(supabasePublishableKey),
      hasRecaptchaSecretKey: Boolean(recaptchaSecretKey)
    });
    return jsonResponse(
      {
        ok: false,
        reason: "server_config_error",
        message: "Konfigurasi autentikasi atau reCAPTCHA di server belum lengkap."
      },
      500
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse(
      {
        ok: false,
        reason: "invalid_request",
        message: "Permintaan login tidak valid."
      },
      400
    );
  }

  const normalizedRole = String(body?.role || "").trim().toLowerCase();
  const email = ROLE_EMAILS[normalizedRole] || "";
  const password = typeof body?.password === "string" ? body.password : "";
  const recaptchaToken = typeof body?.recaptchaToken === "string" ? body.recaptchaToken.trim() : "";

  if (!email) {
    return jsonResponse(
      {
        ok: false,
        reason: "invalid_role",
        message: "Peran yang dipilih tidak valid."
      },
      400
    );
  }

  if (!recaptchaToken || recaptchaToken.length > MAX_TOKEN_LENGTH) {
    return jsonResponse(
      {
        ok: false,
        reason: "recaptcha_required",
        message: "Silakan selesaikan verifikasi reCAPTCHA terlebih dahulu."
      },
      400
    );
  }

  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return jsonResponse(
      {
        ok: false,
        reason: "invalid_credentials",
        message: "Kata sandi tidak sesuai."
      },
      401
    );
  }

  const captchaCheck = await verifyRecaptchaToken(recaptchaToken, request, recaptchaSecretKey);
  if (!captchaCheck.ok) {
    return jsonResponse(
      {
        ok: false,
        reason: captchaCheck.reason,
        message: captchaCheck.message
      },
      captchaCheck.status
    );
  }

  let authRes;
  try {
    authRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: supabasePublishableKey
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    console.error("[api/login] Supabase Auth request failed:", error?.message || error);
    return jsonResponse(
      {
        ok: false,
        reason: "network_error",
        message: "Tidak dapat terhubung ke server Supabase. Coba lagi beberapa saat."
      },
      502
    );
  }

  let authData = null;
  try {
    authData = await authRes.json();
  } catch (_) {
    authData = null;
  }

  if (!authRes.ok) {
    if (authRes.status === 429) {
      return jsonResponse(
        {
          ok: false,
          reason: "rate_limited",
          message: "Terlalu banyak permintaan masuk ke server. Tunggu sebentar lalu coba lagi."
        },
        429
      );
    }

    if (authRes.status >= 500) {
      console.error("[api/login] Supabase Auth returned 5xx:", authRes.status);
      return jsonResponse(
        {
          ok: false,
          reason: "network_error",
          message: "Layanan autentikasi Supabase sedang mengalami gangguan. Silakan coba lagi."
        },
        502
      );
    }

    return jsonResponse(
      {
        ok: false,
        reason: "invalid_credentials",
        message: "Kata sandi tidak sesuai."
      },
      401
    );
  }

  if (!authData?.access_token || !authData?.refresh_token || !authData?.user?.id) {
    console.error("[api/login] Incomplete Supabase Auth session payload.");
    return jsonResponse(
      {
        ok: false,
        reason: "network_error",
        message: "Respons sesi autentikasi tidak lengkap. Silakan coba lagi."
      },
      502
    );
  }

  return jsonResponse(
    {
      ok: true,
      session: {
        access_token: authData.access_token,
        refresh_token: authData.refresh_token
      },
      user: {
        id: authData.user.id
      }
    },
    200
  );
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
