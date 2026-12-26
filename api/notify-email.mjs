import { getEmailProviderConfig, sendNotificationEmails } from "./_lib/mailer.mjs";

const BASE_HEADERS = Object.freeze({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff"
});

const UNIT_META = Object.freeze({
  kabid: {
    key: "kabid",
    label: "Kabid",
    handlerTitle: "Kabid",
    desc: "Penanganan layanan Adminduk (Dafduk, Capil & PIAK)"
  },
  sekretaris: {
    key: "sekretaris",
    label: "Sekretaris Dinas",
    handlerTitle: "Sekretaris Dinas",
    desc: "Koordinasi kualitas pelayanan, antrean & eskalasi"
  },
  kadin: {
    key: "kadin",
    label: "Kepala Dinas",
    handlerTitle: "Kepala Dinas",
    desc: "Keputusan akhir & penyelesaian eskalasi Disdukcapil"
  }
});

const EVENT_COPY = Object.freeze({
  new_ticket: {
    badge: "TIKET BARU MASUK",
    badgeColor: "#2563eb",
    badgeBg: "#eff6ff",
    subjectPrefix: "Tiket Pengaduan Baru",
    headline: "Ada tiket pengaduan baru yang diarahkan ke unit Anda."
  },
  escalation: {
    badge: "ESKALASI TIKET",
    badgeColor: "#b45309",
    badgeBg: "#fffbeb",
    subjectPrefix: "Eskalasi Tiket Pengaduan",
    headline: "Sebuah tiket pengaduan telah dieskalasi ke unit Anda untuk tindak lanjut."
  },
  sanggah: {
    badge: "SANGGAHAN MASUK",
    badgeColor: "#dc2626",
    badgeBg: "#fef2f2",
    subjectPrefix: "Sanggahan Tiket Masuk",
    headline: "Pelapor mengajukan sanggahan yang diarahkan ke unit Anda untuk ditinjau ulang."
  },
  sanggah_escalation: {
    badge: "ESKALASI SANGGAHAN",
    badgeColor: "#dc2626",
    badgeBg: "#fef2f2",
    subjectPrefix: "Eskalasi Sanggahan Tiket",
    headline: "Sanggahan tiket telah dieskalasi ke unit Anda untuk keputusan lanjutan."
  }
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: BASE_HEADERS
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

function resolveUnitKeyFromHandler(handlerName) {
  const raw = String(handlerName || "").trim().toLowerCase();
  if (raw === "kabid" || raw.startsWith("kabid ") || raw.startsWith("kepala bidang")) {
    return "kabid";
  }
  if (raw === "sekretaris" || raw === "sekdin" || raw === "sekretaris dinas") {
    return "sekretaris";
  }
  if (raw === "kadin" || raw === "kepala dinas") {
    return "kadin";
  }
  return "";
}

function resolvePortalBaseUrl(request) {
  const explicit = String(process.env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
  if (explicit && /^https?:\/\//i.test(explicit)) {
    return explicit;
  }

  const origin = String(request.headers.get("origin") || "").trim().replace(/\/+$/, "");
  if (origin && /^https?:\/\//i.test(origin)) {
    return origin;
  }

  const forwardedHost = String(
    request.headers.get("x-forwarded-host") || request.headers.get("host") || ""
  ).trim();
  if (forwardedHost) {
    const proto = String(request.headers.get("x-forwarded-proto") || "").trim().toLowerCase() ||
      (forwardedHost.startsWith("localhost") || forwardedHost.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${forwardedHost}`;
  }

  return "";
}

async function authenticateCaller(request, { supabaseUrl, supabasePublishableKey }) {
  const authHeader = String(request.headers.get("authorization") || "").trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = match ? match[1].trim() : "";

  if (!accessToken || accessToken.length > 8192) {
    return {
      ok: false,
      status: 401,
      reason: "unauthorized",
      message: "Sesi autentikasi tidak ditemukan. Silakan masuk kembali."
    };
  }

  let userRes;
  try {
    userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${accessToken}`
      },
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    console.error("[api/notify-email] Supabase auth verification failed:", err?.message || err);
    return {
      ok: false,
      status: 502,
      reason: "auth_unavailable",
      message: "Gagal memverifikasi sesi pengguna ke Supabase."
    };
  }

  if (!userRes.ok) {
    return {
      ok: false,
      status: 401,
      reason: "unauthorized",
      message: "Sesi autentikasi tidak valid atau sudah berakhir."
    };
  }

  let userData;
  try {
    userData = await userRes.json();
  } catch (_) {
    userData = null;
  }

  const role = String(userData?.app_metadata?.portal_role || "").trim().toLowerCase();
  if (!userData?.id || !role) {
    return {
      ok: false,
      status: 403,
      reason: "invalid_role",
      message: "Akun tidak memiliki peran portal yang valid."
    };
  }

  // Confirm role is active in portal_roles
  try {
    const roleRes = await fetch(
      `${supabaseUrl}/rest/v1/portal_roles?select=role,active&role=eq.${encodeURIComponent(role)}&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: supabasePublishableKey,
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(8000)
      }
    );
    if (!roleRes.ok) {
      return {
        ok: false,
        status: 403,
        reason: "role_check_failed",
        message: "Gagal memeriksa status peran portal."
      };
    }
    const rows = await roleRes.json();
    const roleRow = Array.isArray(rows) ? rows[0] : null;
    if (!roleRow || !roleRow.active) {
      return {
        ok: false,
        status: 403,
        reason: "role_inactive",
        message: "Peran pengguna sedang nonaktif."
      };
    }
  } catch (err) {
    console.error("[api/notify-email] Failed checking portal_roles:", err?.message || err);
    return {
      ok: false,
      status: 502,
      reason: "db_unavailable",
      message: "Gagal menghubungi database peran Supabase."
    };
  }

  return {
    ok: true,
    userId: userData.id,
    role,
    accessToken
  };
}

async function supabaseRestGet(pathAndQuery, accessToken, { supabaseUrl, supabasePublishableKey }) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${pathAndQuery}`, {
    method: "GET",
    headers: {
      apikey: supabasePublishableKey,
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json"
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Supabase REST error (${res.status}): ${errText.slice(0, 200)}`);
  }

  return res.json();
}

function buildTicketEmailContent({ complaint, unitMeta, eventType, actionNote, portalUrl }) {
  const copy = EVENT_COPY[eventType] || EVENT_COPY.new_ticket;
  const ticketId = String(complaint.id || "-");
  const pelapor = String(complaint.pelapor || "-");
  const kategori = String(complaint.kategori_label || complaint.kategori || "Layanan Adminduk");
  const waktuLapor = String(complaint.waktu_lapor || complaint.created_at_display || "-");
  const status = String(complaint.status || "Proses");
  const detailRaw = String(complaint.detail || "").trim();
  const detailSnippet =
    detailRaw.length > 600 ? `${detailRaw.slice(0, 597).trimEnd()}...` : detailRaw || "-";
  const noteRaw = String(actionNote || "").trim();
  const noteSnippet = noteRaw.length > 500 ? `${noteRaw.slice(0, 497).trimEnd()}...` : noteRaw;
  const dashboardUrl = portalUrl ? `${portalUrl}/pengaduan.html` : "";

  const subject = `[${ticketId}] ${copy.subjectPrefix} — Unit ${unitMeta.label}`;

  const textLines = [
    `SISTEM PENGADUAN DISDUKCAPIL KOTA PONTIANAK`,
    `${copy.badge}`,
    "",
    `Yth. Unit ${unitMeta.label},`,
    copy.headline,
    "",
    `Nomor Tiket   : ${ticketId}`,
    `Unit Tujuan   : ${unitMeta.label}`,
    `Status Tiket  : ${status}`,
    `Kategori      : ${kategori}`,
    `Pelapor       : ${pelapor}`,
    `Waktu Melapor : ${waktuLapor}`,
    "",
    "Rincian Keluhan:",
    detailSnippet
  ];

  if (noteSnippet) {
    textLines.push("", "Catatan Tambahan:", noteSnippet);
  }

  if (dashboardUrl) {
    textLines.push("", `Buka Portal Pengaduan: ${dashboardUrl}`);
  }

  textLines.push(
    "",
    "---",
    "Email ini dikirim otomatis oleh Sistem Pengaduan Disdukcapil Kota Pontianak karena alamat email Anda terdaftar pada unit ini."
  );

  const noteBlockHtml = noteSnippet
    ? `
      <div style="margin-top:16px;padding:12px 14px;background:#f8fafc;border-left:3px solid ${copy.badgeColor};border-radius:6px;">
        <div style="font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">Catatan Eskalasi / Sanggahan</div>
        <div style="font-size:13px;line-height:1.55;color:#1e293b;white-space:pre-line;">${escapeHtml(noteSnippet)}</div>
      </div>
    `
    : "";

  const ctaHtml = dashboardUrl
    ? `
      <div style="margin-top:24px;">
        <a href="${escapeHtml(dashboardUrl)}" target="_blank" rel="noopener noreferrer"
           style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;border-radius:6px;">
          Buka Portal Pengaduan
        </a>
      </div>
    `
    : "";

  const html = `<!DOCTYPE html>
<html lang="id">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="padding:20px 24px;background:#0f172a;color:#f8fafc;">
      <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#94a3b8;font-weight:600;">Disdukcapil Kota Pontianak</div>
      <div style="font-size:18px;font-weight:600;margin-top:4px;">Sistem Pengaduan Layanan Adminduk</div>
    </div>
    <div style="padding:24px;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.04em;color:${copy.badgeColor};background:${copy.badgeBg};border:1px solid ${copy.badgeColor}33;">
        ${escapeHtml(copy.badge)}
      </span>
      <h2 style="margin:14px 0 6px;font-size:16px;line-height:1.4;color:#0f172a;">
        Yth. Unit ${escapeHtml(unitMeta.label)}
      </h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#334155;">
        ${escapeHtml(copy.headline)}
      </p>

      <table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;font-size:13px;">
        <tr>
          <td style="padding:9px 12px;background:#f8fafc;color:#64748b;width:36%;border-bottom:1px solid #e2e8f0;">Nomor Tiket</td>
          <td style="padding:9px 12px;color:#0f172a;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;border-bottom:1px solid #e2e8f0;">${escapeHtml(ticketId)}</td>
        </tr>
        <tr>
          <td style="padding:9px 12px;background:#f8fafc;color:#64748b;border-bottom:1px solid #e2e8f0;">Unit Tujuan</td>
          <td style="padding:9px 12px;color:#0f172a;font-weight:600;border-bottom:1px solid #e2e8f0;">${escapeHtml(unitMeta.label)}</td>
        </tr>
        <tr>
          <td style="padding:9px 12px;background:#f8fafc;color:#64748b;border-bottom:1px solid #e2e8f0;">Status Tiket</td>
          <td style="padding:9px 12px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(status)}</td>
        </tr>
        <tr>
          <td style="padding:9px 12px;background:#f8fafc;color:#64748b;border-bottom:1px solid #e2e8f0;">Kategori Layanan</td>
          <td style="padding:9px 12px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(kategori)}</td>
        </tr>
        <tr>
          <td style="padding:9px 12px;background:#f8fafc;color:#64748b;border-bottom:1px solid #e2e8f0;">Nama Pelapor</td>
          <td style="padding:9px 12px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(pelapor)}</td>
        </tr>
        <tr>
          <td style="padding:9px 12px;background:#f8fafc;color:#64748b;">Waktu Melapor</td>
          <td style="padding:9px 12px;color:#0f172a;">${escapeHtml(waktuLapor)}</td>
        </tr>
      </table>

      <div style="margin-top:16px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;">
        <div style="font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">Rincian Keluhan</div>
        <div style="font-size:13px;line-height:1.55;color:#1e293b;white-space:pre-line;">${escapeHtml(detailSnippet)}</div>
      </div>

      ${noteBlockHtml}
      ${ctaHtml}
    </div>
    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;line-height:1.5;color:#64748b;">
      Email notifikasi otomatis dari Sistem Pengaduan Disdukcapil Kota Pontianak. Anda menerima email ini karena alamat email Anda terdaftar sebagai penerima notifikasi untuk unit ${escapeHtml(unitMeta.label)}.
    </div>
  </div>
</body>
</html>`;

  return {
    subject,
    text: textLines.join("\n"),
    html
  };
}

function buildTestEmailContent({ recipientRow, unitMeta, portalUrl }) {
  const recipientName = String(recipientRow.recipient_name || "").trim();
  const greetingName = recipientName ? `${recipientName} (${unitMeta.label})` : `Unit ${unitMeta.label}`;
  const sentAt = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Pontianak",
    dateStyle: "medium",
    timeStyle: "short"
  });
  const dashboardUrl = portalUrl ? `${portalUrl}/pengaduan.html` : "";

  const subject = `[Tes Notifikasi] Portal Pengaduan — Unit ${unitMeta.label}`;
  const text = [
    "SISTEM PENGADUAN DISDUKCAPIL KOTA PONTIANAK",
    "TES NOTIFIKASI EMAIL",
    "",
    `Yth. ${greetingName},`,
    "",
    `Ini adalah email uji coba untuk memastikan alamat email ${recipientRow.email} berhasil terhubung dengan notifikasi tiket unit ${unitMeta.label}.`,
    "",
    `Waktu Pengiriman : ${sentAt} WIB`,
    `Unit Terdaftar   : ${unitMeta.label}`,
    "",
    "Jika Anda menerima email ini, maka setiap tiket baru, eskalasi, atau sanggahan yang masuk ke unit Anda akan otomatis dikirim ke alamat email ini.",
    ...(dashboardUrl ? ["", `Portal Pengaduan: ${dashboardUrl}`] : [])
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="id">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="padding:20px 24px;background:#0f172a;color:#f8fafc;">
      <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#94a3b8;font-weight:600;">Disdukcapil Kota Pontianak</div>
      <div style="font-size:18px;font-weight:600;margin-top:4px;">Tes Notifikasi Email</div>
    </div>
    <div style="padding:24px;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;color:#15803d;background:#f0fdf4;border:1px solid #15803d33;">
        KONEKSI EMAIL BERHASIL
      </span>
      <h2 style="margin:14px 0 8px;font-size:16px;color:#0f172a;">Yth. ${escapeHtml(greetingName)}</h2>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#334155;">
        Alamat email <strong>${escapeHtml(recipientRow.email)}</strong> telah aktif sebagai penerima notifikasi tiket untuk unit <strong>${escapeHtml(unitMeta.label)}</strong>.
      </p>
      <p style="margin:0;font-size:13px;line-height:1.55;color:#475569;">
        Setiap ada tiket pengaduan baru, eskalasi, atau sanggahan yang diarahkan ke unit ${escapeHtml(unitMeta.label)}, notifikasi akan dikirim otomatis ke alamat ini.
      </p>
      <div style="margin-top:16px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:12px;color:#64748b;">
        Waktu kirim: ${escapeHtml(sentAt)} WIB
      </div>
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

export async function GET(request) {
  const sbConfig = getSupabaseServerConfig();
  if (!sbConfig.supabaseUrl || !sbConfig.supabasePublishableKey) {
    return jsonResponse(
      { ok: false, reason: "server_config_error", message: "Konfigurasi Supabase di server belum lengkap." },
      500
    );
  }

  const auth = await authenticateCaller(request, sbConfig);
  if (!auth.ok) {
    return jsonResponse({ ok: false, reason: auth.reason, message: auth.message }, auth.status);
  }

  const providerConfig = getEmailProviderConfig();
  return jsonResponse(
    {
      ok: true,
      configured: providerConfig.configured,
      provider: providerConfig.provider,
      providerLabel: providerConfig.providerLabel
    },
    200
  );
}

export async function POST(request) {
  const sbConfig = getSupabaseServerConfig();
  if (!sbConfig.supabaseUrl || !sbConfig.supabasePublishableKey) {
    console.error("[api/notify-email] Missing Supabase environment variables.");
    return jsonResponse(
      { ok: false, reason: "server_config_error", message: "Konfigurasi Supabase di server belum lengkap." },
      500
    );
  }

  const auth = await authenticateCaller(request, sbConfig);
  if (!auth.ok) {
    return jsonResponse({ ok: false, reason: auth.reason, message: auth.message }, auth.status);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse(
      { ok: false, reason: "invalid_request", message: "Payload permintaan tidak valid." },
      400
    );
  }

  const mode = String(body?.mode || "ticket").trim().toLowerCase();
  const portalUrl = resolvePortalBaseUrl(request);

  if (mode === "test") {
    const emailId = Number.parseInt(String(body?.emailId || ""), 10);
    if (!Number.isFinite(emailId) || emailId <= 0) {
      return jsonResponse(
        { ok: false, reason: "invalid_email_id", message: "ID email penerima tidak valid." },
        400
      );
    }

    let rows;
    try {
      rows = await supabaseRestGet(
        `unit_notification_emails?select=id,unit_role,email,recipient_name,active&id=eq.${emailId}&limit=1`,
        auth.accessToken,
        sbConfig
      );
    } catch (err) {
      console.error("[api/notify-email] Failed reading recipient for test:", err?.message || err);
      return jsonResponse(
        { ok: false, reason: "db_error", message: "Gagal mengambil data email penerima dari database." },
        502
      );
    }

    const recipientRow = Array.isArray(rows) ? rows[0] : null;
    if (!recipientRow) {
      return jsonResponse(
        { ok: false, reason: "not_found", message: "Data email penerima tidak ditemukan." },
        404
      );
    }

    if (auth.role !== "admin" && auth.role !== recipientRow.unit_role) {
      return jsonResponse(
        { ok: false, reason: "forbidden", message: "Anda hanya dapat menguji email yang terdaftar pada unit Anda." },
        403
      );
    }

    const unitMeta = UNIT_META[recipientRow.unit_role];
    if (!unitMeta) {
      return jsonResponse(
        { ok: false, reason: "invalid_unit", message: "Unit tujuan tidak valid." },
        400
      );
    }

    const providerConfig = getEmailProviderConfig();
    if (!providerConfig.configured) {
      return jsonResponse(
        {
          ok: false,
          reason: "email_not_configured",
          message:
            "Layanan pengirim email di server belum diatur. Atur GMAIL_USER dan GMAIL_APP_PASSWORD (atau BREVO_API_KEY / RESEND_API_KEY) di .env.local atau Vercel Environment Variables."
        },
        503
      );
    }

    const message = buildTestEmailContent({ recipientRow, unitMeta, portalUrl });
    try {
      const result = await sendNotificationEmails(
        [{ email: recipientRow.email, name: recipientRow.recipient_name }],
        message
      );
      if (result.sent.length === 0) {
        const firstErr = result.failed[0]?.error || "Gagal mengirim email uji coba.";
        console.error("[api/notify-email] Test email delivery failed:", firstErr);
        return jsonResponse(
          {
            ok: false,
            reason: "delivery_failed",
            message: `Gagal mengirim email uji coba: ${firstErr}`
          },
          502
        );
      }

      return jsonResponse(
        {
          ok: true,
          mode: "test",
          sentCount: result.sent.length,
          recipient: recipientRow.email,
          unitRole: recipientRow.unit_role,
          unitLabel: unitMeta.label,
          providerLabel: result.providerLabel
        },
        200
      );
    } catch (err) {
      console.error("[api/notify-email] Test email exception:", err?.message || err);
      return jsonResponse(
        {
          ok: false,
          reason: "delivery_failed",
          message: `Gagal mengirim email uji coba: ${err?.message || "Terjadi kesalahan koneksi email."}`
        },
        502
      );
    }
  }

  if (mode !== "ticket") {
    return jsonResponse(
      { ok: false, reason: "invalid_mode", message: "Mode notifikasi tidak valid." },
      400
    );
  }

  const ticketId = String(body?.ticketId || "").trim();
  const eventTypeRaw = String(body?.eventType || "new_ticket").trim().toLowerCase();
  const eventType = EVENT_COPY[eventTypeRaw] ? eventTypeRaw : "new_ticket";
  const actionNote = String(body?.actionNote || "").trim().slice(0, 600);

  if (!ticketId || ticketId.length > 64) {
    return jsonResponse(
      { ok: false, reason: "invalid_ticket_id", message: "Nomor tiket tidak valid." },
      400
    );
  }

  // Verify ticket directly from Supabase (prevents arbitrary spoofed payloads)
  let ticketRows;
  try {
    ticketRows = await supabaseRestGet(
      `complaints?select=id,pelapor,waktu_lapor,created_at_display,kategori,kategori_label,tujuan_awal,posisi_saat_ini,status,detail&id=eq.${encodeURIComponent(ticketId)}&limit=1`,
      auth.accessToken,
      sbConfig
    );
  } catch (err) {
    console.error("[api/notify-email] Failed reading complaint:", err?.message || err);
    return jsonResponse(
      { ok: false, reason: "db_error", message: "Gagal mengambil data tiket dari Supabase." },
      502
    );
  }

  const complaint = Array.isArray(ticketRows) ? ticketRows[0] : null;
  if (!complaint) {
    return jsonResponse(
      { ok: false, reason: "ticket_not_found", message: "Tiket pengaduan tidak ditemukan." },
      404
    );
  }

  const targetUnitKey = resolveUnitKeyFromHandler(complaint.posisi_saat_ini);
  const unitMeta = UNIT_META[targetUnitKey];
  if (!unitMeta) {
    return jsonResponse(
      { ok: false, reason: "invalid_unit", message: "Unit penangan tiket tidak dikenali." },
      400
    );
  }

  let recipientRows;
  try {
    recipientRows = await supabaseRestGet(
      `unit_notification_emails?select=id,email,recipient_name&unit_role=eq.${encodeURIComponent(targetUnitKey)}&active=eq.true&order=id.asc`,
      auth.accessToken,
      sbConfig
    );
  } catch (err) {
    console.error("[api/notify-email] Failed reading unit recipients:", err?.message || err);
    return jsonResponse(
      { ok: false, reason: "db_error", message: "Gagal mengambil daftar email penerima unit." },
      502
    );
  }

  const activeRecipients = Array.isArray(recipientRows) ? recipientRows : [];
  if (activeRecipients.length === 0) {
    return jsonResponse(
      {
        ok: true,
        skipped: true,
        reason: "no_recipients",
        ticketId: complaint.id,
        unitRole: targetUnitKey,
        unitLabel: unitMeta.label,
        sentCount: 0
      },
      200
    );
  }

  const providerConfig = getEmailProviderConfig();
  if (!providerConfig.configured) {
    return jsonResponse(
      {
        ok: false,
        reason: "email_not_configured",
        ticketId: complaint.id,
        unitRole: targetUnitKey,
        unitLabel: unitMeta.label,
        recipientCount: activeRecipients.length,
        sentCount: 0,
        message: "Layanan pengirim email server belum dikonfigurasi."
      },
      200
    );
  }

  const message = buildTicketEmailContent({
    complaint,
    unitMeta,
    eventType,
    actionNote,
    portalUrl
  });

  try {
    const result = await sendNotificationEmails(
      activeRecipients.map((r) => ({ email: r.email, name: r.recipient_name })),
      message
    );

    if (result.failed.length > 0) {
      console.error("[api/notify-email] Some ticket notification deliveries failed:", {
        ticketId: complaint.id,
        unitRole: targetUnitKey,
        failed: result.failed
      });
    }

    return jsonResponse(
      {
        ok: result.sent.length > 0,
        partial: Boolean(result.partial),
        ticketId: complaint.id,
        unitRole: targetUnitKey,
        unitLabel: unitMeta.label,
        sentCount: result.sent.length,
        failedCount: result.failed.length,
        providerLabel: result.providerLabel,
        ...(result.sent.length === 0
          ? {
              reason: "delivery_failed",
              message: result.failed[0]?.error || "Gagal mengirim email notifikasi."
            }
          : {})
      },
      result.sent.length > 0 ? 200 : 502
    );
  } catch (err) {
    console.error("[api/notify-email] Ticket notification exception:", err?.message || err);
    return jsonResponse(
      {
        ok: false,
        reason: "delivery_failed",
        ticketId: complaint.id,
        unitRole: targetUnitKey,
        unitLabel: unitMeta.label,
        sentCount: 0,
        message: err?.message || "Gagal mengirim email notifikasi."
      },
      502
    );
  }
}
