import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { parseBool } from "./config.mjs";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SMTP_TIMEOUT_MS = 12000;
const FREE_CONSUMER_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.id",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com"
]);

function isFreeConsumerEmail(email) {
  const domain = String(email || "").split("@")[1]?.trim().toLowerCase() || "";
  return FREE_CONSUMER_DOMAINS.has(domain);
}

function stripHeaderControls(value) {
  return String(value ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .trim();
}

function encodeMimeHeaderWord(text) {
  const clean = stripHeaderControls(text);
  if (!clean) return "";
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function formatAddressHeader(email, displayName = "") {
  const cleanEmail = stripHeaderControls(email).toLowerCase();
  const cleanName = stripHeaderControls(displayName).replace(/["\\]/g, "");
  if (!cleanName) return cleanEmail;
  const encodedName = encodeMimeHeaderWord(cleanName);
  if (encodedName.startsWith("=?UTF-8?B?")) {
    return `${encodedName} <${cleanEmail}>`;
  }
  return `"${encodedName}" <${cleanEmail}>`;
}

function wrapBase64(text) {
  const b64 = Buffer.from(String(text ?? ""), "utf8").toString("base64");
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join("\r\n");
}

function buildMimeMessage({ fromEmail, fromName, toEmail, toName, subject, text, html }) {
  const boundary = `----=_PortalPengaduan_${crypto.randomBytes(12).toString("hex")}`;
  const domain = (fromEmail.split("@")[1] || "disdukcapil.pontianak.go.id")
    .replace(/[^a-z0-9.-]/gi, "")
    .toLowerCase();
  const messageId = `<${crypto.randomUUID()}@${domain || "localhost"}>`;

  const headers = [
    `From: ${formatAddressHeader(fromEmail, fromName)}`,
    `Reply-To: ${formatAddressHeader(fromEmail, fromName)}`,
    `To: ${formatAddressHeader(toEmail, toName)}`,
    `Subject: ${encodeMimeHeaderWord(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "Auto-Submitted: auto-generated",
    "X-Auto-Response-Suppress: All"
  ];

  const parts = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(text || ""),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(html || text || ""),
    `--${boundary}--`,
    ""
  ];

  return `${headers.join("\r\n")}\r\n\r\n${parts.join("\r\n")}`;
}

export function getEmailProviderConfig(env = process.env) {
  // In local intranet mode, email outbound delivery is OFF unless EMAIL_ENABLED=true
  if (!parseBool(env.EMAIL_ENABLED, false)) {
    return {
      configured: false,
      localOfflineMode: true,
      provider: "offline",
      providerLabel: "Mode Intranet Lokal (Email Keluar Nonaktif)"
    };
  }

  const fromName = stripHeaderControls(
    env.EMAIL_FROM_NAME || env.SMTP_FROM_NAME || "Portal Pengaduan Disdukcapil"
  );

  // 1. SMTP (supports both Gmail/Internet SMTP and local office SMTP relay)
  const gmailUser = stripHeaderControls(env.GMAIL_USER || "");
  const gmailPass = String(env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "").trim();

  const smtpHostRaw = stripHeaderControls(env.SMTP_HOST || "");
  const smtpUser = stripHeaderControls(env.SMTP_USER || gmailUser);
  const smtpPass = String(env.SMTP_PASS || "").trim() || gmailPass;
  const allowInsecureLocal = parseBool(env.SMTP_ALLOW_INSECURE_LOCAL, false);

  if (smtpHostRaw || (smtpUser && smtpPass)) {
    const host = smtpHostRaw || "smtp.gmail.com";
    const parsedPort = Number.parseInt(String(env.SMTP_PORT || ""), 10);
    const port =
      Number.isFinite(parsedPort) && parsedPort > 0
        ? parsedPort
        : allowInsecureLocal
          ? 25
          : 465;
    const secureEnv = String(env.SMTP_SECURE || "").trim().toLowerCase();
    const secure =
      secureEnv === "true" || secureEnv === "1"
        ? true
        : secureEnv === "false" || secureEnv === "0"
          ? false
          : port === 465;
    const fromEmail = stripHeaderControls(
      env.EMAIL_FROM || env.SMTP_FROM || smtpUser
    ).toLowerCase();

    const hasAuth = Boolean(smtpUser && smtpPass);
    if (EMAIL_REGEX.test(fromEmail) && (hasAuth || allowInsecureLocal)) {
      const isGmail = host.toLowerCase().includes("gmail.com");
      return {
        configured: true,
        localOfflineMode: false,
        provider: "smtp",
        providerLabel: isGmail ? "Gmail SMTP" : `SMTP (${host})`,
        host,
        port,
        secure,
        allowInsecureLocal,
        user: smtpUser,
        pass: smtpPass,
        fromEmail,
        fromName
      };
    }
  }

  // 2. Brevo Transactional Email API
  const brevoApiKey = String(env.BREVO_API_KEY || "").trim();
  const defaultFrom = stripHeaderControls(env.EMAIL_FROM || "").toLowerCase();
  if (brevoApiKey && EMAIL_REGEX.test(defaultFrom)) {
    return {
      configured: true,
      localOfflineMode: false,
      provider: "brevo",
      providerLabel: "Brevo API",
      apiKey: brevoApiKey,
      fromEmail: defaultFrom,
      fromName,
      freeDomainRelayWarning: isFreeConsumerEmail(defaultFrom)
    };
  }

  // 3. Resend API
  const resendApiKey = String(env.RESEND_API_KEY || "").trim();
  if (resendApiKey && EMAIL_REGEX.test(defaultFrom)) {
    return {
      configured: true,
      localOfflineMode: false,
      provider: "resend",
      providerLabel: "Resend API",
      apiKey: resendApiKey,
      fromEmail: defaultFrom,
      fromName,
      freeDomainRelayWarning: isFreeConsumerEmail(defaultFrom)
    };
  }

  return {
    configured: false,
    localOfflineMode: false,
    provider: "none",
    providerLabel: "Belum dikonfigurasi"
  };
}

class SmtpSession {
  constructor(socket, timeoutMs = SMTP_TIMEOUT_MS) {
    this.socket = socket;
    this.timeoutMs = timeoutMs;
    this.buffer = "";
    this.pendingLines = [];
    this._queuedResponses = [];
    this.waiter = null;
    this.closed = false;
    this.lastError = null;
    this._bindSocket(socket);
  }

  _bindSocket(socket) {
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.setTimeout(this.timeoutMs);

    this._onData = (chunk) => {
      this.buffer += chunk;
      let idx = this.buffer.indexOf("\n");
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, "");
        this.buffer = this.buffer.slice(idx + 1);
        this._handleLine(line);
        idx = this.buffer.indexOf("\n");
      }
    };

    this._onError = (err) => {
      this.lastError = err;
      this.closed = true;
      if (this.waiter) {
        const { reject } = this.waiter;
        this.waiter = null;
        reject(err);
      }
    };

    this._onTimeout = () => {
      const err = new Error("Koneksi SMTP melebihi batas waktu (timeout).");
      this._onError(err);
      try {
        socket.destroy();
      } catch (_) {
        // ignore
      }
    };

    this._onClose = () => {
      this.closed = true;
      if (this.waiter) {
        const { reject } = this.waiter;
        this.waiter = null;
        reject(this.lastError || new Error("Koneksi SMTP ditutup secara tak terduga."));
      }
    };

    socket.on("data", this._onData);
    socket.on("error", this._onError);
    socket.on("timeout", this._onTimeout);
    socket.on("close", this._onClose);
    socket.resume();
  }

  _unbindSocket() {
    if (!this.socket) return;
    this.socket.off("data", this._onData);
    this.socket.off("error", this._onError);
    this.socket.off("timeout", this._onTimeout);
    this.socket.off("close", this._onClose);
  }

  _handleLine(line) {
    this.pendingLines.push(line);
    if (/^\d{3}(?: |$)/.test(line)) {
      const lines = this.pendingLines.splice(0, this.pendingLines.length);
      const code = Number.parseInt(line.slice(0, 3), 10);
      const response = { code, lines, message: lines.join(" | ") };
      if (this.waiter) {
        const { resolve } = this.waiter;
        this.waiter = null;
        resolve(response);
      } else {
        this._queuedResponses.push(response);
      }
    }
  }

  readResponse() {
    if (this._queuedResponses.length > 0) {
      return Promise.resolve(this._queuedResponses.shift());
    }
    if (this.closed) {
      return Promise.reject(this.lastError || new Error("Koneksi SMTP sudah tertutup."));
    }
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject };
    });
  }

  writeRaw(payload) {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(this.lastError || new Error("Koneksi SMTP sudah tertutup."));
        return;
      }
      this.socket.write(payload, "utf8", (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  async command(cmd, expectedCodes) {
    await this.writeRaw(`${cmd}\r\n`);
    const resp = await this.readResponse();
    if (expectedCodes && !expectedCodes.includes(resp.code)) {
      const err = new Error(`SMTP error (${resp.code}): ${resp.message}`);
      err.smtpCode = resp.code;
      throw err;
    }
    return resp;
  }

  async upgradeToTls(servername, rejectUnauthorized = true) {
    const rawSocket = this.socket;
    this._unbindSocket();
    this.buffer = "";
    this.pendingLines = [];
    this._queuedResponses = [];

    const tlsSocket = await new Promise((resolve, reject) => {
      const tlsOpts = {
        socket: rawSocket,
        rejectUnauthorized,
        ...(!net.isIP(servername) ? { servername } : {})
      };
      const upgraded = tls.connect(tlsOpts, () => resolve(upgraded));
      upgraded.once("error", reject);
    });

    this._bindSocket(tlsSocket);
  }

  async close() {
    if (!this.closed) {
      try {
        await this.writeRaw("QUIT\r\n");
      } catch (_) {
        // ignore
      }
    }
    try {
      this.socket.end();
      this.socket.destroy();
    } catch (_) {
      // ignore
    }
  }
}

async function openSmtpConnection(config, { rejectUnauthorized = true } = {}) {
  const socket = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        conn.destroy();
      } catch (_) {
        // ignore
      }
      reject(new Error(`Gagal terhubung ke server SMTP ${config.host}:${config.port} (timeout).`));
    }, SMTP_TIMEOUT_MS);

    const onReady = () => {
      clearTimeout(timer);
      conn.pause();
      resolve(conn);
    };

    const conn = config.secure
      ? tls.connect(
          {
            host: config.host,
            port: config.port,
            rejectUnauthorized,
            ...(!net.isIP(config.host) ? { servername: config.host } : {})
          },
          onReady
        )
      : net.connect({ host: config.host, port: config.port }, onReady);

    conn.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const session = new SmtpSession(socket, SMTP_TIMEOUT_MS);
  const greeting = await session.readResponse();
  if (greeting.code !== 220) {
    await session.close();
    throw new Error(`Server SMTP menolak koneksi (${greeting.code}): ${greeting.message}`);
  }

  const senderDomain = String(config.fromEmail || "")
    .split("@")[1]
    ?.replace(/[^a-z0-9.-]/gi, "")
    .toLowerCase();
  const ehloHost = senderDomain && senderDomain.includes(".") ? senderDomain : "localhost";
  await session.command(`EHLO ${ehloHost}`, [250]);

  if (!config.secure && !config.allowInsecureLocal) {
    await session.command("STARTTLS", [220]);
    await session.upgradeToTls(config.host, rejectUnauthorized);
    await session.command(`EHLO ${ehloHost}`, [250]);
  }

  if (config.user && config.pass) {
    const plainToken = Buffer.from(`\0${config.user}\0${config.pass}`, "utf8").toString("base64");
    try {
      await session.command(`AUTH PLAIN ${plainToken}`, [235]);
    } catch (authErr) {
      if (authErr && (authErr.smtpCode === 504 || authErr.smtpCode === 502 || authErr.smtpCode === 500)) {
        await session.command("AUTH LOGIN", [334]);
        await session.command(Buffer.from(config.user, "utf8").toString("base64"), [334]);
        await session.command(Buffer.from(config.pass, "utf8").toString("base64"), [235]);
      } else {
        throw authErr;
      }
    }
  }

  return session;
}

async function sendViaSmtp(config, recipients, { subject, text, html }, options = {}) {
  const sent = [];
  const failed = [];
  const session = await openSmtpConnection(config, options);

  try {
    for (let i = 0; i < recipients.length; i += 1) {
      const recipient = recipients[i];
      const toEmail = stripHeaderControls(recipient.email).toLowerCase();
      const toName = stripHeaderControls(recipient.name || "");

      if (!EMAIL_REGEX.test(toEmail)) {
        failed.push({ email: toEmail, error: "Format email tidak valid." });
        continue;
      }

      try {
        if (i > 0) {
          await session.command("RSET", [250]);
        }
        await session.command(`MAIL FROM:<${config.fromEmail}>`, [250]);
        await session.command(`RCPT TO:<${toEmail}>`, [250, 251]);
        await session.command("DATA", [354]);

        const mimeMessage = buildMimeMessage({
          fromEmail: config.fromEmail,
          fromName: config.fromName,
          toEmail,
          toName,
          subject,
          text,
          html
        });
        const normalizedBody = mimeMessage.endsWith("\r\n") ? mimeMessage : `${mimeMessage}\r\n`;
        await session.writeRaw(`${normalizedBody}.\r\n`);
        const dataResp = await session.readResponse();
        if (dataResp.code !== 250) {
          throw new Error(`SMTP DATA ditolak (${dataResp.code}): ${dataResp.message}`);
        }
        sent.push(toEmail);
      } catch (recipientErr) {
        failed.push({
          email: toEmail,
          error: recipientErr?.message || "Gagal mengirim email via SMTP."
        });
        try {
          await session.command("RSET", [250]);
        } catch (_) {
          break;
        }
      }
    }
  } finally {
    await session.close();
  }

  return { sent, failed };
}

async function sendViaBrevo(config, recipients, { subject, text, html }) {
  const sent = [];
  const failed = [];

  for (const recipient of recipients) {
    const toEmail = stripHeaderControls(recipient.email).toLowerCase();
    const toName = stripHeaderControls(recipient.name || "");
    if (!EMAIL_REGEX.test(toEmail)) {
      failed.push({ email: toEmail, error: "Format email tidak valid." });
      continue;
    }

    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "api-key": config.apiKey
        },
        body: JSON.stringify({
          sender: { name: config.fromName, email: config.fromEmail },
          replyTo: { name: config.fromName, email: config.fromEmail },
          to: [{ email: toEmail, ...(toName ? { name: toName } : {}) }],
          subject: stripHeaderControls(subject),
          htmlContent: html,
          textContent: text
        }),
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.message) detail = `${detail}: ${errJson.message}`;
        } catch (_) {
          // ignore
        }
        failed.push({ email: toEmail, error: detail });
      } else {
        sent.push(toEmail);
      }
    } catch (err) {
      failed.push({ email: toEmail, error: err?.message || "Gagal menghubungi Brevo API." });
    }
  }

  return { sent, failed };
}

async function sendViaResend(config, recipients, { subject, text, html }) {
  const sent = [];
  const failed = [];

  for (const recipient of recipients) {
    const toEmail = stripHeaderControls(recipient.email).toLowerCase();
    if (!EMAIL_REGEX.test(toEmail)) {
      failed.push({ email: toEmail, error: "Format email tidak valid." });
      continue;
    }

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`
        },
        body: JSON.stringify({
          from: formatAddressHeader(config.fromEmail, config.fromName),
          to: [toEmail],
          subject: stripHeaderControls(subject),
          html,
          text
        }),
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.message) detail = `${detail}: ${errJson.message}`;
        } catch (_) {
          // ignore
        }
        failed.push({ email: toEmail, error: detail });
      } else {
        sent.push(toEmail);
      }
    } catch (err) {
      failed.push({ email: toEmail, error: err?.message || "Gagal menghubungi Resend API." });
    }
  }

  return { sent, failed };
}

export async function sendNotificationEmails(
  recipients,
  message,
  { env = process.env, smtpOptions = {} } = {}
) {
  const config = getEmailProviderConfig(env);
  if (!config.configured) {
    return {
      ok: false,
      configured: false,
      localOfflineMode: Boolean(config.localOfflineMode),
      provider: config.provider,
      providerLabel: config.providerLabel,
      sent: [],
      failed: []
    };
  }

  const normalizedRecipients = Array.isArray(recipients)
    ? recipients
        .map((r) => (typeof r === "string" ? { email: r, name: "" } : r))
        .filter((r) => r && typeof r.email === "string" && r.email.trim())
    : [];

  if (normalizedRecipients.length === 0) {
    return {
      ok: true,
      configured: true,
      provider: config.provider,
      providerLabel: config.providerLabel,
      sent: [],
      failed: []
    };
  }

  let result;
  if (config.provider === "smtp") {
    result = await sendViaSmtp(config, normalizedRecipients, message, smtpOptions);
  } else if (config.provider === "brevo") {
    result = await sendViaBrevo(config, normalizedRecipients, message);
  } else if (config.provider === "resend") {
    result = await sendViaResend(config, normalizedRecipients, message);
  } else {
    return {
      ok: false,
      configured: false,
      provider: "none",
      providerLabel: config.providerLabel,
      sent: [],
      failed: []
    };
  }

  return {
    ok: result.sent.length > 0 && result.failed.length === 0,
    partial: result.sent.length > 0 && result.failed.length > 0,
    configured: true,
    provider: config.provider,
    providerLabel: config.providerLabel,
    sent: result.sent,
    failed: result.failed
  };
}
