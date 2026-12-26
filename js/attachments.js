(function (global) {
  "use strict";

  // ==========================================================================
  // Configuration & Policy
  // ==========================================================================
  const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per file
  const MAX_TOTAL_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB total per ticket / sanggah
  const MAX_FILES = 3;
  const MAX_IMAGE_DIMENSION = 8000; // px (anti pixel-flood / decompression bomb)
  const MAX_IMAGE_PIXELS = 25000000; // 25 MP
  const MAX_CANVAS_EDGE = 2560; // clean re-encode max edge (keeps document photos crisp)
  const MAX_DOCX_ENTRIES = 500;
  const MAX_DOCX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB (anti ZIP bomb)
  const MAX_DOCX_COMPRESSION_RATIO = 100;

  // In-memory cache for downloaded/uploaded blobs (reduces Supabase Storage egress)
  const memoryBlobStore = new Map();
  const pathByIdCache = new Map();

  const ALLOWED_TYPES = {
    jpg: {
      ext: "jpg",
      mime: "image/jpeg",
      category: "image",
      label: "JPG",
      acceptedMimes: ["image/jpeg", "image/pjpeg", ""]
    },
    jpeg: {
      ext: "jpg",
      mime: "image/jpeg",
      category: "image",
      label: "JPG",
      acceptedMimes: ["image/jpeg", "image/pjpeg", ""]
    },
    png: {
      ext: "png",
      mime: "image/png",
      category: "image",
      label: "PNG",
      acceptedMimes: ["image/png", ""]
    },
    webp: {
      ext: "webp",
      mime: "image/webp",
      category: "image",
      label: "WebP",
      acceptedMimes: ["image/webp", ""]
    },
    pdf: {
      ext: "pdf",
      mime: "application/pdf",
      category: "document",
      label: "PDF",
      acceptedMimes: ["application/pdf", ""]
    },
    docx: {
      ext: "docx",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      category: "document",
      label: "DOCX",
      acceptedMimes: [
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/zip",
        "application/octet-stream",
        ""
      ]
    }
  };

  // Extensions blocked anywhere in the filename (prevents double-extension & disguised binaries)
  const DANGEROUS_EXTENSIONS = new Set([
    "exe", "dll", "bat", "cmd", "com", "msi", "msp", "scr", "pif", "vbs", "vbe",
    "js", "jse", "mjs", "cjs", "ws", "wsf", "wsc", "wsh", "ps1", "ps2", "psm1", "psd1",
    "hta", "cpl", "jar", "jnlp", "php", "php3", "php4", "php5", "php7", "php8", "phtml", "phar",
    "asp", "aspx", "ashx", "asmx", "jsp", "jspx", "cgi", "pl", "py", "pyc", "rb",
    "sh", "bash", "zsh", "ksh", "csh", "elf", "bin", "run", "app", "dmg", "pkg",
    "deb", "rpm", "apk", "ipa", "html", "htm", "xhtml", "shtml", "mhtml",
    "svg", "svgz", "xml", "xsl", "xslt", "swf", "lnk", "url", "reg", "inf",
    "docm", "xlsm", "pptm", "dotm", "xltm", "potm", "xlam", "ppam", "doc", "xls", "ppt",
    "ade", "adp", "chm", "iso", "img", "vhd", "cab", "rar", "7z", "tar", "gz", "zip"
  ]);

  const DANGEROUS_MIME_PREFIXES = [
    "text/html",
    "text/javascript",
    "application/javascript",
    "application/ecmascript",
    "image/svg",
    "application/x-msdownload",
    "application/x-msdos-program",
    "application/x-dosexec",
    "application/x-executable",
    "application/x-elf",
    "application/x-mach-binary",
    "application/x-sh",
    "application/x-shellscript",
    "application/x-bat",
    "application/x-php",
    "text/x-php",
    "application/x-httpd-php",
    "application/java-archive",
    "application/x-shockwave-flash"
  ];

  // ==========================================================================
  // Utility Helpers
  // ==========================================================================
  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function randomHex(byteLen) {
    const buf = new Uint8Array(byteLen);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < byteLen; i += 1) {
        buf[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function readFileAsArrayBuffer(file) {
    if (typeof file.arrayBuffer === "function") {
      return file.arrayBuffer();
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Gagal membaca isi file."));
      reader.readAsArrayBuffer(file);
    });
  }

  // Pure-JS SHA-256 fallback (for insecure file:// origins where crypto.subtle may be absent)
  function sha256FallbackHex(bytes) {
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    const bitLen = bytes.length * 8;
    const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
    const padded = new Uint8Array(padLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(padLen - 4, bitLen >>> 0, false);

    const w = new Uint32Array(64);
    for (let offset = 0; offset < padLen; offset += 64) {
      for (let i = 0; i < 16; i += 1) {
        w[i] = view.getUint32(offset + i * 4, false);
      }
      for (let i = 16; i < 64; i += 1) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i += 1) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map((n) => n.toString(16).padStart(8, "0"))
      .join("");
  }

  async function computeSha256Hex(arrayBuffer) {
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === "function") {
      try {
        const digest = await global.crypto.subtle.digest("SHA-256", arrayBuffer);
        return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      } catch (_) {
        // Fall through to pure-JS implementation
      }
    }
    return sha256FallbackHex(new Uint8Array(arrayBuffer));
  }

  function bytesToLatin1(bytes, start = 0, end = bytes.length) {
    const slice = bytes.subarray(start, end);
    const CHUNK = 32768;
    let out = "";
    for (let i = 0; i < slice.length; i += CHUNK) {
      out += String.fromCharCode.apply(null, slice.subarray(i, Math.min(i + CHUNK, slice.length)));
    }
    return out;
  }

  function hasBytesAt(bytes, offset, seq) {
    if (offset < 0 || offset + seq.length > bytes.length) return false;
    for (let i = 0; i < seq.length; i += 1) {
      if (bytes[offset + i] !== seq[i]) return false;
    }
    return true;
  }

  function findBytes(bytes, seq, startOffset = 0) {
    const limit = bytes.length - seq.length;
    outer: for (let i = startOffset; i <= limit; i += 1) {
      if (bytes[i] !== seq[0]) continue;
      for (let j = 1; j < seq.length; j += 1) {
        if (bytes[i + j] !== seq[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  function fail(code, reason, fileName, severity = "security") {
    return {
      ok: false,
      code,
      severity,
      title: severity === "security" ? "Ancaman Keamanan Terdeteksi — Upload Diblokir" : "File Tidak Memenuhi Syarat",
      reason,
      fileName: String(fileName || "file")
    };
  }

  // ==========================================================================
  // Layer 1: Filename, Extension & Spoofing Inspection
  // ==========================================================================
  function inspectFileName(rawName) {
    const name = String(rawName || "");
    if (!name.trim()) {
      return { ok: false, error: fail("INVALID_NAME", "Nama file kosong atau tidak valid.", rawName, "validation") };
    }
    if (name.length > 200) {
      return { ok: false, error: fail("INVALID_NAME", "Nama file terlalu panjang (maksimal 200 karakter).", name, "validation") };
    }

    // Null bytes, control characters, URL-encoded null bytes
    if (/[\x00-\x1F\x7F]/.test(name) || /%00/i.test(name)) {
      return {
        ok: false,
        error: fail(
          "NULL_BYTE_INJECTION",
          "Nama file mengandung karakter kontrol atau null-byte yang berpotensi digunakan untuk bypass ekstensi.",
          name,
          "security"
        )
      };
    }

    // Unicode BiDi / Right-to-Left Override spoofing (e.g. photo_gpj.exe using U+202E)
    if (/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/.test(name)) {
      return {
        ok: false,
        error: fail(
          "RTL_SPOOFING",
          "Nama file mengandung karakter Unicode BiDi/Right-to-Left Override (teknik penyamaran ekstensi berbahaya).",
          name,
          "security"
        )
      };
    }

    // Path traversal characters
    if (/[\\/]/.test(name) || name.includes("..")) {
      return {
        ok: false,
        error: fail(
          "PATH_TRAVERSAL",
          "Nama file mengandung karakter direktori atau path traversal yang dilarang.",
          name,
          "security"
        )
      };
    }

    const parts = name.split(".");
    if (parts.length < 2) {
      return {
        ok: false,
        error: fail(
          "UNSUPPORTED_TYPE",
          "File harus memiliki ekstensi yang diizinkan (JPG, PNG, WebP, PDF, atau DOCX).",
          name,
          "validation"
        )
      };
    }

    const finalExt = parts[parts.length - 1].toLowerCase().trim();
    const spec = ALLOWED_TYPES[finalExt];

    if (!spec) {
      if (DANGEROUS_EXTENSIONS.has(finalExt)) {
        return {
          ok: false,
          error: fail(
            "DANGEROUS_EXTENSION",
            `Ekstensi .${finalExt} dilarang karena berisiko mengandung skrip aktif atau file executable.`,
            name,
            "security"
          )
        };
      }
      return {
        ok: false,
        error: fail(
          "UNSUPPORTED_TYPE",
          `Format .${finalExt} tidak didukung. Gunakan JPG, PNG, WebP, PDF, atau DOCX.`,
          name,
          "validation"
        )
      };
    }

    // Double-extension spoofing check (e.g. shell.php.jpg, payload.exe.png, xss.html.pdf)
    if (parts.length > 2) {
      for (let i = 1; i < parts.length - 1; i += 1) {
        const midSeg = parts[i].toLowerCase().trim();
        if (DANGEROUS_EXTENSIONS.has(midSeg)) {
          return {
            ok: false,
            error: fail(
              "DOUBLE_EXTENSION",
              `Terdeteksi ekstensi ganda mencurigakan (.${midSeg}.${finalExt}). File diblokir untuk mencegah penyamaran skrip/executable.`,
              name,
              "security"
            )
          };
        }
      }
    }

    // Build clean sanitized display name and randomized storage name
    const stemRaw = parts.slice(0, -1).join("_");
    const cleanStem = stemRaw
      .replace(/[^a-zA-Z0-9._\-\s()]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "lampiran";
    const displayName = `${cleanStem}.${spec.ext}`;

    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const safeName = `lampiran_${stamp}_${randomHex(6)}.${spec.ext}`;

    return { ok: true, spec, displayName, safeName };
  }

  // ==========================================================================
  // Layer 2 & 3: Magic Bytes, Disguised Executable & MIME Inspection
  // ==========================================================================
  function detectDisguisedLeadingFormat(bytes, expectedExt) {
    if (bytes.length < 4) {
      return "File terlalu kecil atau rusak (tidak memiliki header valid).";
    }

    // Windows PE / DOS Executable (MZ)
    if (bytes[0] === 0x4D && bytes[1] === 0x5A) {
      return "Header biner file terdeteksi sebagai Windows Executable (EXE/DLL — signature MZ), bukan file yang diizinkan.";
    }

    // Linux/Unix ELF Executable
    if (hasBytesAt(bytes, 0, [0x7F, 0x45, 0x4C, 0x46])) {
      return "Header biner file terdeteksi sebagai Linux/Unix Executable (ELF).";
    }

    // Mach-O / Java Class / Universal Binary
    if (
      hasBytesAt(bytes, 0, [0xFE, 0xED, 0xFA, 0xCE]) ||
      hasBytesAt(bytes, 0, [0xFE, 0xED, 0xFA, 0xCF]) ||
      hasBytesAt(bytes, 0, [0xCE, 0xFA, 0xED, 0xFE]) ||
      hasBytesAt(bytes, 0, [0xCF, 0xFA, 0xED, 0xFE]) ||
      hasBytesAt(bytes, 0, [0xCA, 0xFE, 0xBA, 0xBE])
    ) {
      return "Header biner file terdeteksi sebagai program Mach-O atau Java Class binary.";
    }

    // WebAssembly
    if (hasBytesAt(bytes, 0, [0x00, 0x61, 0x73, 0x6D])) {
      return "Header biner file terdeteksi sebagai modul WebAssembly (WASM).";
    }

    // Shebang script (#!)
    if (bytes[0] === 0x23 && bytes[1] === 0x21) {
      return "Isi file diawali shebang (#!) yang menandakan skrip shell/executable.";
    }

    // Legacy OLE2 (MSI, DOC/XLS macro-capable)
    if (hasBytesAt(bytes, 0, [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])) {
      return "Header biner file terdeteksi sebagai dokumen/installer OLE2 lama (MSI/DOC/XLS berisiko makro). Gunakan DOCX atau PDF.";
    }

    // Windows Shortcut (.lnk)
    if (hasBytesAt(bytes, 0, [0x4C, 0x00, 0x00, 0x00, 0x01, 0x14, 0x02, 0x00])) {
      return "Header biner file terdeteksi sebagai Windows Shortcut (.lnk).";
    }

    // Archives (RAR, 7z, GZIP)
    if (hasBytesAt(bytes, 0, [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07])) {
      return "Isi file sebenarnya adalah arsip RAR yang disamarkan.";
    }
    if (hasBytesAt(bytes, 0, [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C])) {
      return "Isi file sebenarnya adalah arsip 7-Zip yang disamarkan.";
    }
    if (hasBytesAt(bytes, 0, [0x1F, 0x8B, 0x08])) {
      return "Isi file sebenarnya adalah arsip GZIP yang disamarkan.";
    }

    // Flash SWF
    if (
      hasBytesAt(bytes, 0, [0x46, 0x57, 0x53]) ||
      hasBytesAt(bytes, 0, [0x43, 0x57, 0x53]) ||
      hasBytesAt(bytes, 0, [0x5A, 0x57, 0x53])
    ) {
      return "Isi file terdeteksi sebagai Adobe Flash (SWF).";
    }

    // ZIP/JAR/APK disguised as image or PDF
    if (expectedExt !== "docx" && hasBytesAt(bytes, 0, [0x50, 0x4B, 0x03, 0x04])) {
      return "Isi file sebenarnya adalah arsip ZIP/JAR/APK yang disamarkan ekstensinya.";
    }

    // Text-based scripts / HTML / SVG / PHP disguised as binary image/document
    let headStart = 0;
    // Skip UTF-8 BOM if present
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      headStart = 3;
    }
    const headText = bytesToLatin1(bytes, headStart, Math.min(bytes.length, headStart + 512)).trimStart();
    if (/^(?:<\?php|<\?=|<script[\s>]|<!doctype\s+html|<html[\s>]|<svg[\s>]|<\?xml\b|<%|@echo\s+off|powershell\b)/i.test(headText)) {
      return "Isi file terdeteksi sebagai kode skrip / HTML / SVG / XML yang disamarkan dengan ekstensi lain.";
    }

    return null;
  }

  function matchesExpectedMagic(bytes, ext) {
    if (ext === "jpg") {
      if (bytes.length < 4) return false;
      if (bytes[0] !== 0xFF || bytes[1] !== 0xD8 || bytes[2] !== 0xFF) return false;
      const m = bytes[3];
      // Standard JPEG markers after SOI: APP0..APP15 (E0..EF), DQT (DB), SOF (C0..CF), DHT (C4), COM (FE), DRI (DD)
      return (m >= 0xE0 && m <= 0xEF) || m === 0xDB || m === 0xC0 || m === 0xC2 || m === 0xC4 || m === 0xFE || m === 0xDD;
    }
    if (ext === "png") {
      return hasBytesAt(bytes, 0, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    }
    if (ext === "webp") {
      return (
        bytes.length >= 12 &&
        hasBytesAt(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
        hasBytesAt(bytes, 8, [0x57, 0x45, 0x42, 0x50])
      );
    }
    if (ext === "pdf") {
      return (
        bytes.length >= 8 &&
        hasBytesAt(bytes, 0, [0x25, 0x50, 0x44, 0x46, 0x2D]) && // %PDF-
        (bytes[5] === 0x31 || bytes[5] === 0x32) && // 1 or 2
        bytes[6] === 0x2E // .
      );
    }
    if (ext === "docx") {
      return hasBytesAt(bytes, 0, [0x50, 0x4B, 0x03, 0x04]);
    }
    return false;
  }

  // ==========================================================================
  // Layer 4: Embedded Executable & Script / Polyglot Payload Scanners
  // ==========================================================================
  const ASCII_DOS_STUB = new Uint8Array(
    Array.from("This program cannot be run in DOS mode", (c) => c.charCodeAt(0))
  );
  const ASCII_WIN32_STUB = new Uint8Array(
    Array.from("This program must be run under Win32", (c) => c.charCodeAt(0))
  );
  const ASCII_B64_MZ = new Uint8Array(
    Array.from("TVqQAAMAAAAEAAAA", (c) => c.charCodeAt(0))
  );

  function scanBytesForEmbeddedExecutables(bytes, { allowZip = false } = {}) {
    // 1. DOS / Win32 stub string (near-zero false positive, catches real Windows PE files embedded anywhere)
    if (findBytes(bytes, ASCII_DOS_STUB) !== -1 || findBytes(bytes, ASCII_WIN32_STUB) !== -1) {
      return "Terdeteksi payload Windows Executable (PE/EXE) tersisip di dalam file.";
    }

    // 2. Base64-encoded Windows PE header
    if (findBytes(bytes, ASCII_B64_MZ) !== -1) {
      return "Terdeteksi payload executable terenkode Base64 tersisip di dalam file.";
    }

    // 3. Structural PE/MZ scan (MZ + valid e_lfanew pointing to PE\0\0)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i <= bytes.length - 68; i += 1) {
      if (bytes[i] === 0x4D && bytes[i + 1] === 0x5A) {
        const peRel = view.getUint32(i + 60, true);
        if (peRel >= 64 && peRel <= 4096 && i + peRel + 4 <= bytes.length) {
          if (
            bytes[i + peRel] === 0x50 &&
            bytes[i + peRel + 1] === 0x45 &&
            bytes[i + peRel + 2] === 0x00 &&
            bytes[i + peRel + 3] === 0x00
          ) {
            return "Terdeteksi struktur Windows Portable Executable (MZ/PE) tersembunyi di dalam file.";
          }
        }
      }
    }

    // 4. Structural Linux ELF scan
    for (let i = 0; i <= bytes.length - 20; i += 1) {
      if (
        bytes[i] === 0x7F &&
        bytes[i + 1] === 0x45 &&
        bytes[i + 2] === 0x4C &&
        bytes[i + 3] === 0x46
      ) {
        const elfClass = bytes[i + 4];
        const elfData = bytes[i + 5];
        const elfVer = bytes[i + 6];
        if ((elfClass === 1 || elfClass === 2) && (elfData === 1 || elfData === 2) && elfVer === 1) {
          const eType = elfData === 1 ? view.getUint16(i + 16, true) : view.getUint16(i + 16, false);
          if (eType >= 1 && eType <= 4) {
            return "Terdeteksi binary executable Linux (ELF) tersembunyi di dalam file.";
          }
        }
      }
    }

    // 5. Embedded RAR or 7-Zip archive (classic polyglot / stego carrier)
    if (
      findBytes(bytes, [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x00]) !== -1 ||
      findBytes(bytes, [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x01, 0x00]) !== -1
    ) {
      return "Terdeteksi arsip RAR tersembunyi (indikasi file polyglot/steganografi).";
    }
    if (findBytes(bytes, [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]) !== -1) {
      return "Terdeteksi arsip 7-Zip tersembunyi (indikasi file polyglot).";
    }

    // 6. Embedded ZIP / JAR / APK inside non-ZIP files (e.g. GIFAR or JPG+ZIP polyglot)
    if (!allowZip) {
      const VALID_ZIP_METHODS = new Set([0, 8, 9, 12, 14]);
      for (let i = 0; i <= bytes.length - 30; i += 1) {
        if (
          bytes[i] === 0x50 &&
          bytes[i + 1] === 0x4B &&
          bytes[i + 2] === 0x03 &&
          bytes[i + 3] === 0x04
        ) {
          const ver = view.getUint16(i + 4, true);
          const method = view.getUint16(i + 8, true);
          const fnameLen = view.getUint16(i + 26, true);
          if (ver > 0 && ver <= 63 && VALID_ZIP_METHODS.has(method) && fnameLen >= 1 && fnameLen <= 200 && i + 30 + fnameLen <= bytes.length) {
            let printable = true;
            for (let k = 0; k < fnameLen; k += 1) {
              const ch = bytes[i + 30 + k];
              if (ch < 0x20 || ch > 0x7E) {
                printable = false;
                break;
              }
            }
            if (printable) {
              return "Terdeteksi arsip ZIP/JAR/APK tersembunyi di dalam file (indikasi polyglot).";
            }
          }
        }
      }
    }

    return null;
  }

  // High-confidence script / webshell / XSS signatures
  const SCRIPT_PATTERNS_STRICT = [
    { re: /<\?php\b/i, label: "tag skrip PHP (<?php)" },
    { re: /<\?=\s*[\$_a-z]/i, label: "tag echo PHP (<?=)" },
    { re: /<script[\s>/]/i, label: "tag JavaScript (<script>)" },
    { re: /<\/script\s*>/i, label: "tag penutup JavaScript (</script>)" },
    { re: /<!doctype\s+html/i, label: "dokumen HTML tersembunyi" },
    { re: /<html[\s>]/i, label: "tag HTML (<html>)" },
    { re: /<svg[\s>]/i, label: "markup SVG berisiko skrip (<svg>)" },
    { re: /<iframe[\s>]/i, label: "tag <iframe> berbahaya" },
    { re: /<object[\s>]/i, label: "tag <object> berbahaya" },
    { re: /<embed[\s>]/i, label: "tag <embed> berbahaya" },
    { re: /javascript\s*:/i, label: "URI javascript:" },
    { re: /vbscript\s*:/i, label: "URI vbscript:" },
    { re: /\bon(?:error|load|click|mouseover|focus|submit|animationstart)\s*=\s*["'`a-z(]/i, label: "event handler XSS inline" },
    { re: /<%[\s=@]/, label: "tag server-side ASP/JSP (<%)" },
    { re: /#!\s*\/(?:usr\/)?bin\/(?:ba|z|da|k|c)?sh\b/i, label: "shebang skrip shell" },
    { re: /#!\s*\/usr\/bin\/env\s+(?:(?:ba|z|da|k|c)?sh|python[23]?|perl|node|ruby)\b/i, label: "shebang interpreter skrip" },
    { re: /\b(?:powershell(?:\.exe)?\s+-|cmd\.exe\s+\/c|wscript\.shell|activexobject\s*\(|document\.cookie|shell_exec\s*\(|passthru\s*\(|base64_decode\s*\()/i, label: "perintah eksekusi skrip/shell" },
    { re: /\beval\s*\(\s*(?:\$|['"`]|atob|base64|unescape|String\.fromCharCode)/i, label: "eksekusi eval() mencurigakan" }
  ];

  // Entropy-safe subset for scanning entire binary files (long patterns only, ~0% false positive)
  const SCRIPT_PATTERNS_BINARY = [
    { re: /<\?php\b/i, label: "skrip PHP (<?php)" },
    { re: /<script[\s>]/i, label: "skrip HTML/JS (<script>)" },
    { re: /<\/script\s*>/i, label: "skrip HTML/JS (</script>)" },
    { re: /<!doctype\s+html/i, label: "dokumen HTML polyglot" },
    { re: /#!\s*\/(?:usr\/)?bin\/(?:ba|z)?sh\b/i, label: "skrip shell executable" },
    { re: /#!\s*\/usr\/bin\/env\s+(?:bash|sh|python|perl|node)/i, label: "skrip interpreter" },
    { re: /\b(?:powershell(?:\.exe)?\s+-|cmd\.exe\s+\/c|wscript\.shell|activexobject\s*\(|document\.cookie|shell_exec\s*\(|passthru\s*\()/i, label: "perintah shell/skrip berbahaya" }
  ];

  function scanTextForScripts(text, strict = true) {
    if (!text) return null;
    const patterns = strict ? SCRIPT_PATTERNS_STRICT : SCRIPT_PATTERNS_BINARY;
    for (let i = 0; i < patterns.length; i += 1) {
      if (patterns[i].re.test(text)) {
        return `Terdeteksi ${patterns[i].label} tersembunyi di dalam file.`;
      }
    }
    return null;
  }

  function hasNonZeroBytes(bytes, startOffset) {
    let nonZeroCount = 0;
    for (let i = startOffset; i < bytes.length; i += 1) {
      if (bytes[i] !== 0x00) nonZeroCount += 1;
    }
    return nonZeroCount;
  }

  // ==========================================================================
  // Format-Specific Deep Structural Inspectors
  // ==========================================================================

  /**
   * JPEG structural walk:
   * - Properly jumps over APPn / COM segments (so EXIF thumbnails' FF D9 won't trigger false positives)
   * - Scans every COM / APPn metadata segment with strict script detection
   * - Detects trailing appended data after the true top-level EOI (FF D9)
   */
  function inspectJpegStructure(bytes) {
    let offset = 2; // skip SOI (FF D8)
    let foundEoi = false;
    let eoiEnd = bytes.length;

    while (offset < bytes.length - 1) {
      if (bytes[offset] !== 0xFF) {
        offset += 1;
        continue;
      }
      // Skip 0xFF fill bytes
      while (offset < bytes.length && bytes[offset] === 0xFF) {
        offset += 1;
      }
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;

      // Standalone markers without length
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
        continue;
      }
      if (marker === 0xD9) {
        foundEoi = true;
        eoiEnd = offset;
        break;
      }

      // Segment with 2-byte big-endian length
      if (offset + 2 > bytes.length) {
        return { ok: false, code: "IMAGE_CORRUPT", reason: "Struktur segmen JPEG terpotong atau tidak valid." };
      }
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2 || offset + segLen > bytes.length) {
        return { ok: false, code: "IMAGE_CORRUPT", reason: "Panjang segmen JPEG tidak valid (file rusak atau dimanipulasi)." };
      }

      const payloadStart = offset + 2;
      const payloadEnd = offset + segLen;

      // Inspect COM (0xFE) and APP0..APP15 (0xE0..0xEF) metadata segments for hidden scripts
      if (marker === 0xFE || (marker >= 0xE0 && marker <= 0xEF)) {
        const segText = bytesToLatin1(bytes, payloadStart, payloadEnd);
        const scriptHit = scanTextForScripts(segText, true);
        if (scriptHit) {
          return {
            ok: false,
            code: "SCRIPT_DETECTED",
            reason: `${scriptHit} (ditemukan pada metadata/komentar JPEG).`
          };
        }
      }

      offset = payloadEnd;

      // Start of Scan (SOS = 0xDA): walk entropy-coded data until next real marker
      if (marker === 0xDA) {
        while (offset < bytes.length - 1) {
          if (bytes[offset] === 0xFF) {
            const next = bytes[offset + 1];
            if (next === 0x00) {
              offset += 2; // byte-stuffed 0xFF
              continue;
            }
            if (next >= 0xD0 && next <= 0xD7) {
              offset += 2; // restart marker RST0..RST7
              continue;
            }
            if (next === 0xFF) {
              offset += 1; // fill byte
              continue;
            }
            // Real marker encountered (e.g., EOI 0xD9 or another scan 0xDA/DHT/etc.)
            break;
          }
          offset += 1;
        }
      }
    }

    if (!foundEoi) {
      return { ok: false, code: "IMAGE_CORRUPT", reason: "File JPEG tidak memiliki penanda akhir (EOI) yang valid." };
    }

    // Check for appended hidden payload after true EOI
    const trailingBytes = bytes.length - eoiEnd;
    if (trailingBytes > 0) {
      const nonZeroTrailing = hasNonZeroBytes(bytes, eoiEnd);
      if (nonZeroTrailing > 0) {
        const trailingText = bytesToLatin1(bytes, eoiEnd, Math.min(bytes.length, eoiEnd + 4096));
        const scriptInTail = scanTextForScripts(trailingText, true);
        if (scriptInTail) {
          return {
            ok: false,
            code: "POLYGLOT_DETECTED",
            reason: `${scriptInTail} (disisipkan setelah penanda akhir JPEG).`
          };
        }
        const exeInTail = scanBytesForEmbeddedExecutables(bytes.subarray(eoiEnd), { allowZip: false });
        if (exeInTail) {
          return {
            ok: false,
            code: "POLYGLOT_DETECTED",
            reason: `${exeInTail} (dilampirkan setelah penanda akhir gambar JPEG).`
          };
        }
        if (
          nonZeroTrailing > 8 ||
          trailingBytes > 32 ||
          hasBytesAt(bytes, eoiEnd, [0x4D, 0x5A]) ||
          hasBytesAt(bytes, eoiEnd, [0x50, 0x4B]) ||
          hasBytesAt(bytes, eoiEnd, [0x3C, 0x3F]) ||
          hasBytesAt(bytes, eoiEnd, [0x3C, 0x25]) ||
          hasBytesAt(bytes, eoiEnd, [0x23, 0x21])
        ) {
          return {
            ok: false,
            code: "TRAILING_PAYLOAD",
            reason: `Terdeteksi data tambahan tersembunyi sebesar ${formatFileSize(trailingBytes)} setelah penanda akhir gambar JPEG (indikasi polyglot/payload terlampir).`
          };
        }
      }
    }

    return { ok: true };
  }

  /**
   * PNG chunk walk:
   * - Validates IHDR first, walks every chunk boundary safely
   * - Scans tEXt / iTXt / zTXt metadata chunks for scripts
   * - Rejects any non-zero trailing payload after IEND
   */
  function inspectPngStructure(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 8; // after 8-byte PNG signature
    let chunkIndex = 0;
    let foundIend = false;
    let iendEnd = bytes.length;

    while (offset + 12 <= bytes.length) {
      const chunkLen = view.getUint32(offset, false);
      const type = String.fromCharCode(
        bytes[offset + 4],
        bytes[offset + 5],
        bytes[offset + 6],
        bytes[offset + 7]
      );

      // Valid PNG chunk types must be 4 ASCII letters
      if (!/^[A-Za-z]{4}$/.test(type)) {
        return { ok: false, code: "IMAGE_CORRUPT", reason: "Struktur chunk PNG tidak valid atau rusak." };
      }

      const dataStart = offset + 8;
      const dataEnd = dataStart + chunkLen;
      const nextOffset = dataEnd + 4; // +4 CRC

      if (nextOffset > bytes.length || chunkLen > 0x7FFFFFFF) {
        return { ok: false, code: "IMAGE_CORRUPT", reason: "Ukuran chunk PNG melampaui batas file." };
      }

      if (chunkIndex === 0 && (type !== "IHDR" || chunkLen !== 13)) {
        return { ok: false, code: "IMAGE_CORRUPT", reason: "Header IHDR PNG tidak valid." };
      }

      if (type === "tEXt" || type === "iTXt" || type === "zTXt") {
        const chunkText = bytesToLatin1(bytes, dataStart, Math.min(dataEnd, dataStart + 65536));
        const scriptHit = scanTextForScripts(chunkText, true);
        if (scriptHit) {
          return {
            ok: false,
            code: "SCRIPT_DETECTED",
            reason: `${scriptHit} (ditemukan pada chunk metadata ${type} PNG).`
          };
        }
      }

      chunkIndex += 1;
      offset = nextOffset;

      if (type === "IEND") {
        if (chunkLen !== 0) {
          return { ok: false, code: "IMAGE_CORRUPT", reason: "Chunk IEND PNG tidak valid." };
        }
        foundIend = true;
        iendEnd = nextOffset;
        break;
      }
    }

    if (!foundIend) {
      return { ok: false, code: "IMAGE_CORRUPT", reason: "File PNG tidak memiliki penanda akhir (IEND) yang valid." };
    }

    const trailingBytes = bytes.length - iendEnd;
    if (trailingBytes > 0) {
      const nonZeroTrailing = hasNonZeroBytes(bytes, iendEnd);
      if (nonZeroTrailing > 0) {
        const trailingText = bytesToLatin1(bytes, iendEnd, Math.min(bytes.length, iendEnd + 4096));
        const scriptInTail = scanTextForScripts(trailingText, true);
        if (scriptInTail) {
          return {
            ok: false,
            code: "POLYGLOT_DETECTED",
            reason: `${scriptInTail} (disisipkan setelah penanda IEND PNG).`
          };
        }
        const exeInTail = scanBytesForEmbeddedExecutables(bytes.subarray(iendEnd), { allowZip: false });
        if (exeInTail) {
          return {
            ok: false,
            code: "POLYGLOT_DETECTED",
            reason: `${exeInTail} (dilampirkan setelah penanda akhir PNG).`
          };
        }
        return {
          ok: false,
          code: "TRAILING_PAYLOAD",
          reason: `Terdeteksi data tambahan tersembunyi sebesar ${formatFileSize(trailingBytes)} setelah chunk IEND PNG (indikasi polyglot/payload terlampir).`
        };
      }
    }

    return { ok: true };
  }

  /**
   * WebP RIFF container walk:
   * - Validates RIFF declared size against actual file length
   * - Scans EXIF / XMP metadata chunks for hidden scripts
   * - Rejects trailing appended payloads
   */
  function inspectWebpStructure(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const riffSize = view.getUint32(4, true);
    const expectedEnd = 8 + riffSize + (riffSize % 2);

    if (riffSize < 12 || expectedEnd > bytes.length + 1) {
      return { ok: false, code: "IMAGE_CORRUPT", reason: "Ukuran container RIFF WebP tidak valid." };
    }

    // Walk subchunks inside WebP
    let offset = 12;
    const limit = Math.min(expectedEnd, bytes.length);
    while (offset + 8 <= limit) {
      const fourcc = String.fromCharCode(
        bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]
      );
      const chunkLen = view.getUint32(offset + 4, true);
      const dataStart = offset + 8;
      const dataEnd = dataStart + chunkLen;
      if (dataEnd > limit) break;

      if (fourcc === "EXIF" || fourcc === "XMP ") {
        const metaText = bytesToLatin1(bytes, dataStart, Math.min(dataEnd, dataStart + 65536));
        const scriptHit = scanTextForScripts(metaText, true);
        if (scriptHit) {
          return {
            ok: false,
            code: "SCRIPT_DETECTED",
            reason: `${scriptHit} (ditemukan pada metadata ${fourcc.trim()} WebP).`
          };
        }
      }

      offset = dataEnd + (chunkLen % 2);
    }

    const trailingBytes = bytes.length - expectedEnd;
    if (trailingBytes > 0 && hasNonZeroBytes(bytes, expectedEnd) > 0) {
      return {
        ok: false,
        code: "TRAILING_PAYLOAD",
        reason: `Terdeteksi data tambahan tersembunyi sebesar ${formatFileSize(trailingBytes)} setelah akhir container WebP.`
      };
    }

    return { ok: true };
  }

  /**
   * Decode PDF name hex-escape obfuscation (e.g. /J#61vaScript -> /JavaScript)
   */
  function decodePdfHexEscapes(str) {
    return str.replace(/\/[A-Za-z0-9#._-]+/g, (token) =>
      token.replace(/#([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    );
  }

  /**
   * PDF structural & active-content inspector:
   * - Validates %%EOF trailer & checks against trailing polyglot payloads
   * - Blocks active/executable PDF operators (/JavaScript, /JS, /Launch, /AA, /EmbeddedFile, /XFA, /RichMedia, etc.)
   * - Handles PDF hex-escape obfuscation (/J#61vaScript)
   */
  function inspectPdfStructure(bytes) {
    const rawText = bytesToLatin1(bytes);
    const lastEofIdx = rawText.lastIndexOf("%%EOF");
    if (lastEofIdx === -1) {
      return { ok: false, code: "PDF_INVALID", reason: "Struktur PDF tidak lengkap (penanda %%EOF tidak ditemukan)." };
    }

    // Check trailing non-whitespace bytes after %%EOF
    const afterEof = rawText.slice(lastEofIdx + 5).replace(/[\s\x00]+/g, "");
    if (afterEof.length > 64) {
      return {
        ok: false,
        code: "TRAILING_PAYLOAD",
        reason: "Terdeteksi data tersembunyi setelah penanda akhir %%EOF pada file PDF (indikasi polyglot)."
      };
    }

    const normalized = decodePdfHexEscapes(rawText);

    const dangerousPdfTokens = [
      { re: /\/JavaScript(?=[\s(<\/\[>])/i, label: "skrip /JavaScript" },
      { re: /\/JS(?=[\s(<\/\[>])/, label: "aksi /JS (JavaScript)" },
      { re: /\/Launch(?=[\s(<\/\[>])/, label: "aksi /Launch (eksekusi program)" },
      { re: /\/AA(?=[\s(<\/\[>])/, label: "aksi otomatis /AA (Additional Actions)" },
      { re: /\/EmbeddedFile(?=[\s(<\/\[>])/, label: "file tersemat /EmbeddedFile" },
      { re: /\/RichMedia(?=[\s(<\/\[>])/, label: "konten aktif /RichMedia" },
      { re: /\/XFA(?=[\s(<\/\[>])/, label: "formulir skrip /XFA" },
      { re: /\/SubmitForm(?=[\s(<\/\[>])/, label: "aksi /SubmitForm" },
      { re: /\/ImportData(?=[\s(<\/\[>])/, label: "aksi /ImportData" },
      { re: /\/GoToE(?=[\s(<\/\[>])/, label: "aksi eksternal /GoToE" },
      { re: /\/URI\s*\(\s*(?:javascript|data|vbscript|file):/i, label: "tautan URI berbahaya" }
    ];

    for (let i = 0; i < dangerousPdfTokens.length; i += 1) {
      if (dangerousPdfTokens[i].re.test(normalized)) {
        return {
          ok: false,
          code: "PDF_ACTIVE_CONTENT",
          reason: `File PDF ditolak karena mengandung ${dangerousPdfTokens[i].label} yang berisiko mengeksekusi kode berbahaya.`
        };
      }
    }

    // Allow benign /OpenAction [ ... ] (page view fit), but block /OpenAction << ... >> (action dictionary)
    if (/\/OpenAction\s*<</.test(normalized)) {
      return {
        ok: false,
        code: "PDF_ACTIVE_CONTENT",
        reason: "File PDF mengandung aksi otomatis /OpenAction yang tidak diizinkan demi keamanan."
      };
    }

    return { ok: true };
  }

  /**
   * DOCX (OOXML ZIP) structural & Central Directory inspector:
   * - Parses ZIP EOCD and Central Directory headers
   * - Verifies required DOCX parts ([Content_Types].xml & word/document.xml)
   * - Blocks VBA macros, ActiveX, embedded executables/scripts, path traversal, ZIP bombs, and trailing payloads
   */
  function inspectDocxStructure(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Find End of Central Directory record (0x06054b50) scanning backwards
    const minOffset = Math.max(0, bytes.length - 65557);
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4B &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        const commentLen = view.getUint16(i + 20, true);
        if (i + 22 + commentLen <= bytes.length) {
          eocdOffset = i;
          break;
        }
      }
    }

    if (eocdOffset === -1) {
      return { ok: false, code: "DOCX_INVALID", reason: "Struktur arsip DOCX (ZIP) tidak valid atau rusak." };
    }

    const commentLen = view.getUint16(eocdOffset + 20, true);
    const zipLogicalEnd = eocdOffset + 22 + commentLen;
    if (bytes.length - zipLogicalEnd > 16 && hasNonZeroBytes(bytes, zipLogicalEnd) > 0) {
      return {
        ok: false,
        code: "TRAILING_PAYLOAD",
        reason: "Terdeteksi data tambahan tersembunyi setelah akhir struktur DOCX (indikasi polyglot)."
      };
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    if (totalEntries === 0 || totalEntries > MAX_DOCX_ENTRIES) {
      return {
        ok: false,
        code: "ZIP_BOMB",
        reason: `Jumlah komponen di dalam DOCX tidak wajar (${totalEntries} entri, batas ${MAX_DOCX_ENTRIES}).`
      };
    }

    if (cdOffset + cdSize > eocdOffset) {
      return { ok: false, code: "DOCX_INVALID", reason: "Direktori internal file DOCX rusak atau dimanipulasi." };
    }

    let cursor = cdOffset;
    let totalUncompressed = 0;
    let hasContentTypes = false;
    let hasWordDocument = false;

    for (let idx = 0; idx < totalEntries; idx += 1) {
      if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014B50) {
        return { ok: false, code: "DOCX_INVALID", reason: "Entri internal DOCX tidak valid." };
      }

      const compSize = view.getUint32(cursor + 20, true);
      const uncompSize = view.getUint32(cursor + 24, true);
      const nameLen = view.getUint16(cursor + 28, true);
      const extraLen = view.getUint16(cursor + 30, true);
      const entryCommentLen = view.getUint16(cursor + 32, true);

      if (cursor + 46 + nameLen > bytes.length) {
        return { ok: false, code: "DOCX_INVALID", reason: "Nama entri di dalam DOCX terpotong." };
      }

      const entryName = bytesToLatin1(bytes, cursor + 46, cursor + 46 + nameLen);
      const lowerName = entryName.toLowerCase();

      // Anti-ZIP-bomb checks
      totalUncompressed += uncompSize;
      if (totalUncompressed > MAX_DOCX_UNCOMPRESSED_BYTES) {
        return {
          ok: false,
          code: "ZIP_BOMB",
          reason: "Ukuran ekstraksi DOCX melampaui batas aman (indikasi ZIP bomb)."
        };
      }
      if (uncompSize > 100 * 1024 && compSize > 0 && uncompSize / compSize > MAX_DOCX_COMPRESSION_RATIO) {
        return {
          ok: false,
          code: "ZIP_BOMB",
          reason: "Rasio kompresi DOCX mencurigakan (indikasi ZIP bomb)."
        };
      }

      // Path traversal inside ZIP (Zip Slip)
      if (entryName.includes("..") || entryName.startsWith("/") || entryName.includes("\\") || entryName.includes("\0")) {
        return {
          ok: false,
          code: "DOCX_UNSAFE_CONTENT",
          reason: "File DOCX mengandung path traversal internal (serangan Zip Slip)."
        };
      }

      // VBA Macros & ActiveX
      if (
        lowerName.includes("vbaproject") ||
        lowerName.includes("vbadata") ||
        lowerName.startsWith("word/activex/") ||
        lowerName.includes("/macros/")
      ) {
        return {
          ok: false,
          code: "DOCX_UNSAFE_CONTENT",
          reason: "File DOCX mengandung makro VBA atau kontrol ActiveX yang dilarang demi keamanan."
        };
      }

      // Embedded binaries / scripts / executables inside DOCX
      // (allow benign Word printerSettings/*.bin, but block OLE embeddings/*.bin & all executables/scripts)
      const dotIdx = lowerName.lastIndexOf(".");
      if (dotIdx !== -1) {
        const innerExt = lowerName.slice(dotIdx + 1);
        const isBenignPrinterBin =
          innerExt === "bin" && lowerName.startsWith("word/printersettings/");
        if (
          !isBenignPrinterBin &&
          DANGEROUS_EXTENSIONS.has(innerExt) &&
          innerExt !== "xml" &&
          innerExt !== "rels"
        ) {
          return {
            ok: false,
            code: "DOCX_UNSAFE_CONTENT",
            reason: `File DOCX mengandung lampiran internal berbahaya (.${innerExt}) di "${entryName}".`
          };
        }
      }

      if (lowerName === "[content_types].xml") hasContentTypes = true;
      if (lowerName === "word/document.xml") hasWordDocument = true;

      cursor += 46 + nameLen + extraLen + entryCommentLen;
    }

    if (!hasContentTypes || !hasWordDocument) {
      return {
        ok: false,
        code: "MAGIC_MISMATCH",
        reason: "File berbentuk arsip ZIP tetapi bukan dokumen Microsoft Word (.docx) yang sah."
      };
    }

    return { ok: true };
  }

  // ==========================================================================
  // Layer 5: Image Decoding, Dimension Guard & Canvas CDR Re-encoding
  // ==========================================================================
  function decodeAndSanitizeImage(file, targetMime) {
    return new Promise((resolve) => {
      const tempUrl = URL.createObjectURL(file);
      const img = new Image();
      let settled = false;

      const cleanup = () => {
        URL.revokeObjectURL(tempUrl);
      };

      img.onload = () => {
        if (settled) return;
        settled = true;

        const natW = img.naturalWidth || 0;
        const natH = img.naturalHeight || 0;

        if (natW < 1 || natH < 1) {
          cleanup();
          resolve({
            ok: false,
            code: "IMAGE_CORRUPT",
            reason: "Gambar tidak dapat didekode (dimensi piksel tidak valid)."
          });
          return;
        }

        if (natW > MAX_IMAGE_DIMENSION || natH > MAX_IMAGE_DIMENSION || natW * natH > MAX_IMAGE_PIXELS) {
          cleanup();
          resolve({
            ok: false,
            code: "IMAGE_BOMB",
            reason: `Resolusi gambar terlalu besar (${natW}×${natH} px, batas maks ${MAX_IMAGE_DIMENSION}px / 25 MP).`
          });
          return;
        }

        let outW = natW;
        let outH = natH;
        const longest = Math.max(natW, natH);
        if (longest > MAX_CANVAS_EDGE) {
          const ratio = MAX_CANVAS_EDGE / longest;
          outW = Math.max(1, Math.round(natW * ratio));
          outH = Math.max(1, Math.round(natH * ratio));
        }

        try {
          const canvas = document.createElement("canvas");
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext("2d", { alpha: targetMime !== "image/jpeg" });
          if (!ctx) {
            cleanup();
            resolve({
              ok: false,
              code: "IMAGE_CORRUPT",
              reason: "Gagal memproses sanitasi gambar pada browser."
            });
            return;
          }

          if (targetMime === "image/jpeg") {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, outW, outH);
          }
          ctx.drawImage(img, 0, 0, outW, outH);

          const quality = targetMime === "image/png" ? undefined : 0.88;
          canvas.toBlob(
            (cleanBlob) => {
              cleanup();
              if (!cleanBlob || cleanBlob.size === 0) {
                resolve({
                  ok: false,
                  code: "IMAGE_CORRUPT",
                  reason: "Gagal melakukan re-encode gambar bersih."
                });
                return;
              }
              // Ensure output stays within size cap (fallback PNG -> JPEG if PNG re-encode bloated past cap)
              if (cleanBlob.size > MAX_FILE_SIZE_BYTES && targetMime === "image/png") {
                canvas.toBlob(
                  (jpegBlob) => {
                    if (!jpegBlob || jpegBlob.size === 0 || jpegBlob.size > MAX_FILE_SIZE_BYTES) {
                      resolve({
                        ok: false,
                        code: "SIZE_EXCEEDED",
                        reason: `Ukuran gambar hasil sanitasi melebihi batas ${formatFileSize(MAX_FILE_SIZE_BYTES)}.`
                      });
                      return;
                    }
                    resolve({
                      ok: true,
                      blob: jpegBlob,
                      mime: "image/jpeg",
                      ext: "jpg",
                      width: outW,
                      height: outH
                    });
                  },
                  "image/jpeg",
                  0.86
                );
                return;
              }

              resolve({
                ok: true,
                blob: cleanBlob,
                mime: cleanBlob.type || targetMime,
                ext: targetMime === "image/png" ? "png" : targetMime === "image/webp" ? "webp" : "jpg",
                width: outW,
                height: outH
              });
            },
            targetMime,
            quality
          );
        } catch (_) {
          cleanup();
          resolve({
            ok: false,
            code: "IMAGE_CORRUPT",
            reason: "Gagal memvalidasi dan mensterilkan gambar."
          });
        }
      };

      img.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: false,
          code: "IMAGE_CORRUPT",
          reason: "File gambar rusak atau berisi data yang tidak valid (gagal didekode sebagai gambar asli)."
        });
      };

      img.src = tempUrl;
    });
  }

  // ==========================================================================
  // Complete Validation & Sanitization Pipeline
  // ==========================================================================
  async function validateAndSanitizeFile(file) {
    if (!file || typeof file !== "object") {
      return fail("INVALID_FILE", "Objek file tidak valid.", "", "validation");
    }

    const rawName = String(file.name || "tanpa_nama");

    // 1. Filename & Extension Spoofing Check
    const nameCheck = inspectFileName(rawName);
    if (!nameCheck.ok) {
      return nameCheck.error;
    }
    const { spec, displayName, safeName } = nameCheck;

    // 2. Declared MIME Sanity Check (never trusted alone, but rejects explicit dangerous MIME)
    const declaredMime = String(file.type || "").toLowerCase().trim();
    if (declaredMime) {
      if (DANGEROUS_MIME_PREFIXES.some((prefix) => declaredMime.startsWith(prefix))) {
        return fail(
          "DANGEROUS_MIME",
          `Tipe MIME berbahaya terdeteksi (${declaredMime}). File diblokir demi keamanan.`,
          rawName,
          "security"
        );
      }
      if (!spec.acceptedMimes.includes(declaredMime)) {
        return fail(
          "MIME_MISMATCH",
          `Tipe MIME file (${declaredMime}) tidak cocok dengan ekstensi .${spec.ext}.`,
          rawName,
          "security"
        );
      }
    }

    // 3. Size Validation (Empty & Max Size)
    if (file.size <= 0) {
      return fail("EMPTY_FILE", "File kosong (0 byte) tidak dapat diunggah.", rawName, "validation");
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return fail(
        "SIZE_EXCEEDED",
        `Ukuran file ${formatFileSize(file.size)} melebihi batas maksimal ${formatFileSize(MAX_FILE_SIZE_BYTES)} per file.`,
        rawName,
        "validation"
      );
    }

    // 4. Read Full Binary Content
    let rawBuffer;
    try {
      rawBuffer = await readFileAsArrayBuffer(file);
    } catch (_) {
      return fail("READ_ERROR", "Gagal membaca isi file dari perangkat Anda.", rawName, "validation");
    }

    const bytes = new Uint8Array(rawBuffer);

    // 5. Disguised Dangerous Header Blacklist (catches EXE/ELF/Shell/HTML/SVG/ZIP renamed to .jpg)
    const disguisedReason = detectDisguisedLeadingFormat(bytes, spec.ext);
    if (disguisedReason) {
      return fail("EXECUTABLE_DISGUISED", disguisedReason, rawName, "security");
    }

    // 6. Strict Magic Bytes Whitelist Match
    if (!matchesExpectedMagic(bytes, spec.ext)) {
      return fail(
        "MAGIC_MISMATCH",
        `Signature biner (magic bytes) file tidak sesuai dengan format ${spec.label} yang sah. File kemungkinan rusak atau disamarkan ekstensinya.`,
        rawName,
        "security"
      );
    }

    // 7. Embedded Executable & Polyglot Binary Scan (across entire file)
    const embeddedExeReason = scanBytesForEmbeddedExecutables(bytes, { allowZip: spec.ext === "docx" });
    if (embeddedExeReason) {
      return fail("POLYGLOT_DETECTED", embeddedExeReason, rawName, "security");
    }

    // 8. Whole-Buffer High-Confidence Script Scan
    const wholeBufferText = bytesToLatin1(bytes);
    const wholeBufferScript = scanTextForScripts(wholeBufferText, false);
    if (wholeBufferScript) {
      return fail("SCRIPT_DETECTED", wholeBufferScript, rawName, "security");
    }

    // 9. Format-Specific Deep Structural Validation
    let structResult = { ok: true };
    if (spec.ext === "jpg") {
      structResult = inspectJpegStructure(bytes);
    } else if (spec.ext === "png") {
      structResult = inspectPngStructure(bytes);
    } else if (spec.ext === "webp") {
      structResult = inspectWebpStructure(bytes);
    } else if (spec.ext === "pdf") {
      structResult = inspectPdfStructure(bytes);
    } else if (spec.ext === "docx") {
      structResult = inspectDocxStructure(bytes);
    }

    if (!structResult.ok) {
      return fail(structResult.code || "STRUCTURE_INVALID", structResult.reason, rawName, "security");
    }

    // 10. Content Disarm & Reconstruction (CDR) for Images via Canvas Re-encoding
    let finalBlob;
    let finalMime = spec.mime;
    let finalExt = spec.ext;
    let finalSafeName = safeName;
    let width = null;
    let height = null;
    let sanitized = false;

    const checks = [
      "Nama file & ekstensi aman (bebas ekstensi ganda / RTL spoofing)",
      `Ukuran valid (${formatFileSize(file.size)} / maks ${formatFileSize(MAX_FILE_SIZE_BYTES)})`,
      `Signature biner (magic bytes) cocok dengan format ${spec.label}`,
      "Pemindaian biner bebas executable (EXE/ELF/ZIP) & skrip tersembunyi"
    ];

    if (spec.category === "image") {
      const cdrResult = await decodeAndSanitizeImage(file, spec.mime);
      if (!cdrResult.ok) {
        return fail(cdrResult.code || "IMAGE_CORRUPT", cdrResult.reason, rawName, "security");
      }
      finalBlob = cdrResult.blob;
      finalMime = cdrResult.mime;
      finalExt = cdrResult.ext;
      if (finalExt !== spec.ext) {
        finalSafeName = safeName.replace(/\.[^.]+$/, `.${finalExt}`);
      }
      width = cdrResult.width;
      height = cdrResult.height;
      sanitized = true;
      checks.push("Re-encode piksel (CDR): metadata EXIF, komentar & data tersembunyi dibersihkan");
    } else {
      finalBlob = new Blob([rawBuffer], { type: spec.mime });
      if (spec.ext === "pdf") {
        checks.push("Struktur PDF bersih (bebas /JavaScript, /Launch, /OpenAction, /EmbeddedFile)");
      } else if (spec.ext === "docx") {
        checks.push("Struktur OOXML DOCX bersih (bebas makro VBA, ActiveX, Zip Slip & ZIP bomb)");
      }
    }

    const finalBuffer = await readFileAsArrayBuffer(finalBlob);
    const sha256 = await computeSha256Hex(finalBuffer);

    const nowFormatted =
      global.PortalData && typeof global.PortalData.formatDateTime === "function"
        ? global.PortalData.formatDateTime()
        : new Date().toISOString().slice(0, 16).replace("T", " ");

    const attachment = {
      id: `att_${Date.now()}_${randomHex(5)}`,
      originalName: displayName,
      safeName: finalSafeName,
      ext: finalExt,
      label: finalExt.toUpperCase(),
      mimeType: finalMime,
      category: spec.category,
      originalSize: file.size,
      size: finalBlob.size,
      width,
      height,
      sanitized,
      sha256,
      securityChecks: checks,
      uploadedAt: nowFormatted
    };

    return {
      ok: true,
      attachment,
      blob: finalBlob
    };
  }

  // ==========================================================================
  // Persistent Blob Storage (Supabase Private Storage + Metadata Index)
  // ==========================================================================
  function getSupabaseClient() {
    return global.PortalSupabase && global.PortalSupabase.client
      ? global.PortalSupabase.client
      : null;
  }

  function getBucketName() {
    return (
      (global.PortalSupabase && global.PortalSupabase.STORAGE_BUCKET) ||
      "pengaduan-attachments"
    );
  }

  function sanitizePathSegment(value, fallback = "item") {
    const clean = String(value || "")
      .replace(/[^A-Za-z0-9._-]/g, "_")
      .replace(/\.{2,}/g, "_")
      .slice(0, 80);
    return clean || fallback;
  }

  function buildStoragePath(meta, options = {}) {
    const scope = options.scope === "sanggah" ? "sanggah" : "complaints";
    const ticketSeg = sanitizePathSegment(options.ticketId, "unassigned");
    const idSeg = sanitizePathSegment(meta && meta.id, `att_${Date.now()}`);
    const extSeg = sanitizePathSegment(meta && meta.ext, "bin").toLowerCase();
    return `${scope}/${ticketSeg}/${idSeg}.${extSeg}`;
  }

  async function uploadAttachment(meta, blob, options = {}) {
    const sb = getSupabaseClient();
    if (!sb) {
      throw new Error("Koneksi Supabase Storage belum siap.");
    }
    if (!meta || !meta.id || !blob) {
      throw new Error("Data lampiran tidak valid untuk diunggah.");
    }

    const bucket = getBucketName();
    const storagePath = meta.storagePath || buildStoragePath(meta, options);
    const contentType = meta.mimeType || blob.type || "application/octet-stream";

    const { error } = await sb.storage.from(bucket).upload(storagePath, blob, {
      contentType,
      cacheControl: "3600",
      upsert: false
    });

    if (error) {
      throw new Error(`Gagal mengunggah "${meta.originalName || meta.safeName}": ${error.message}`);
    }

    memoryBlobStore.set(meta.id, blob);
    pathByIdCache.set(meta.id, storagePath);

    return Object.assign({}, meta, {
      storageBucket: bucket,
      storagePath
    });
  }

  async function registerAttachments(ticketId, scope, attachmentsList) {
    const sb = getSupabaseClient();
    if (!sb || !Array.isArray(attachmentsList) || attachmentsList.length === 0) {
      return true;
    }

    let uploadedBy = null;
    try {
      const { data } = await sb.auth.getUser();
      if (data && data.user) uploadedBy = data.user.id;
    } catch (_) {
      uploadedBy = null;
    }

    const normalizedScope = scope === "sanggah" ? "sanggah" : "complaint";
    const bucket = getBucketName();
    const rows = attachmentsList
      .filter((att) => att && att.id && att.storagePath)
      .map((att) => ({
        id: att.id,
        complaint_id: String(ticketId || ""),
        scope: normalizedScope,
        storage_bucket: att.storageBucket || bucket,
        storage_path: att.storagePath,
        original_name: String(att.originalName || att.safeName || "lampiran"),
        safe_name: String(att.safeName || att.originalName || "lampiran"),
        ext: String(att.ext || "jpg").toLowerCase(),
        mime_type: String(att.mimeType || "application/octet-stream"),
        category: att.category === "image" ? "image" : "document",
        original_size: Number(att.originalSize) || Number(att.size) || 0,
        file_size: Number(att.size) || 1,
        width: Number.isFinite(Number(att.width)) ? Number(att.width) : null,
        height: Number.isFinite(Number(att.height)) ? Number(att.height) : null,
        sanitized: Boolean(att.sanitized),
        sha256: att.sha256 ? String(att.sha256) : null,
        uploaded_at_display: String(att.uploadedAt || ""),
        uploaded_by: uploadedBy
      }));

    if (rows.length === 0) return true;
    const { error } = await sb.from("complaint_attachments").insert(rows);
    if (error) {
      throw error;
    }
    return true;
  }

  async function resolveStoragePath(id, hintPath = "") {
    if (hintPath) {
      pathByIdCache.set(id, hintPath);
      return hintPath;
    }
    if (pathByIdCache.has(id)) {
      return pathByIdCache.get(id);
    }
    const sb = getSupabaseClient();
    if (!sb || !id) return "";
    try {
      const { data, error } = await sb
        .from("complaint_attachments")
        .select("storage_path")
        .eq("id", id)
        .maybeSingle();
      if (!error && data && data.storage_path) {
        pathByIdCache.set(id, data.storage_path);
        return data.storage_path;
      }
    } catch (_) {
      return "";
    }
    return "";
  }

  async function saveBlob(id, blob, options = {}) {
    if (options && options.meta) {
      const uploadedMeta = await uploadAttachment(options.meta, blob, options);
      return uploadedMeta;
    }
    memoryBlobStore.set(id, blob);
    return true;
  }

  async function getBlob(id, storagePath = "") {
    if (memoryBlobStore.has(id)) {
      return memoryBlobStore.get(id);
    }
    const sb = getSupabaseClient();
    if (!sb) return null;

    const resolvedPath = await resolveStoragePath(id, storagePath);
    if (!resolvedPath) return null;

    try {
      const { data, error } = await sb.storage
        .from(getBucketName())
        .download(resolvedPath);
      if (error || !data) return null;
      memoryBlobStore.set(id, data);
      return data;
    } catch (_) {
      return null;
    }
  }

  async function deleteStoragePaths(paths) {
    const cleanPaths = (Array.isArray(paths) ? paths : []).filter(Boolean);
    if (cleanPaths.length === 0) return true;
    const sb = getSupabaseClient();
    if (!sb) return false;
    try {
      const { error } = await sb.storage.from(getBucketName()).remove(cleanPaths);
      return !error;
    } catch (_) {
      return false;
    }
  }

  async function deleteBlob(id, storagePath = "") {
    memoryBlobStore.delete(id);
    const resolvedPath = await resolveStoragePath(id, storagePath);
    pathByIdCache.delete(id);
    if (!resolvedPath) return true;
    return deleteStoragePaths([resolvedPath]);
  }

  async function downloadAttachment(attachment, overrideBlob = null) {
    if (!attachment) return false;
    const blob = overrideBlob || (await getBlob(attachment.id, attachment.storagePath || ""));
    if (!blob) return false;

    // Force application/octet-stream on download so browser downloads safely instead of executing
    const safeDownloadBlob = new Blob([blob], { type: "application/octet-stream" });
    const url = URL.createObjectURL(safeDownloadBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = attachment.originalName || attachment.safeName || "lampiran";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }

  global.PortalAttachments = {
    MAX_FILE_SIZE_BYTES,
    MAX_TOTAL_SIZE_BYTES,
    MAX_FILES,
    ALLOWED_EXTENSIONS_LABEL: "JPG, PNG, WebP, PDF, DOCX",
    ACCEPT_ATTR: ".jpg,.jpeg,.png,.webp,.pdf,.docx",
    formatFileSize,
    validateAndSanitizeFile,
    uploadAttachment,
    registerAttachments,
    deleteStoragePaths,
    saveBlob,
    getBlob,
    deleteBlob,
    downloadAttachment
  };
})(window);
