import fs from "node:fs";
import path from "node:path";

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_EXTS = Object.freeze({
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
});

function hasBytesAt(buf, offset, seq) {
  if (!buf || offset < 0 || offset + seq.length > buf.length) return false;
  for (let i = 0; i < seq.length; i += 1) {
    if (buf[offset + i] !== seq[i]) return false;
  }
  return true;
}

export function verifyServerMagicBytes(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;

  // Always block executable headers (MZ, ELF, Mach-O, Shebang, OLE2)
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return false;
  if (hasBytesAt(buffer, 0, [0x7f, 0x45, 0x4c, 0x46])) return false;
  if (buffer[0] === 0x23 && buffer[1] === 0x21) return false;

  if (ext === "jpg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === "png") {
    return hasBytesAt(buffer, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }
  if (ext === "webp") {
    return (
      buffer.length >= 12 &&
      hasBytesAt(buffer, 0, [0x52, 0x49, 0x46, 0x46]) &&
      hasBytesAt(buffer, 8, [0x57, 0x45, 0x42, 0x50])
    );
  }
  if (ext === "pdf") {
    return (
      buffer.length >= 8 &&
      hasBytesAt(buffer, 0, [0x25, 0x50, 0x44, 0x46, 0x2d]) &&
      (buffer[5] === 0x31 || buffer[5] === 0x32) &&
      buffer[6] === 0x2e
    );
  }
  if (ext === "docx") {
    return hasBytesAt(buffer, 0, [0x50, 0x4b, 0x03, 0x04]);
  }
  return false;
}

export function sanitizeSegment(value, fallback = "item") {
  const clean = String(value || "")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[._-]+/, "")
    .slice(0, 80);
  return clean || fallback;
}

export function normalizeStoragePath(rawPath) {
  const normalized = String(rawPath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .trim();
  if (!normalized || normalized.includes("..") || normalized.includes("\0")) {
    return "";
  }
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return "";
  for (const part of parts) {
    if (!/^[A-Za-z0-9._-]+$/.test(part) || part === "." || part === "..") {
      return "";
    }
  }
  return parts.join("/");
}

export function resolveSafeDiskPath(attachmentsDir, relativeStoragePath) {
  const cleanRel = normalizeStoragePath(relativeStoragePath);
  if (!cleanRel) return "";

  const baseDir = path.resolve(attachmentsDir);
  const fullPath = path.resolve(baseDir, cleanRel);
  if (!fullPath.startsWith(`${baseDir}${path.sep}`)) {
    return "";
  }
  return fullPath;
}

export function saveAttachmentFile(attachmentsDir, { scope, ticketId, id, ext, buffer }) {
  const cleanExt = String(ext || "").toLowerCase().trim();
  if (!ALLOWED_EXTS[cleanExt]) {
    throw new Error(`Format lampiran .${cleanExt || "?"} tidak diizinkan oleh server.`);
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("File lampiran kosong (0 byte).");
  }
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new Error("Ukuran file lampiran melebihi batas maksimal 5 MB.");
  }
  if (!verifyServerMagicBytes(buffer, cleanExt)) {
    throw new Error(`Signature biner file tidak valid untuk format .${cleanExt.toUpperCase()}.`);
  }

  const cleanScope = scope === "sanggah" ? "sanggah" : "complaints";
  const ticketSeg = sanitizeSegment(ticketId, "unassigned");
  const idSeg = sanitizeSegment(id, `att_${Date.now()}`);
  const storagePath = `${cleanScope}/${ticketSeg}/${idSeg}.${cleanExt}`;

  const diskPath = resolveSafeDiskPath(attachmentsDir, storagePath);
  if (!diskPath) {
    throw new Error("Path penyimpanan lampiran tidak valid.");
  }

  fs.mkdirSync(path.dirname(diskPath), { recursive: true });
  fs.writeFileSync(diskPath, buffer, { flag: "wx" });

  return {
    storageBucket: "local-attachments",
    storagePath,
    mimeType: ALLOWED_EXTS[cleanExt],
    size: buffer.length
  };
}

export function readAttachmentFile(attachmentsDir, relativeStoragePath) {
  const diskPath = resolveSafeDiskPath(attachmentsDir, relativeStoragePath);
  if (!diskPath || !fs.existsSync(diskPath)) {
    return null;
  }
  const stat = fs.statSync(diskPath);
  if (!stat.isFile()) return null;
  return fs.readFileSync(diskPath);
}

export function deleteAttachmentFiles(attachmentsDir, storagePaths) {
  const list = Array.isArray(storagePaths) ? storagePaths : [];
  let deleted = 0;
  for (const rel of list) {
    const diskPath = resolveSafeDiskPath(attachmentsDir, rel);
    if (!diskPath) continue;
    try {
      if (fs.existsSync(diskPath) && fs.statSync(diskPath).isFile()) {
        fs.unlinkSync(diskPath);
        deleted += 1;
      }
    } catch (_) {
      // ignore missing/locked file errors
    }
  }
  return deleted;
}
