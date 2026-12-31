(function (global) {
  const STORAGE_KEYS = {
    session: "portal_pengaduan_session",
    loginGuard: "portal_pengaduan_login_guard",
    logoutSignal: "portal_pengaduan_logout_signal"
  };

  const ROLE_ACCOUNT_LIMITS = Object.freeze({
    kabid: 3,
    sekretaris: 1,
    kadin: 1
  });

  const ROLE_META = {
    admin: {
      key: "admin",
      label: "Admin",
      badge: "Admin",
      handlerTitle: "Administrator",
      subtext: "Manajemen peran & hak akses sistem pengaduan"
    },
    petugas: {
      key: "petugas",
      label: "Petugas Loket",
      badge: "Petugas Loket",
      handlerTitle: "Petugas Loket",
      subtext: "Pencatatan pengaduan layanan Adminduk & pemantauan tiket Disdukcapil"
    },
    kabid: {
      key: "kabid",
      label: "Kabid",
      badge: "Kabid",
      handlerTitle: "Kabid",
      subtext: "Penanganan pengaduan layanan Adminduk (Dafduk, Capil & PIAK)"
    },
    sekretaris: {
      key: "sekretaris",
      label: "Sekdin",
      badge: "Sekretaris Dinas",
      handlerTitle: "Sekretaris Dinas",
      subtext: "Koordinasi kualitas pelayanan, antrean, SOP & eskalasi tingkat Sekretaris Dinas"
    },
    kadin: {
      key: "kadin",
      label: "Kepala Dinas",
      badge: "Kepala Dinas",
      handlerTitle: "Kepala Dinas",
      subtext: "Keputusan akhir & penyelesaian pengaduan eskalasi Disdukcapil"
    }
  };

  const TARGET_TO_HANDLER = {
    Kabid: "Kabid",
    "Sekretaris Dinas": "Sekretaris Dinas",
    "Kepala Dinas": "Kepala Dinas"
  };

  const NOTIFICATION_UNITS = [
    {
      key: "admin",
      label: "Admin",
      handlerTitle: "Administrator",
      description: "Menerima notifikasi email permintaan bantuan Lupa Akun dari petugas"
    },
    {
      key: "kabid",
      label: "Kabid",
      handlerTitle: "Kabid",
      description: "Menerima notifikasi tiket layanan Adminduk (Dafduk, Capil & PIAK)"
    },
    {
      key: "sekretaris",
      label: "Sekretaris Dinas",
      handlerTitle: "Sekretaris Dinas",
      description: "Menerima notifikasi tiket pelayanan, antrean & eskalasi Sekdin"
    },
    {
      key: "kadin",
      label: "Kepala Dinas",
      handlerTitle: "Kepala Dinas",
      description: "Menerima notifikasi tiket eskalasi & keputusan akhir Kepala Dinas"
    }
  ];

  function getNotificationUnitMeta(unitKey) {
    const normalized = normalizeRoleKey(unitKey);
    return NOTIFICATION_UNITS.find((u) => u.key === normalized) || null;
  }

  function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
  }

  function isValidEmail(value) {
    const clean = normalizeEmail(value);
    if (clean.length < 5 || clean.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  }

  const TICKET_CATEGORIES = [
    {
      key: "ktp_ikd",
      label: "KTP-el & Identitas Kependudukan Digital (IKD)",
      shortLabel: "KTP-el & IKD",
      group: "Pendaftaran Penduduk (Dafduk)",
      recommendedTarget: "Kabid",
      description:
        "Perekaman atau cetak KTP-el, ketersediaan blangko, penggantian KTP-el rusak/hilang, perubahan elemen data, serta aktivasi/kendala aplikasi IKD."
    },
    {
      key: "kk_biodata",
      label: "Kartu Keluarga (KK) & Biodata Penduduk",
      shortLabel: "Kartu Keluarga (KK)",
      group: "Pendaftaran Penduduk (Dafduk)",
      recommendedTarget: "Kabid",
      description:
        "Penerbitan KK baru, pecah KK, penambahan/pengurangan anggota keluarga, serta perbaikan salah ketik nama, tanggal lahir, atau biodata penduduk."
    },
    {
      key: "pindah_domisili",
      label: "Pindah Datang & Domisili (SKPWNI / SKTT)",
      shortLabel: "Pindah Datang",
      group: "Pendaftaran Penduduk (Dafduk)",
      recommendedTarget: "Kabid",
      description:
        "Pengurusan Surat Keterangan Pindah WNI (SKPWNI), kedatangan penduduk antar-daerah, dan Surat Keterangan Tempat Tinggal (SKTT)."
    },
    {
      key: "kia",
      label: "Kartu Identitas Anak (KIA)",
      shortLabel: "KIA",
      group: "Pendaftaran Penduduk (Dafduk)",
      recommendedTarget: "Kabid",
      description:
        "Pengajuan baru, pencetakan, pembaruan foto, atau penggantian Kartu Identitas Anak (KIA) hilang/rusak."
    },
    {
      key: "akta_lahir_mati",
      label: "Akta Kelahiran & Akta Kematian",
      shortLabel: "Akta Lahir & Mati",
      group: "Pencatatan Sipil (Capil)",
      recommendedTarget: "Kabid",
      description:
        "Penerbitan akta kelahiran atau akta kematian baru, pencatatan terlambat, pembetulan data akta, dan penerbitan kutipan kedua."
    },
    {
      key: "akta_nikah_cerai",
      label: "Akta Perkawinan, Perceraian & Perubahan Status",
      shortLabel: "Akta Nikah & Cerai",
      group: "Pencatatan Sipil (Capil)",
      recommendedTarget: "Kabid",
      description:
        "Pencatatan akta perkawinan, perceraian, pengakuan/pengesahan/pengangkatan anak, catatan pinggir perubahan nama, dan status kewarganegaraan."
    },
    {
      key: "sinkronisasi_nik",
      label: "Sinkronisasi NIK & Masalah Data (SIAK)",
      shortLabel: "Sinkronisasi NIK / SIAK",
      group: "PIAK & Pemanfaatan Data",
      recommendedTarget: "Kabid",
      description:
        "NIK tidak ditemukan atau belum online di BPJS, perbankan, sekolah, pajak, atau paspor; NIK ganda; konsolidasi data pusat dan anomali SIAK."
    },
    {
      key: "layanan_petugas",
      label: "Kualitas Pelayanan, Antrean & Etika Petugas",
      shortLabel: "Pelayanan & Antrean",
      group: "Sekretariat & Pengawasan",
      recommendedTarget: "Sekretaris Dinas",
      description:
        "Keterlambatan waktu layanan/SOP, kendala antrean loket atau layanan online, perilaku petugas, serta laporan indikasi pungutan liar/gratifikasi."
    },
    {
      key: "lainnya",
      label: "Lainnya (Administrasi Kependudukan)",
      shortLabel: "Adminduk Lainnya",
      group: "Umum",
      recommendedTarget: "Kabid",
      description:
        "Pengaduan Adminduk lain di luar kategori di atas, seperti layanan jemput bola lansia/disabilitas, legalisasi, atau verifikasi dokumen kependudukan."
    }
  ];

  function getTicketCategory(keyOrLabel) {
    const raw = String(keyOrLabel || "").trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    return (
      TICKET_CATEGORIES.find(
        (cat) =>
          cat.key.toLowerCase() === lower ||
          cat.label.toLowerCase() === lower ||
          cat.shortLabel.toLowerCase() === lower
      ) || null
    );
  }

  const MAX_SANGGAH = 1;

  const INPUT_LIMITS = Object.freeze({
    nikLength: 16,
    pelaporMin: 2,
    pelaporMax: 100,
    kontakMinDigits: 8,
    kontakMaxDigits: 15,
    kontakMaxLength: 18,
    detailMin: 5,
    detailMax: 1000,
    processNoteMin: 3,
    processNoteMax: 1000,
    sanggahAlasanMin: 10,
    sanggahAlasanMax: 1000,
    sanggahBuktiMax: 200
  });

  const SANGGAH_CATEGORIES = [
    "Masalah belum terselesaikan di lapangan",
    "Jawaban tidak sesuai dengan keluhan",
    "Tindak lanjut tidak memadai / belum tuntas",
    "Ada bukti atau informasi tambahan baru",
    "Lainnya"
  ];

  const INTERACTION_STAFF_ROLES = [
    {
      key: "kasi",
      label: "Kepala Seksi (Kasi)",
      shortLabel: "Kepala Seksi"
    },
    {
      key: "bawahan_kabid",
      label: "Bawahan Kabid / Staf Bidang",
      shortLabel: "Bawahan Kabid"
    },
    {
      key: "subkoordinator",
      label: "Subkoordinator / Fungsional",
      shortLabel: "Subkoordinator"
    },
    {
      key: "operator_layanan",
      label: "Operator SIAK / Layanan Teknis",
      shortLabel: "Operator Layanan"
    },
    {
      key: "petugas_loket",
      label: "Petugas Loket / Front Office",
      shortLabel: "Petugas Loket"
    },
    {
      key: "staf_sekretariat",
      label: "Staf Sekretariat / Tata Usaha",
      shortLabel: "Staf Sekretariat"
    },
    {
      key: "sekretaris",
      label: "Sekretaris Dinas",
      shortLabel: "Sekretaris Dinas"
    },
    {
      key: "kadin",
      label: "Kepala Dinas",
      shortLabel: "Kepala Dinas"
    },
    {
      key: "lainnya",
      label: "Pegawai / Pihak Lainnya",
      shortLabel: "Lainnya"
    }
  ];

  function getInteractionStaffRole(keyOrLabel) {
    const raw = String(keyOrLabel || "").trim().toLowerCase();
    if (!raw) return INTERACTION_STAFF_ROLES[INTERACTION_STAFF_ROLES.length - 1];
    return (
      INTERACTION_STAFF_ROLES.find(
        (r) =>
          r.key === raw ||
          r.label.toLowerCase() === raw ||
          r.shortLabel.toLowerCase() === raw
      ) || INTERACTION_STAFF_ROLES[INTERACTION_STAFF_ROLES.length - 1]
    );
  }

  function validateInteractionEntry(raw) {
    if (!raw || typeof raw !== "object") {
      return { ok: false, message: "Data pihak terkait tidak valid." };
    }
    const staffName = String(raw.staffName ?? raw.staff_name ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .trim()
      .replace(/\s+/g, " ");
    if (!staffName) {
      return { ok: false, message: "Nama pegawai / pihak terkait wajib diisi." };
    }
    if (staffName.length < 2) {
      return { ok: false, message: "Nama pegawai / pihak terkait minimal 2 karakter." };
    }
    if (staffName.length > 80) {
      return { ok: false, message: "Nama pegawai / pihak terkait maksimal 80 karakter." };
    }
    const roleMeta = getInteractionStaffRole(raw.staffRole ?? raw.staff_role ?? "lainnya");
    const unitDetail = String(raw.unitDetail ?? raw.unit_detail ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 80);
    const interactionDate = String(raw.interactionDate ?? raw.interaction_date ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .trim()
      .slice(0, 32);
    const notes = String(raw.notes ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .trim()
      .slice(0, 500);
    return {
      ok: true,
      value: {
        staffName,
        staffRole: roleMeta.key,
        staffRoleLabel: roleMeta.label,
        staffRoleShort: roleMeta.shortLabel,
        unitDetail,
        interactionDate,
        notes
      }
    };
  }

  function mapInteractionFromDb(row) {
    if (!row || typeof row !== "object" || !row.id) return null;
    const roleMeta = getInteractionStaffRole(row.staff_role || row.staff_role_label);
    return {
      id: String(row.id),
      nik: normalizeNik(row.nik),
      complaintId: String(row.complaint_id || "").trim(),
      staffName: String(row.staff_name || "").trim(),
      staffRole: roleMeta.key,
      staffRoleLabel: String(row.staff_role_label || roleMeta.label),
      staffRoleShort: roleMeta.shortLabel,
      unitDetail: String(row.unit_detail || "").trim(),
      interactionDate: String(row.interaction_date || "").trim(),
      notes: String(row.notes || "").trim(),
      source: String(row.source || "manual"),
      recordedBy: String(row.recorded_by || "").trim(),
      recordedRole: String(row.recorded_role || "").trim(),
      recordedUserId: String(row.recorded_user_id || "").trim(),
      createdAt: String(row.created_at || "")
    };
  }

  const LOGIN_GUARD_CONFIG = {
    maxAttempts: 5,
    lockoutDurationsMs: [30 * 1000, 120 * 1000, 300 * 1000, 900 * 1000],
    attemptDelaysMs: [350, 650, 1000, 1500, 2000],
    resetWindowMs: 15 * 60 * 1000,
    maxPasswordLength: 64
  };

  let loginGuardMemory = {
    attempts: 0,
    lockoutLevel: 0,
    lockedUntil: 0,
    lastFailedAt: 0
  };

  const LOGIN_ROLES = [
    {
      role: "petugas",
      title: "Petugas Loket",
      desc: "Loket & input keluhan"
    },
    {
      role: "kabid",
      title: "Kabid",
      desc: "Penanganan teknis"
    },
    {
      role: "sekretaris",
      title: "Sekretaris Dinas",
      desc: "Koordinasi & eskalasi"
    },
    {
      role: "kadin",
      title: "Kepala Dinas",
      desc: "Keputusan akhir"
    },
    {
      role: "admin",
      title: "Admin",
      desc: "Pengelolaan peran & hak akses"
    }
  ];

  const DEFAULT_ROLES = [
    { id: 1, role: "admin", active: true },
    { id: 2, role: "petugas", active: true },
    { id: 3, role: "kabid", active: true },
    { id: 4, role: "sekretaris", active: true },
    { id: 5, role: "kadin", active: true }
  ];

  async function localApiJson(path, { method = "GET", body = undefined } = {}) {
    const opts = {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {}
    };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }

    let res;
    try {
      res = await fetch(path, opts);
    } catch (_) {
      throw new Error("Tidak dapat terhubung ke server lokal kantor. Pastikan server aktif.");
    }

    const contentType = String(res.headers.get("content-type") || "").toLowerCase();
    const payload = contentType.includes("application/json")
      ? await res.json().catch(() => null)
      : null;

    if (!payload) {
      throw new Error("Respons server lokal tidak valid. Pastikan server berjalan via 'npm start'.");
    }

    if (!res.ok || payload.ok === false) {
      const err = new Error(payload.message || `Permintaan gagal (HTTP ${res.status}).`);
      err.status = res.status;
      err.reason = payload.reason || "";
      err.code = payload.code || "";
      err.payload = payload;
      throw err;
    }

    return payload;
  }

  function isBackendReady() {
    return true;
  }

  function mapCitizenFromDb(row) {
    if (!row || typeof row !== "object") return null;
    const nik = normalizeNik(row.nik);
    if (nik.length !== 16) return null;
    return {
      nik,
      nama: String(row.nama || "").trim(),
      noHp: String(row.no_hp || "").trim()
    };
  }

  function mapCitizenToDb(citizen) {
    return {
      nik: normalizeNik(citizen && citizen.nik),
      nama: String((citizen && citizen.nama) || "").trim().replace(/\s+/g, " "),
      no_hp: String((citizen && citizen.noHp) || "").trim()
    };
  }

  function mapComplaintFromDb(row) {
    if (!row || typeof row !== "object") return null;
    const cat = getTicketCategory(row.kategori);
    const raw = {
      id: String(row.id || ""),
      nik: String(row.nik || ""),
      pelapor: String(row.pelapor || ""),
      kontak: String(row.kontak || ""),
      waktuLapor: String(row.waktu_lapor || row.created_at_display || ""),
      kategori: String(row.kategori || "lainnya"),
      kategoriLabel: String(row.kategori_label || (cat ? cat.label : "")),
      tujuanAwal: String(row.tujuan_awal || "Kabid"),
      posisiSaatIni: String(row.posisi_saat_ini || "Kabid"),
      status: String(row.status || "Proses"),
      detail: String(row.detail || ""),
      createdAt: String(row.created_at_display || row.waktu_lapor || ""),
      attachments: Array.isArray(row.attachments) ? row.attachments : [],
      sanggahan: Array.isArray(row.sanggahan) ? row.sanggahan : [],
      openedBy: row.opened_by && typeof row.opened_by === "object" && !Array.isArray(row.opened_by)
        ? row.opened_by
        : {},
      logs: Array.isArray(row.logs) ? row.logs : []
    };
    const { list } = migrateComplaints([raw]);
    return list[0];
  }

  function mapComplaintToDb(complaint) {
    const cat = getTicketCategory(complaint && complaint.kategori);
    return {
      id: String(complaint.id || ""),
      nik: String(complaint.nik || ""),
      pelapor: String(complaint.pelapor || ""),
      kontak: String(complaint.kontak || ""),
      waktu_lapor: String(complaint.waktuLapor || complaint.createdAt || formatDateTime()),
      kategori: String(complaint.kategori || "lainnya"),
      kategori_label: String(complaint.kategoriLabel || (cat ? cat.label : "")),
      tujuan_awal: normalizeHandlerName(complaint.tujuanAwal || "Kabid"),
      posisi_saat_ini: normalizeHandlerName(complaint.posisiSaatIni || "Kabid"),
      status: String(complaint.status || "Proses"),
      detail: String(complaint.detail || ""),
      created_at_display: String(complaint.createdAt || complaint.waktuLapor || formatDateTime()),
      attachments: Array.isArray(complaint.attachments) ? complaint.attachments : [],
      sanggahan: Array.isArray(complaint.sanggahan) ? complaint.sanggahan : [],
      opened_by: complaint.openedBy && typeof complaint.openedBy === "object" && !Array.isArray(complaint.openedBy)
        ? complaint.openedBy
        : {},
      logs: Array.isArray(complaint.logs) ? complaint.logs : []
    };
  }

  function clone(data) {
    return JSON.parse(JSON.stringify(data));
  }

  function safeRead(storage, key) {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function safeWrite(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // Ignore quota or storage restriction errors
    }
  }

  function safeRemove(storage, key) {
    try {
      storage.removeItem(key);
    } catch (_) {
      // Ignore storage restriction errors
    }
  }

  function normalizeRoleKey(role) {
    const raw = String(role || "").trim();
    const lower = raw.toLowerCase();
    if (
      lower === "kabid" ||
      lower === "kabid_1" ||
      lower === "kabid_2" ||
      lower === "kabid_3" ||
      lower === "kabid1" ||
      lower === "kabid2" ||
      lower === "kabid3"
    ) {
      return "kabid";
    }
    return raw;
  }

  function normalizeHandlerName(value) {
    const raw = String(value || "").trim();
    if (!raw) return raw;
    if (/^(?:kepala\s+bidang|kabid)(?:\s*[123])?(?:\s*[·•-]\s*(?:dafduk|capil|piak))?$/i.test(raw)) {
      return "Kabid";
    }
    return raw;
  }

  function normalizeKabidText(text) {
    if (typeof text !== "string" || !text) return text;
    return text
      .replace(/\(\s*Kabid\s*[123]\s*\)/gi, "(Kabid)")
      .replace(/\bKepala\s+Bidang\s*[123]\b/gi, "Kabid")
      .replace(/\bKabid\s*[123](?:\s*[·•-]\s*(?:Dafduk|Capil|PIAK))?\b/gi, "Kabid");
  }

  function getHandlerRoleKey(handlerName) {
    const normalized = normalizeHandlerName(handlerName);
    const lower = String(normalized || "").trim().toLowerCase();
    if (!lower) return "";
    if (lower === "kabid") return "kabid";
    if (lower === "sekretaris dinas" || lower === "sekdin" || lower === "sekretaris") {
      return "sekretaris";
    }
    if (lower === "kepala dinas" || lower === "kadin") return "kadin";
    if (lower === "petugas loket" || lower === "petugas") return "petugas";
    if (lower === "admin" || lower === "administrator") return "admin";
    return "";
  }

  function getHandlerOpenRecord(complaint) {
    if (!complaint || !complaint.openedBy || typeof complaint.openedBy !== "object") {
      return null;
    }
    const handlerRole = getHandlerRoleKey(complaint.posisiSaatIni);
    if (!handlerRole) return null;
    const record = complaint.openedBy[handlerRole];
    return record && typeof record === "object" ? record : null;
  }

  function isComplaintUnopened(complaint) {
    if (!complaint || complaint.status === "Selesai") return false;
    const handlerRole = getHandlerRoleKey(complaint.posisiSaatIni);
    if (!handlerRole) return false;
    return !getHandlerOpenRecord(complaint);
  }

  function normalizeRoleActor(actor, fallbackRoleOrHandler) {
    const raw = normalizeKabidText(String(actor || "").trim());
    if (raw) {
      return raw;
    }
    const fallbackKey = getHandlerRoleKey(fallbackRoleOrHandler) || normalizeRoleKey(fallbackRoleOrHandler);
    if (fallbackKey && ROLE_META[fallbackKey]) {
      return ROLE_META[fallbackKey].badge;
    }
    return "-";
  }

  function migrateRoles(list) {
    const source = Array.isArray(list) ? list : [];
    const activeByRole = new Map();

    source.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const roleKey = normalizeRoleKey(entry.role);
      if (!ROLE_META[roleKey]) return;
      const isActive = Boolean(entry.active);
      if (!activeByRole.has(roleKey)) {
        activeByRole.set(roleKey, isActive);
      } else if (isActive) {
        activeByRole.set(roleKey, true);
      }
    });

    const normalized = DEFAULT_ROLES.map((def) => ({
      id: def.id,
      role: def.role,
      active: def.role === "admin" ? true : activeByRole.has(def.role) ? activeByRole.get(def.role) : def.active
    }));

    const changed = JSON.stringify(source) !== JSON.stringify(normalized);
    return { list: normalized, changed };
  }

  function migrateComplaints(list) {
    let changed = false;
    const migrated = list.map((item) => {
      if (!item || typeof item !== "object") return item;
      const next = clone(item);

      const nextTujuan = normalizeHandlerName(next.tujuanAwal);
      if (nextTujuan !== next.tujuanAwal) {
        next.tujuanAwal = nextTujuan;
        changed = true;
      }

      if ("alamat" in next) {
        delete next.alamat;
        changed = true;
      }

      const nextPosisi = normalizeHandlerName(next.posisiSaatIni);
      if (nextPosisi !== next.posisiSaatIni) {
        next.posisiSaatIni = nextPosisi;
        changed = true;
      }

      if (Array.isArray(next.logs)) {
        next.logs.forEach((log) => {
          if (!log || typeof log !== "object") return;
          const nextRole = normalizeHandlerName(log.role);
          if (nextRole !== log.role) {
            log.role = nextRole;
            changed = true;
          }
          const nextActor = normalizeRoleActor(log.actor, log.role);
          if (nextActor !== log.actor) {
            log.actor = nextActor;
            changed = true;
          }
          const nextAction = normalizeKabidText(log.action);
          if (nextAction !== log.action) {
            log.action = nextAction;
            changed = true;
          }
          const nextNote = normalizeKabidText(log.note);
          if (nextNote !== log.note) {
            log.note = nextNote;
            changed = true;
          }
        });
      }

      if (Array.isArray(next.sanggahan)) {
        next.sanggahan.forEach((s) => {
          if (!s || typeof s !== "object") return;
          const nextSTujuan = normalizeHandlerName(s.tujuan);
          if (nextSTujuan !== s.tujuan) {
            s.tujuan = nextSTujuan;
            changed = true;
          }
          if (typeof s.petugas === "string" && s.petugas) {
            const nextPetugas = normalizeRoleActor(s.petugas, "petugas");
            if (nextPetugas !== s.petugas) {
              s.petugas = nextPetugas;
              changed = true;
            }
          }
          ["jawabanDisanggah", "tanggapan"].forEach((key) => {
            if (s[key] && typeof s[key] === "object") {
              const nextR = normalizeHandlerName(s[key].role);
              if (nextR !== s[key].role) {
                s[key].role = nextR;
                changed = true;
              }
              const nextA = normalizeRoleActor(s[key].actor, s[key].role);
              if (nextA !== s[key].actor) {
                s[key].actor = nextA;
                changed = true;
              }
            }
          });
        });
      }

      if (!next.openedBy || typeof next.openedBy !== "object" || Array.isArray(next.openedBy)) {
        const inferred = {};
        if (Array.isArray(next.logs)) {
          next.logs.forEach((log) => {
            if (!log || typeof log !== "object") return;
            const roleKey = getHandlerRoleKey(log.role);
            if (!roleKey) return;
            if (
              log.type === "input" ||
              log.type === "selesai" ||
              log.type === "tanggapan_sanggah" ||
              log.type === "eskalasi"
            ) {
              inferred[roleKey] = {
                at: log.time || next.createdAt || "",
                actor: normalizeKabidText(log.actor || "")
              };
            }
          });
        }
        // If still active and last log was escalation/sanggah to current holder, ensure current holder stays unopened
        if (next.status !== "Selesai" && Array.isArray(next.logs) && next.logs.length > 0) {
          const lastLog = next.logs[next.logs.length - 1];
          const currentHandlerKey = getHandlerRoleKey(next.posisiSaatIni);
          if (
            currentHandlerKey &&
            (lastLog.type === "input" || lastLog.type === "eskalasi" || lastLog.type === "sanggah") &&
            getHandlerRoleKey(lastLog.role) !== currentHandlerKey
          ) {
            delete inferred[currentHandlerKey];
          }
        }
        next.openedBy = inferred;
        changed = true;
      } else {
        const normalizedOpened = {};
        Object.keys(next.openedBy).forEach((rawKey) => {
          const normKey = normalizeRoleKey(rawKey);
          const rec = next.openedBy[rawKey];
          if (normKey !== rawKey) changed = true;
            if (rec && typeof rec === "object") {
              const normActor = normalizeRoleActor(rec.actor || "", normKey);
              if (normActor !== (rec.actor || "")) changed = true;
              if (!normalizedOpened[normKey]) {
                normalizedOpened[normKey] = {
                  at: rec.at || "",
                  actor: normActor
                };
              }
            }
        });
        next.openedBy = normalizedOpened;
      }

      return next;
    });

    return { list: migrated, changed };
  }

  // ==========================================================================
  // Local Server Data Operations (Roles, Citizens, Complaints)
  // ==========================================================================
  async function fetchRoles() {
    const res = await localApiJson("/api/roles");
    const { list } = migrateRoles(res.data || []);
    return list;
  }

  async function updateRoleActive(roleKey, active) {
    const normalized = normalizeRoleKey(roleKey);
    if (!ROLE_META[normalized] || normalized === "admin") {
      throw new Error("Peran Admin tidak dapat dinonaktifkan.");
    }
    const res = await localApiJson(`/api/roles/${encodeURIComponent(normalized)}`, {
      method: "PATCH",
      body: { active: Boolean(active) }
    });
    return res.data;
  }

  async function checkRoleActiveRemote(roleKey) {
    const normalized = normalizeRoleKey(roleKey);
    if (normalized === "admin") return true;
    const roles = await fetchRoles();
    const found = roles.find((r) => r.role === normalized);
    return found ? Boolean(found.active) : false;
  }

  async function fetchCitizens() {
    const res = await localApiJson("/api/citizens");
    return dedupeCitizens((res.data || []).map(mapCitizenFromDb).filter(Boolean));
  }

  async function upsertCitizenRemote(citizen) {
    const row = mapCitizenToDb(citizen);
    if (row.nik.length !== INPUT_LIMITS.nikLength) {
      throw new Error("NIK harus terdiri dari 16 digit angka.");
    }
    const nameCheck = validatePelapor(row.nama);
    if (!nameCheck.ok) {
      throw new Error(nameCheck.message);
    }
    row.nama = nameCheck.value;
    const phoneCheck = validatePhoneNumber(row.no_hp);
    if (!phoneCheck.ok) {
      throw new Error(phoneCheck.message);
    }
    row.no_hp = phoneCheck.value;
    const res = await localApiJson(`/api/citizens/${encodeURIComponent(row.nik)}`, {
      method: "PUT",
      body: row
    });
    return mapCitizenFromDb(res.data);
  }

  async function deleteCitizenRemote(nik) {
    const normalized = normalizeNik(nik);
    if (normalized.length !== 16) return;
    await localApiJson(`/api/citizens/${encodeURIComponent(normalized)}`, {
      method: "DELETE"
    });
  }

  async function fetchComplaints() {
    const res = await localApiJson("/api/complaints");
    return (res.data || []).map(mapComplaintFromDb).filter(Boolean);
  }

  async function generateNextTicketId(fallbackList = []) {
    try {
      const res = await localApiJson("/api/complaints/next-id");
      if (res && res.nextId) return String(res.nextId);
    } catch (_) {
      // Fall back to client-side scan if endpoint transiently fails
    }

    const year = new Date().getFullYear();
    const prefix = `TK-${year}-`;
    let maxSeq = 0;
    if (Array.isArray(fallbackList)) {
      fallbackList.forEach((c) => {
        const match = String((c && c.id) || "").match(/(\d+)$/);
        if (match) {
          const num = parseInt(match[1], 10);
          if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
        }
      });
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
  }

  async function createComplaintRemote(complaint, { interactions = [], returnBundle = false } = {}) {
    const payload = mapComplaintToDb(complaint);
    if (normalizeNik(payload.nik).length !== INPUT_LIMITS.nikLength) {
      throw new Error("NIK pelapor wajib terdiri dari 16 digit angka.");
    }
    const nameCheck = validatePelapor(payload.pelapor);
    if (!nameCheck.ok) {
      throw new Error(nameCheck.message);
    }
    payload.pelapor = nameCheck.value;
    const phoneCheck = validatePhoneNumber(payload.kontak);
    if (!phoneCheck.ok) {
      throw new Error(phoneCheck.message);
    }
    payload.kontak = phoneCheck.value;
    const detailCheck = validateComplaintDetail(payload.detail);
    if (!detailCheck.ok) {
      throw new Error(detailCheck.message);
    }
    payload.detail = detailCheck.value;

    if (Array.isArray(interactions) && interactions.length > 0) {
      payload.interactions = interactions.slice(0, 15).map((item) => ({
        staffName: item.staffName,
        staffRole: item.staffRole,
        unitDetail: item.unitDetail || "",
        interactionDate: item.interactionDate || "",
        notes: item.notes || "",
        source: "create_ticket"
      }));
    }

    const res = await localApiJson("/api/complaints", {
      method: "POST",
      body: payload
    });
    const mappedComplaint = mapComplaintFromDb(res.data);
    const mappedInteractions = Array.isArray(res.interactions)
      ? res.interactions.map(mapInteractionFromDb).filter(Boolean)
      : [];
    if (returnBundle) {
      return { complaint: mappedComplaint, interactions: mappedInteractions };
    }
    return mappedComplaint;
  }

  async function updateComplaintRemote(complaint) {
    const payload = mapComplaintToDb(complaint);
    const { id, ...fields } = payload;
    const res = await localApiJson(`/api/complaints/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: fields
    });
    return mapComplaintFromDb(res.data);
  }

  async function deleteComplaintRemote(ticketId) {
    await localApiJson(`/api/complaints/${encodeURIComponent(String(ticketId || ""))}`, {
      method: "DELETE"
    });
  }

  // ==========================================================================
  // Citizen Contact / Interaction Records (Pihak Selain Kabid: Kasi, Staf, dll.)
  // ==========================================================================
  async function fetchInteractions({ nik = "", complaintId = "" } = {}) {
    const params = new URLSearchParams();
    const cleanNik = normalizeNik(nik);
    if (cleanNik.length === 16) params.set("nik", cleanNik);
    const cleanCid = String(complaintId || "").trim();
    if (cleanCid) params.set("complaintId", cleanCid);
    const qs = params.toString();
    const res = await localApiJson(`/api/interactions${qs ? `?${qs}` : ""}`);
    return (res.data || []).map(mapInteractionFromDb).filter(Boolean);
  }

  async function createInteractionsRemote({
    nik,
    complaintId = "",
    items = [],
    source = "manual",
    appendTicketLog = false
  }) {
    const cleanNik = normalizeNik(nik);
    if (cleanNik.length !== INPUT_LIMITS.nikLength) {
      throw new Error("NIK masyarakat wajib terdiri dari 16 digit angka.");
    }
    const rawList = Array.isArray(items) ? items : [items];
    const validated = [];
    for (const raw of rawList) {
      const check = validateInteractionEntry(raw);
      if (!check.ok) throw new Error(check.message);
      validated.push({
        staffName: check.value.staffName,
        staffRole: check.value.staffRole,
        unitDetail: check.value.unitDetail,
        interactionDate: check.value.interactionDate,
        notes: check.value.notes,
        source
      });
    }
    if (validated.length === 0) {
      throw new Error("Minimal satu data pihak terkait wajib diisi.");
    }
    const res = await localApiJson("/api/interactions", {
      method: "POST",
      body: {
        nik: cleanNik,
        complaintId: String(complaintId || "").trim(),
        source,
        appendTicketLog: Boolean(appendTicketLog),
        items: validated
      }
    });
    const savedItems = Array.isArray(res.items)
      ? res.items.map(mapInteractionFromDb).filter(Boolean)
      : res.data
        ? [mapInteractionFromDb(res.data)].filter(Boolean)
        : [];
    return {
      items: savedItems,
      complaint: res.complaint ? mapComplaintFromDb(res.complaint) : null
    };
  }

  async function deleteInteractionRemote(id) {
    const cleanId = String(id || "").trim();
    if (!cleanId) throw new Error("ID record interaksi tidak valid.");
    await localApiJson(`/api/interactions/${encodeURIComponent(cleanId)}`, {
      method: "DELETE"
    });
  }

  // ==========================================================================
  // Unit Notification Emails (1 Email = Strictly 1 Unit)
  // ==========================================================================
  function mapNotificationEmailFromDb(row) {
    if (!row || typeof row !== "object") return null;
    const unitRole = normalizeRoleKey(row.unit_role);
    if (!getNotificationUnitMeta(unitRole)) return null;
    return {
      id: Number(row.id),
      unitRole,
      email: normalizeEmail(row.email),
      recipientName: String(row.recipient_name || "").trim(),
      active: row.active !== false,
      createdAt: String(row.created_at || ""),
      updatedAt: String(row.updated_at || "")
    };
  }

  async function fetchUnitNotificationEmails() {
    const res = await localApiJson("/api/notification-emails");
    return (res.data || []).map(mapNotificationEmailFromDb).filter(Boolean);
  }

  async function findNotificationEmailOwnerRemote(email) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) return null;
    const res = await localApiJson(
      `/api/notification-emails/lookup?email=${encodeURIComponent(cleanEmail)}`
    );
    return mapNotificationEmailFromDb(res.data);
  }

  function buildEmailAlreadyRegisteredError(email, ownerUnitRole, attemptedUnitRole) {
    const ownerMeta = getNotificationUnitMeta(ownerUnitRole);
    const ownerLabel = ownerMeta ? ownerMeta.label : ownerUnitRole || "unit lain";
    const isSameUnit = normalizeRoleKey(ownerUnitRole) === normalizeRoleKey(attemptedUnitRole);
    const message = isSameUnit
      ? `Email ${email} sudah terdaftar pada unit ${ownerLabel}.`
      : `Email ${email} sudah terdaftar di unit ${ownerLabel}. Satu email hanya boleh didaftarkan untuk satu unit saja.`;
    const err = new Error(message);
    err.code = "EMAIL_ALREADY_REGISTERED";
    err.ownerUnitRole = ownerUnitRole;
    err.ownerUnitLabel = ownerLabel;
    err.isSameUnit = isSameUnit;
    return err;
  }

  async function registerUnitNotificationEmailRemote({ unitRole, email, recipientName = "" }) {
    const normalizedUnit = normalizeRoleKey(unitRole);
    const unitMeta = getNotificationUnitMeta(normalizedUnit);
    if (!unitMeta) {
      throw new Error("Unit tujuan notifikasi tidak valid.");
    }

    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) {
      throw new Error("Format alamat email tidak valid.");
    }

    const cleanName = String(recipientName || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 120);

    try {
      const res = await localApiJson("/api/notification-emails", {
        method: "POST",
        body: {
          unitRole: normalizedUnit,
          email: cleanEmail,
          recipientName: cleanName
        }
      });
      return mapNotificationEmailFromDb(res.data);
    } catch (err) {
      if (err && err.code === "EMAIL_ALREADY_REGISTERED") {
        throw buildEmailAlreadyRegisteredError(
          cleanEmail,
          (err.payload && err.payload.ownerUnitRole) || "",
          normalizedUnit
        );
      }
      throw err;
    }
  }

  async function toggleUnitNotificationEmailRemote(id, active) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error("ID email notifikasi tidak valid.");
    }
    const res = await localApiJson(`/api/notification-emails/${numericId}`, {
      method: "PATCH",
      body: { active: Boolean(active) }
    });
    return mapNotificationEmailFromDb(res.data);
  }

  async function deleteUnitNotificationEmailRemote(id) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error("ID email notifikasi tidak valid.");
    }
    await localApiJson(`/api/notification-emails/${numericId}`, {
      method: "DELETE"
    });
  }

  async function fetchEmailServiceStatus() {
    try {
      const res = await fetch("/api/notify-email", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });
      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        return {
          ok: false,
          configured: false,
          provider: "unavailable",
          providerLabel: "API tidak tersedia"
        };
      }
      return await res.json();
    } catch (_) {
      return {
        ok: false,
        configured: false,
        provider: "unavailable",
        providerLabel: "Tidak terhubung"
      };
    }
  }

  async function sendTicketNotificationEmail({ ticketId, eventType = "new_ticket", actionNote = "" }) {
    if (!ticketId) {
      return { ok: false, skipped: true, reason: "no_ticket", sentCount: 0 };
    }
    try {
      const res = await fetch("/api/notify-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify({
          mode: "ticket",
          ticketId: String(ticketId),
          eventType: String(eventType || "new_ticket"),
          actionNote: String(actionNote || "")
        })
      });
      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        return { ok: false, reason: "api_unavailable", sentCount: 0 };
      }
      return await res.json();
    } catch (err) {
      console.error("[notify-email] Failed to call /api/notify-email:", err);
      return {
        ok: false,
        reason: "network_error",
        sentCount: 0,
        message: "Gagal menghubungi layanan notifikasi email lokal."
      };
    }
  }

  async function sendTestNotificationEmail(emailId) {
    let res;
    try {
      res = await fetch("/api/notify-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify({
          mode: "test",
          emailId: Number(emailId)
        })
      });
    } catch (_) {
      throw new Error("Tidak dapat menghubungi server /api/notify-email.");
    }
    const contentType = String(res.headers.get("content-type") || "").toLowerCase();
    const payload = contentType.includes("application/json")
      ? await res.json().catch(() => null)
      : null;
    if (!payload) {
      throw new Error(
        "Layanan /api/notify-email tidak tersedia. Pastikan server lokal berjalan via 'npm start'."
      );
    }
    if (!res.ok || !payload.ok) {
      throw new Error(payload.message || "Gagal mengirim email uji coba.");
    }
    return payload;
  }

  // ==========================================================================
  // Device Activity Monitoring (Admin-only reads & cleanup)
  // ==========================================================================
  const DEVICE_ONLINE_WINDOW_MS = 2 * 60 * 1000;

  const DEVICE_PAGE_LABELS = Object.freeze({
    login: "Halaman Masuk",
    overview: "Ringkasan",
    statistics: "Statistik Pengaduan",
    complaints: "Daftar Pengaduan",
    create: "Buat Pengaduan",
    presence: "Status Akun",
    users: "Peran & Akun",
    citizens: "Data Masyarakat",
    notifications: "Notifikasi Email",
    devices: "Aktivitas Perangkat"
  });

  function mapDeviceActivityFromDb(row) {
    if (!row || typeof row !== "object" || !row.device_id) return null;
    const rawSessions = Array.isArray(row.recent_sessions) ? row.recent_sessions : [];
    const recentSessions = rawSessions
      .filter((item) => item && typeof item === "object")
      .slice(0, 10)
      .map((item) => ({
        startedAt: String(item.started_at || ""),
        endedAt: String(item.ended_at || item.started_at || ""),
        role: String(item.role || "guest").toLowerCase(),
        actor: String(item.actor || "").trim(),
        page: String(item.page || "login").toLowerCase()
      }));

    return {
      deviceId: String(row.device_id),
      deviceType: String(row.device_type || "unknown").toLowerCase(),
      deviceName: String(row.device_name || "").trim(),
      osName: String(row.os_name || "").trim(),
      browserName: String(row.browser_name || "").trim(),
      browserVersion: String(row.browser_version || "").trim(),
      screenInfo: String(row.screen_info || "").trim(),
      timezone: String(row.timezone || "").trim(),
      language: String(row.language || "").trim(),
      ipAddress: String(row.ip_address || "").trim(),
      locationLabel: String(row.location_label || "").trim(),
      lastRole: String(row.last_role || "guest").toLowerCase(),
      lastActor: String(row.last_actor || "").trim(),
      currentPage: String(row.current_page || "login").toLowerCase(),
      isOnlineFlag: Boolean(row.is_online),
      firstSeenAt: String(row.first_seen_at || ""),
      sessionStartedAt: String(row.session_started_at || row.first_seen_at || ""),
      lastSeenAt: String(row.last_seen_at || ""),
      visitCount: Math.max(1, Number(row.visit_count) || 1),
      recentSessions
    };
  }

  // ==========================================================================
  // Personnel Accounts (Admin Management + Sign Up)
  // ==========================================================================
  function validateUsername(value) {
    const clean = String(value ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .trim()
      .replace(/\s+/g, " ");
    if (!clean) {
      return { ok: false, value: "", message: "Nama (username) wajib diisi." };
    }
    if (clean.length < 2) {
      return { ok: false, value: clean, message: "Nama (username) minimal 2 karakter." };
    }
    if (clean.length > 60) {
      return { ok: false, value: clean, message: "Nama (username) maksimal 60 karakter." };
    }
    if (!/^[\p{L}\p{N}\s.,'_-]+$/u.test(clean)) {
      return {
        ok: false,
        value: clean,
        message: "Nama hanya boleh berisi huruf, angka, spasi, titik, koma, tanda hubung (-), atau apostrof."
      };
    }
    return { ok: true, value: clean };
  }

  function validateAccountPassword(value) {
    if (typeof value !== "string" || value.length === 0 || value.trim().length === 0) {
      return { ok: false, message: "Kata sandi wajib diisi." };
    }
    if (value.length < 4) {
      return { ok: false, message: "Kata sandi minimal 4 karakter." };
    }
    if (value.length > LOGIN_GUARD_CONFIG.maxPasswordLength) {
      return {
        ok: false,
        message: `Kata sandi maksimal ${LOGIN_GUARD_CONFIG.maxPasswordLength} karakter.`
      };
    }
    return { ok: true, value };
  }

  function mapAccountFromDb(row) {
    if (!row || typeof row !== "object") return null;
    const role = normalizeRoleKey(row.role);
    if (!ROLE_META[role]) return null;
    return {
      id: Number(row.id),
      role,
      username: String(row.username || "").trim(),
      active: row.active !== false,
      hasPassword: Boolean(row.has_password),
      canRevealPassword: Boolean(row.can_reveal_password),
      activeSessions: Number(row.active_sessions || 0),
      lastSeenAt: String(row.last_seen_at || ""),
      createdAt: String(row.created_at || ""),
      updatedAt: String(row.updated_at || "")
    };
  }

  async function fetchAccounts() {
    const res = await localApiJson("/api/users");
    return (res.data || []).map(mapAccountFromDb).filter(Boolean);
  }

  async function createAccountRemote({ role, username, password }) {
    const normalizedRole = normalizeRoleKey(role);
    const check = validateUsername(username);
    if (!check.ok) throw new Error(check.message);
    const passCheck = validateAccountPassword(password);
    if (!passCheck.ok) throw new Error(passCheck.message);
    const res = await localApiJson("/api/users", {
      method: "POST",
      body: { role: normalizedRole, username: check.value, password: passCheck.value }
    });
    return mapAccountFromDb(res.data);
  }

  async function updateAccountRemote(id, payload) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error("ID akun tidak valid.");
    }
    const res = await localApiJson(`/api/users/${numericId}`, {
      method: "PATCH",
      body: payload || {}
    });
    return {
      account: mapAccountFromDb(res.data),
      roleChanged: Boolean(res.roleChanged),
      passwordChanged: Boolean(res.passwordChanged),
      sessionsRevoked: Number(res.sessionsRevoked || 0)
    };
  }

  async function forceLogoutAccountRemote(id) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error("ID akun tidak valid.");
    }
    const res = await localApiJson(`/api/users/${numericId}/logout`, {
      method: "POST"
    });
    return {
      account: mapAccountFromDb(res.data),
      revokedCount: Number(res.revokedCount || 0)
    };
  }

  async function revealAccountPasswordRemote(id) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error("ID akun tidak valid.");
    }
    const res = await localApiJson(`/api/users/${numericId}/password`);
    return {
      id: Number(res.id || numericId),
      role: normalizeRoleKey(res.role),
      username: String(res.username || ""),
      available: Boolean(res.available),
      password: String(res.password || ""),
      message: String(res.message || "")
    };
  }

  async function deleteAccountRemote(id) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error("ID akun tidak valid.");
    }
    const res = await localApiJson(`/api/users/${numericId}`, {
      method: "DELETE"
    });
    return {
      revokedCount: Number(res.revokedCount || 0)
    };
  }

  function mapAccountStatusFromDb(row) {
    if (!row || typeof row !== "object") return null;
    const role = normalizeRoleKey(row.role);
    if (!ROLE_META[role]) return null;
    return {
      key: String(row.key || `${role}_${row.account_id || "root"}`),
      accountId: row.account_id ? Number(row.account_id) : null,
      role,
      roleLabel: String(row.role_label || ROLE_META[role].badge),
      username: String(row.username || ROLE_META[role].badge).trim(),
      isOnline: Boolean(row.is_online),
      activeSessions: Number(row.active_sessions || 0),
      lastSeenAt: String(row.last_seen_at || ""),
      loggedInAt: String(row.logged_in_at || ""),
      accountEnabled: row.account_enabled !== false,
      divisionEnabled: row.division_enabled !== false,
      isCurrentUser: Boolean(row.is_current_user)
    };
  }

  async function fetchAccountStatus() {
    const res = await localApiJson("/api/account-status");
    const items = Array.isArray(res.data)
      ? res.data.map(mapAccountStatusFromDb).filter(Boolean)
      : [];
    const rawSummary = res.summary && typeof res.summary === "object" ? res.summary : {};
    const online = items.filter((it) => it.isOnline).length;
    const byRole = Array.isArray(rawSummary.byRole)
      ? rawSummary.byRole.map((r) => ({
          role: normalizeRoleKey(r.role),
          roleLabel: String(r.role_label || (ROLE_META[r.role] && ROLE_META[r.role].badge) || r.role),
          total: Number(r.total || 0),
          online: Number(r.online || 0),
          offline: Number(r.offline || 0)
        }))
      : [];
    return {
      serverTime: String(res.serverTime || new Date().toISOString()),
      summary: {
        total: Number(rawSummary.total ?? items.length),
        online: Number(rawSummary.online ?? online),
        offline: Number(rawSummary.offline ?? items.length - online),
        totalSessions: Number(rawSummary.totalSessions || 0),
        byRole
      },
      items
    };
  }

  function isDeviceCurrentlyOnline(device, nowMs = Date.now()) {
    if (!device || !device.isOnlineFlag || !device.lastSeenAt) return false;
    const seenMs = Date.parse(device.lastSeenAt);
    if (!Number.isFinite(seenMs)) return false;
    return nowMs - seenMs <= DEVICE_ONLINE_WINDOW_MS;
  }

  async function fetchDeviceActivities({ limit = 200 } = {}) {
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
    const res = await localApiJson(`/api/device-activity?limit=${safeLimit}`);
    return (res.data || []).map(mapDeviceActivityFromDb).filter(Boolean);
  }

  async function deleteDeviceActivityRemote(deviceId) {
    const cleanId = String(deviceId || "").trim();
    if (!cleanId) return;
    await localApiJson(`/api/device-activity/${encodeURIComponent(cleanId)}`, {
      method: "DELETE"
    });
  }

  async function pruneOldDeviceActivitiesRemote(olderThanDays = 30) {
    const days = Math.max(1, Math.min(365, Number(olderThanDays) || 30));
    const res = await localApiJson("/api/device-activity/prune", {
      method: "POST",
      body: { olderThanDays: days }
    });
    return Number(res.removed || 0);
  }

  function loadRoles() {
    return clone(DEFAULT_ROLES);
  }

  function saveRoles() {}

  function loadComplaints() {
    return [];
  }

  function saveComplaints() {}

  function hasStoredCitizens() {
    return true;
  }

  function loadCitizens() {
    return [];
  }

  function saveCitizens() {}

  function normalizeNik(value) {
    return String(value || "").replace(/\D/g, "").slice(0, INPUT_LIMITS.nikLength);
  }

  function sanitizePelaporInput(value) {
    return String(value || "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .slice(0, INPUT_LIMITS.pelaporMax);
  }

  function normalizePelaporValue(value) {
    return String(value || "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function validatePelapor(value) {
    const clean = normalizePelaporValue(value);
    if (!clean) {
      return { ok: false, value: "", message: "Nama pelapor wajib diisi." };
    }
    if (clean.length < INPUT_LIMITS.pelaporMin) {
      return {
        ok: false,
        value: clean,
        message: `Nama pelapor minimal ${INPUT_LIMITS.pelaporMin} karakter.`
      };
    }
    if (clean.length > INPUT_LIMITS.pelaporMax) {
      return {
        ok: false,
        value: clean,
        message: `Nama pelapor maksimal ${INPUT_LIMITS.pelaporMax} karakter (saat ini ${clean.length} karakter).`
      };
    }
    return { ok: true, value: clean };
  }

  function countPhoneDigits(value) {
    return String(value || "").replace(/\D/g, "").length;
  }

  function sanitizePhoneInput(value) {
    const raw = String(value || "");
    let result = "";
    let digitCount = 0;

    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (ch === "+") {
        if (result.length === 0) {
          result += "+";
        }
      } else if (ch >= "0" && ch <= "9") {
        if (digitCount < INPUT_LIMITS.kontakMaxDigits) {
          result += ch;
          digitCount += 1;
        }
      } else if (ch === "-" || ch === " ") {
        const last = result[result.length - 1];
        if (
          digitCount > 0 &&
          digitCount < INPUT_LIMITS.kontakMaxDigits &&
          last !== "+" &&
          last !== "-" &&
          last !== " "
        ) {
          result += ch;
        }
      }
      if (result.length >= INPUT_LIMITS.kontakMaxLength) {
        break;
      }
    }

    return result;
  }

  function validatePhoneNumber(value) {
    const clean = String(value || "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .trim()
      .replace(/\s+/g, " ");
    if (!clean) {
      return { ok: true, value: "", digits: "" };
    }
    if (clean.length > INPUT_LIMITS.kontakMaxLength) {
      return {
        ok: false,
        value: clean,
        message: `Nomor HP maksimal ${INPUT_LIMITS.kontakMaxLength} karakter (saat ini ${clean.length} karakter).`
      };
    }
    if (!/^\+?[0-9][0-9\s-]*$/.test(clean)) {
      return {
        ok: false,
        value: clean,
        message: "Nomor HP hanya boleh berisi angka, spasi, tanda hubung (-), atau awalan (+)."
      };
    }
    const rawDigits = clean.replace(/\D/g, "");
    if (rawDigits.length < INPUT_LIMITS.kontakMinDigits) {
      return {
        ok: false,
        value: clean,
        message: `Nomor HP minimal ${INPUT_LIMITS.kontakMinDigits} digit angka, atau kosongkan karena bersifat opsional.`
      };
    }
    if (rawDigits.length > INPUT_LIMITS.kontakMaxDigits) {
      return {
        ok: false,
        value: clean,
        message: `Nomor HP maksimal ${INPUT_LIMITS.kontakMaxDigits} digit angka (saat ini ${rawDigits.length} digit).`
      };
    }
    return { ok: true, value: clean, digits: rawDigits };
  }

  function sanitizeMultilineText(value, maxLength = INPUT_LIMITS.detailMax) {
    const normalized = String(value || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    return normalized.length > maxLength ? normalized.slice(0, maxLength) : normalized;
  }

  function validateComplaintDetail(value) {
    const clean = String(value || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .trim();
    if (!clean) {
      return { ok: false, value: "", message: "Rincian keluhan wajib diisi." };
    }
    if (clean.length < INPUT_LIMITS.detailMin) {
      return {
        ok: false,
        value: clean,
        message: `Rincian keluhan minimal ${INPUT_LIMITS.detailMin} karakter agar kendala pelapor jelas.`
      };
    }
    if (clean.length > INPUT_LIMITS.detailMax) {
      return {
        ok: false,
        value: clean,
        message: `Rincian keluhan maksimal ${INPUT_LIMITS.detailMax.toLocaleString("id-ID")} karakter (saat ini ${clean.length.toLocaleString("id-ID")} karakter).`
      };
    }
    return { ok: true, value: clean };
  }

  function validateTextLength(value, { label = "Isian", min = 0, max = 1000, optional = false } = {}) {
    const clean = String(value || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .trim();
    if (!clean) {
      if (optional) return { ok: true, value: "" };
      return { ok: false, value: "", message: `${label} wajib diisi.` };
    }
    if (min > 0 && clean.length < min) {
      return {
        ok: false,
        value: clean,
        message: `${label} minimal ${min} karakter.`
      };
    }
    if (max > 0 && clean.length > max) {
      return {
        ok: false,
        value: clean,
        message: `${label} maksimal ${max.toLocaleString("id-ID")} karakter (saat ini ${clean.length.toLocaleString("id-ID")} karakter).`
      };
    }
    return { ok: true, value: clean };
  }

  function normalizeName(value) {
    return String(value || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  }

  function normalizePhone(value) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("62") && digits.length >= 10) {
      digits = "0" + digits.slice(2);
    }
    return digits;
  }

  function dedupeCitizens(list) {
    const map = new Map();
    (Array.isArray(list) ? list : []).forEach((item) => {
      const nik = normalizeNik(item && item.nik);
      if (nik.length !== 16) return;
      const existing = map.get(nik);
      if (!existing) {
        map.set(nik, {
          nik,
          nama: String(item.nama || "").trim(),
          noHp: String(item.noHp || "").trim()
        });
      } else {
        if (!existing.nama && item.nama) existing.nama = String(item.nama).trim();
        if (!existing.noHp && item.noHp) existing.noHp = String(item.noHp).trim();
      }
    });
    return Array.from(map.values());
  }

  function findCitizenByNik(nik, citizensList) {
    const normalized = normalizeNik(nik);
    if (normalized.length !== 16) return null;
    const source = Array.isArray(citizensList) ? citizensList : loadCitizens();
    return source.find((c) => normalizeNik(c.nik) === normalized) || null;
  }

  function findCitizensByPhone(phone, citizensList, excludeNik = "") {
    const targetPhone = normalizePhone(phone);
    if (targetPhone.length < 8) return [];
    const excluded = normalizeNik(excludeNik);
    const source = Array.isArray(citizensList) ? citizensList : loadCitizens();
    return source.filter((c) => {
      if (excluded && normalizeNik(c.nik) === excluded) return false;
      const cPhone = normalizePhone(c.noHp);
      return cPhone.length >= 8 && cPhone === targetPhone;
    });
  }

  function findCitizensByName(name, citizensList, excludeNik = "") {
    const targetName = normalizeName(name);
    if (targetName.length < 3) return [];
    const excluded = normalizeNik(excludeNik);
    const source = Array.isArray(citizensList) ? citizensList : loadCitizens();
    return source.filter((c) => {
      if (excluded && normalizeNik(c.nik) === excluded) return false;
      return normalizeName(c.nama) === targetName;
    });
  }

  function upsertCitizen(citizensList, payload) {
    const nik = normalizeNik(payload && payload.nik);
    if (nik.length !== 16) {
      return { citizen: null, created: false, phoneUpdated: false, nameUpdated: false };
    }

    const nama = String((payload && payload.nama) || "").trim().replace(/\s+/g, " ");
    const noHp = String((payload && payload.noHp) || "").trim();
    const updateName = Boolean(payload && payload.updateName);

    const existing = citizensList.find((c) => normalizeNik(c.nik) === nik);
    if (!existing) {
      const createdRecord = { nik, nama, noHp };
      citizensList.push(createdRecord);
      return {
        citizen: createdRecord,
        created: true,
        phoneUpdated: false,
        previousPhone: "",
        nameUpdated: false,
        previousName: ""
      };
    }

    let phoneUpdated = false;
    const previousPhone = existing.noHp || "";
    if (noHp && normalizePhone(noHp) !== normalizePhone(existing.noHp)) {
      existing.noHp = noHp;
      phoneUpdated = true;
    }

    let nameUpdated = false;
    const previousName = existing.nama || "";
    if (updateName && nama && normalizeName(nama) !== normalizeName(existing.nama)) {
      existing.nama = nama;
      nameUpdated = true;
    } else if (!existing.nama && nama) {
      existing.nama = nama;
    }

    return {
      citizen: existing,
      created: false,
      phoneUpdated,
      previousPhone,
      nameUpdated,
      previousName
    };
  }

  function migrateSession(session) {
    if (!session || typeof session !== "object") return { session, changed: false };
    let changed = false;
    const next = Object.assign({}, session);

    const nextRole = normalizeRoleKey(next.role);
    if (nextRole !== next.role) {
      next.role = nextRole;
      changed = true;
    }

    if ("email" in next) {
      delete next.email;
      changed = true;
    }

    const roleBadge = ROLE_META[next.role]?.badge || next.role;
    if (next.role === "admin") {
      if (next.name !== roleBadge) {
        next.name = roleBadge;
        changed = true;
      }
      if ("username" in next && next.username) {
        next.username = "";
        changed = true;
      }
    } else {
      const cleanUser = String(next.username || "").trim();
      const desiredName = cleanUser || String(next.name || "").trim() || roleBadge;
      if (next.name !== desiredName) {
        next.name = desiredName;
        changed = true;
      }
      if (next.roleLabel !== roleBadge) {
        next.roleLabel = roleBadge;
        changed = true;
      }
    }

    return { session: next, changed };
  }

  function getSession() {
    const fromSession = safeRead(global.sessionStorage, STORAGE_KEYS.session);
    if (fromSession) {
      const { session, changed } = migrateSession(fromSession);
      if (changed) {
        safeWrite(global.sessionStorage, STORAGE_KEYS.session, session);
      }
      return session;
    }
    const fromLocal = safeRead(global.localStorage, STORAGE_KEYS.session);
    if (fromLocal) {
      const { session, changed } = migrateSession(fromLocal);
      if (changed) {
        safeWrite(global.localStorage, STORAGE_KEYS.session, session);
      }
      return session;
    }
    return null;
  }

  function saveSession(session, remember) {
    if (remember) {
      safeWrite(global.localStorage, STORAGE_KEYS.session, session);
      safeRemove(global.sessionStorage, STORAGE_KEYS.session);
    } else {
      safeWrite(global.sessionStorage, STORAGE_KEYS.session, session);
      safeRemove(global.localStorage, STORAGE_KEYS.session);
    }
  }

  function clearSession() {
    safeRemove(global.sessionStorage, STORAGE_KEYS.session);
    safeRemove(global.localStorage, STORAGE_KEYS.session);
  }

  async function logout() {
    if (
      global.PortalDeviceTracker &&
      typeof global.PortalDeviceTracker.markOffline === "function"
    ) {
      try {
        await global.PortalDeviceTracker.markOffline({ force: true });
      } catch (_) {
        // Proceed with logout even if presence update fails
      }
    }
    try {
      await fetch("/api/logout", {
        method: "POST",
        credentials: "same-origin"
      });
    } catch (_) {
      // Proceed with local cleanup even if server is unreachable
    }
    clearSession();
    // Broadcast logout across all open tabs (works even when session used sessionStorage / remember=false)
    safeWrite(global.localStorage, STORAGE_KEYS.logoutSignal, Date.now());
  }

  async function restoreSession() {
    try {
      const res = await fetch("/api/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });
      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        clearSession();
        return { ok: false, reason: "network_error", session: null };
      }
      const data = await res.json();
      if (!data || !data.ok || !data.session) {
        clearSession();
        return {
          ok: false,
          reason: (data && data.reason) || "none",
          session: null
        };
      }

      const roleKey = normalizeRoleKey(data.session.role);
      const meta = ROLE_META[roleKey];
      if (!meta) {
        clearSession();
        return { ok: false, reason: "invalid_role", session: null };
      }

      const username = roleKey === "admin" ? "" : String(data.session.username || "").trim();
      const displayName =
        roleKey === "admin" ? meta.badge : username || String(data.session.name || "").trim() || meta.badge;

      const isRemembered = Boolean(data.session.remember);
      const sessionObj = {
        role: roleKey,
        name: displayName,
        username,
        roleLabel: meta.badge,
        accountId: data.session.accountId || null,
        userId: data.session.userId || `local_${roleKey}`,
        loggedInAt: data.session.loggedInAt || formatDateTime(),
        remember: isRemembered
      };
      saveSession(sessionObj, isRemembered);
      return { ok: true, reason: "ok", session: sessionObj };
    } catch (err) {
      return { ok: false, reason: "network_error", session: null, error: err };
    }
  }

  function formatDateTime(dateObj) {
    const now = dateObj || new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    return `${y}-${m}-${d} ${hh}:${mm}`;
  }

  function safeCompareStrings(a, b) {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const lenA = a.length;
    const lenB = b.length;
    const maxLen = Math.max(lenA, lenB);
    let diff = lenA ^ lenB;
    for (let i = 0; i < maxLen; i += 1) {
      const codeA = i < lenA ? a.charCodeAt(i) : 0;
      const codeB = i < lenB ? b.charCodeAt(i) : 0;
      diff |= codeA ^ codeB;
    }
    return diff === 0;
  }

  function sanitizeLoginGuardState(raw, now) {
    const maxLockoutMs =
      LOGIN_GUARD_CONFIG.lockoutDurationsMs[LOGIN_GUARD_CONFIG.lockoutDurationsMs.length - 1];
    const src = raw && typeof raw === "object" ? raw : {};

    let attempts = Number.isFinite(Number(src.attempts))
      ? Math.max(0, Math.min(LOGIN_GUARD_CONFIG.maxAttempts, Math.floor(Number(src.attempts))))
      : 0;
    let lockoutLevel = Number.isFinite(Number(src.lockoutLevel))
      ? Math.max(0, Math.min(20, Math.floor(Number(src.lockoutLevel))))
      : 0;
    let lockedUntil = Number.isFinite(Number(src.lockedUntil))
      ? Math.max(0, Math.floor(Number(src.lockedUntil)))
      : 0;
    let lastFailedAt = Number.isFinite(Number(src.lastFailedAt))
      ? Math.max(0, Math.floor(Number(src.lastFailedAt)))
      : 0;

    if (lockedUntil > now + maxLockoutMs) {
      lockedUntil = now + maxLockoutMs;
    }
    if (lastFailedAt > now) {
      lastFailedAt = now;
    }

    if (lockedUntil > 0 && lockedUntil <= now) {
      lockedUntil = 0;
      attempts = 0;
    }

    if (lockedUntil === 0 && lastFailedAt > 0 && now - lastFailedAt > LOGIN_GUARD_CONFIG.resetWindowMs) {
      attempts = 0;
      lockoutLevel = 0;
      lastFailedAt = 0;
    }

    return { attempts, lockoutLevel, lockedUntil, lastFailedAt };
  }

  function persistLoginGuardState(state) {
    loginGuardMemory = Object.assign({}, state);
    if (
      state.attempts === 0 &&
      state.lockoutLevel === 0 &&
      state.lockedUntil === 0 &&
      state.lastFailedAt === 0
    ) {
      safeRemove(global.localStorage, STORAGE_KEYS.loginGuard);
    } else {
      safeWrite(global.localStorage, STORAGE_KEYS.loginGuard, state);
    }
  }

  function readLoginGuardState() {
    const now = Date.now();
    const fromStorage = sanitizeLoginGuardState(
      safeRead(global.localStorage, STORAGE_KEYS.loginGuard),
      now
    );
    const fromMemory = sanitizeLoginGuardState(loginGuardMemory, now);

    // Keep the stricter state between storage and in-memory mirror
    const lockedUntil = Math.max(fromStorage.lockedUntil, fromMemory.lockedUntil);
    const lockoutLevel = Math.max(fromStorage.lockoutLevel, fromMemory.lockoutLevel);
    let attempts = 0;
    if (lockedUntil <= now) {
      if (fromStorage.lockoutLevel > fromMemory.lockoutLevel) {
        attempts = fromStorage.attempts;
      } else if (fromMemory.lockoutLevel > fromStorage.lockoutLevel) {
        attempts = fromMemory.attempts;
      } else {
        attempts = Math.max(fromStorage.attempts, fromMemory.attempts);
      }
    }
    const merged = {
      attempts,
      lockoutLevel,
      lockedUntil,
      lastFailedAt: Math.max(fromStorage.lastFailedAt, fromMemory.lastFailedAt)
    };

    const normalized = sanitizeLoginGuardState(merged, now);
    if (
      normalized.attempts !== fromStorage.attempts ||
      normalized.lockoutLevel !== fromStorage.lockoutLevel ||
      normalized.lockedUntil !== fromStorage.lockedUntil ||
      normalized.lastFailedAt !== fromStorage.lastFailedAt
    ) {
      persistLoginGuardState(normalized);
    } else {
      loginGuardMemory = Object.assign({}, normalized);
    }

    return normalized;
  }

  function buildLoginGuardStatus(state) {
    const now = Date.now();
    const remainingMs = state.lockedUntil > now ? state.lockedUntil - now : 0;
    const isLocked = remainingMs > 0;
    const delayIdx = Math.min(state.attempts, LOGIN_GUARD_CONFIG.attemptDelaysMs.length - 1);
    return {
      isLocked,
      attempts: state.attempts,
      maxAttempts: LOGIN_GUARD_CONFIG.maxAttempts,
      remainingAttempts: isLocked
        ? 0
        : Math.max(0, LOGIN_GUARD_CONFIG.maxAttempts - state.attempts),
      lockoutLevel: state.lockoutLevel,
      lockedUntil: state.lockedUntil,
      remainingMs,
      nextDelayMs: LOGIN_GUARD_CONFIG.attemptDelaysMs[delayIdx]
    };
  }

  function getLoginGuardStatus() {
    return buildLoginGuardStatus(readLoginGuardState());
  }

  function recordFailedLoginAttempt() {
    const now = Date.now();
    const state = readLoginGuardState();

    if (state.lockedUntil > now) {
      return buildLoginGuardStatus(state);
    }

    state.attempts += 1;
    state.lastFailedAt = now;

    if (state.attempts >= LOGIN_GUARD_CONFIG.maxAttempts) {
      state.lockoutLevel += 1;
      const durationIdx = Math.min(
        state.lockoutLevel - 1,
        LOGIN_GUARD_CONFIG.lockoutDurationsMs.length - 1
      );
      state.lockedUntil = now + LOGIN_GUARD_CONFIG.lockoutDurationsMs[durationIdx];
      state.attempts = 0;
    }

    persistLoginGuardState(state);
    return buildLoginGuardStatus(state);
  }

  function resetLoginGuard() {
    persistLoginGuardState({
      attempts: 0,
      lockoutLevel: 0,
      lockedUntil: 0,
      lastFailedAt: 0
    });
  }

  function applyServerGuardSnapshot(serverGuard) {
    if (!serverGuard || typeof serverGuard !== "object") return getLoginGuardStatus();
    const now = Date.now();
    const lockedUntil = serverGuard.isLocked
      ? Math.max(Number(serverGuard.lockedUntil) || 0, now + (Number(serverGuard.remainingMs) || 0))
      : 0;
    const nextState = sanitizeLoginGuardState(
      {
        attempts: Number(serverGuard.attempts) || 0,
        lockoutLevel: Number(serverGuard.lockoutLevel) || 0,
        lockedUntil,
        lastFailedAt: lockedUntil > 0 || Number(serverGuard.attempts) > 0 ? now : 0
      },
      now
    );
    persistLoginGuardState(nextState);
    return buildLoginGuardStatus(nextState);
  }

  async function syncServerLoginGuard() {
    try {
      const res = await fetch("/api/login-guard", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });
      if (!res.ok) return getLoginGuardStatus();
      const data = await res.json();
      if (data && data.ok && data.guard) {
        return applyServerGuardSnapshot(data.guard);
      }
    } catch (_) {
      // ignore transient network errors
    }
    return getLoginGuardStatus();
  }

  async function fetchSignupQuotas() {
    try {
      const res = await fetch("/api/signup-quotas", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });
      if (!res.ok) return [];
      const data = await res.json();
      if (!data || !data.ok || !Array.isArray(data.roles)) return [];
      return data.roles.map((r) => ({
        role: normalizeRoleKey(r.role),
        label: String(r.label || (ROLE_META[r.role] && ROLE_META[r.role].badge) || r.role),
        count: Number(r.count || 0),
        limit: r.limit === null || r.limit === undefined ? null : Number(r.limit),
        isFull: Boolean(r.isFull),
        roleActive: r.roleActive !== false
      }));
    } catch (_) {
      return [];
    }
  }

  async function submitForgotAccountRequest(requesterName) {
    const cleanName = String(requesterName ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
    if (cleanName.length < 2) {
      return {
        ok: false,
        reason: "invalid_name",
        message: "Mohon isi kolom Atas Nama minimal 2 karakter."
      };
    }

    let apiRes;
    try {
      apiRes = await fetch("/api/forgot-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ name: cleanName })
      });
    } catch (_) {
      return {
        ok: false,
        reason: "network_error",
        message: "Tidak dapat terhubung ke server host lokal. Pastikan server aktif."
      };
    }

    const contentType = String(apiRes.headers.get("content-type") || "").toLowerCase();
    const apiData = contentType.includes("application/json")
      ? await apiRes.json().catch(() => null)
      : null;

    if (!apiData) {
      return {
        ok: false,
        reason: "api_unavailable",
        message: "Layanan Lupa Akun (/api/forgot-account) tidak tersedia."
      };
    }

    if (!apiRes.ok || !apiData.ok) {
      return {
        ok: false,
        reason: String(apiData.reason || "failed"),
        message: String(apiData.message || "Gagal mengirim permintaan bantuan Lupa Akun.")
      };
    }

    return {
      ok: true,
      sentCount: Number(apiData.sentCount || 0),
      message:
        String(apiData.message || "") ||
        `Permintaan bantuan lupa akun atas nama "${cleanName}" telah dikirim ke email Administrator.`
    };
  }

  async function attemptSignup(role, username, { password = "", captchaId = "", captchaAnswer = "" } = {}) {
    const normalizedRole = normalizeRoleKey(role);
    if (!ROLE_META[normalizedRole] || normalizedRole === "admin") {
      return {
        ok: false,
        reason: "invalid_role",
        message: "Pilih divisi yang valid untuk mendaftar."
      };
    }

    const check = validateUsername(username);
    if (!check.ok) {
      return {
        ok: false,
        reason: "invalid_username",
        message: check.message
      };
    }

    const passCheck = validateAccountPassword(password);
    if (!passCheck.ok) {
      return {
        ok: false,
        reason: "invalid_password",
        message: passCheck.message
      };
    }

    let apiRes;
    try {
      apiRes = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          role: normalizedRole,
          username: check.value,
          password: passCheck.value,
          captchaId: String(captchaId || "").trim(),
          captchaAnswer: String(captchaAnswer || "").trim()
        })
      });
    } catch (_) {
      return {
        ok: false,
        reason: "network_error",
        message: "Tidak dapat terhubung ke server host lokal."
      };
    }

    const contentType = String(apiRes.headers.get("content-type") || "").toLowerCase();
    const apiData = contentType.includes("application/json")
      ? await apiRes.json().catch(() => null)
      : null;

    if (!apiData) {
      return {
        ok: false,
        reason: "api_unavailable",
        message: "Layanan pendaftaran (/api/signup) tidak tersedia."
      };
    }

    if (!apiRes.ok || !apiData.ok) {
      return {
        ok: false,
        reason: String(apiData.reason || "signup_failed"),
        existingRole: String(apiData.existingRole || ""),
        existingRoleLabel: String(apiData.existingRoleLabel || ""),
        limit: apiData.limit ?? null,
        currentCount: apiData.currentCount ?? null,
        message: String(apiData.message || "Gagal mendaftarkan akun.")
      };
    }

    return {
      ok: true,
      user: mapAccountFromDb(apiData.user),
      roleLabel: apiData.roleLabel || ROLE_META[normalizedRole].badge
    };
  }

  async function attemptLogin(
    role,
    password,
    { remember = false, username = "", captchaId = "", captchaAnswer = "" } = {}
  ) {
    const guard = getLoginGuardStatus();
    if (guard.isLocked) {
      return {
        ok: false,
        reason: "locked",
        account: null,
        guard
      };
    }

    const normalizedRole = normalizeRoleKey(role);
    const meta = ROLE_META[normalizedRole];
    if (!meta) {
      return {
        ok: false,
        reason: "invalid_role",
        account: null,
        guard
      };
    }

    let cleanUsername = "";
    if (normalizedRole !== "admin") {
      const check = validateUsername(username);
      if (!check.ok) {
        return {
          ok: false,
          reason: "username_required",
          message: check.message,
          account: null,
          guard
        };
      }
      cleanUsername = check.value;
    }

    if (
      typeof password !== "string" ||
      password.length === 0 ||
      password.length > LOGIN_GUARD_CONFIG.maxPasswordLength
    ) {
      const nextGuard = recordFailedLoginAttempt();
      return {
        ok: false,
        reason: nextGuard.isLocked ? "locked" : "invalid_credentials",
        account: null,
        guard: nextGuard
      };
    }

    let apiRes;
    try {
      apiRes = await fetch("/api/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify({
          role: normalizedRole,
          username: cleanUsername,
          password,
          remember: Boolean(remember),
          captchaId: String(captchaId || "").trim(),
          captchaAnswer: String(captchaAnswer || "").trim()
        })
      });
    } catch (_) {
      return {
        ok: false,
        reason: "network_error",
        message: "Tidak dapat terhubung ke server host lokal. Pastikan server berjalan.",
        account: null,
        guard
      };
    }

    const contentType = String(apiRes.headers.get("content-type") || "").toLowerCase();
    let apiData = null;
    if (contentType.includes("application/json")) {
      try {
        apiData = await apiRes.json();
      } catch (_) {
        apiData = null;
      }
    }

    if (!apiData || (apiRes.status === 404 && apiData.reason === "not_found")) {
      return {
        ok: false,
        reason: "api_unavailable",
        message:
          "Layanan autentikasi lokal (/api/login) tidak tersedia. Jalankan server melalui 'npm start' atau 'npm run dev'.",
        account: null,
        guard
      };
    }

    const syncedGuard = apiData.guard ? applyServerGuardSnapshot(apiData.guard) : guard;

    if (!apiRes.ok || !apiData.ok) {
      const reason = String(apiData.reason || "");
      const message = String(apiData.message || "");

      if (reason === "locked" || syncedGuard.isLocked) {
        return {
          ok: false,
          reason: "locked",
          message: message || "Terlalu banyak percobaan gagal.",
          account: null,
          guard: syncedGuard
        };
      }

      if (
        reason === "captcha_required" ||
        reason === "captcha_failed" ||
        reason === "captcha_expired" ||
        reason === "username_required" ||
        reason === "user_not_found" ||
        reason === "wrong_division" ||
        reason === "account_inactive" ||
        reason === "role_inactive" ||
        reason === "rate_limited" ||
        reason === "server_config_error"
      ) {
        return {
          ok: false,
          reason,
          registeredRole: String(apiData.registeredRole || ""),
          registeredRoleLabel: String(apiData.registeredRoleLabel || ""),
          message,
          account: null,
          guard: syncedGuard
        };
      }

      if (apiRes.status >= 500) {
        return {
          ok: false,
          reason: "network_error",
          message: message || "Terjadi kesalahan pada server lokal.",
          account: null,
          guard: syncedGuard
        };
      }

      return {
        ok: false,
        reason: "invalid_credentials",
        message: message || "Kata sandi tidak sesuai.",
        account: null,
        guard: syncedGuard
      };
    }

    resetLoginGuard();
    const sessionData = apiData.session || {};
    const resolvedUsername =
      normalizedRole === "admin" ? "" : String(sessionData.username || cleanUsername).trim();
    const resolvedName =
      normalizedRole === "admin" ? meta.badge : resolvedUsername || meta.badge;

    const account = {
      role: normalizedRole,
      name: resolvedName,
      username: resolvedUsername,
      roleLabel: meta.badge,
      label: meta.label,
      badge: meta.badge,
      accountId: sessionData.accountId || null,
      userId: sessionData.userId || `local_${normalizedRole}`
    };

    saveSession(
      {
        role: account.role,
        name: account.name,
        username: account.username,
        roleLabel: account.roleLabel,
        accountId: account.accountId,
        userId: account.userId,
        loggedInAt: sessionData.loggedInAt || formatDateTime(),
        remember: Boolean(remember)
      },
      Boolean(remember)
    );

    return {
      ok: true,
      reason: "ok",
      account,
      guard: getLoginGuardStatus()
    };
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  global.PortalData = {
    ROLE_META,
    ROLE_ACCOUNT_LIMITS,
    TARGET_TO_HANDLER,
    NOTIFICATION_UNITS,
    getNotificationUnitMeta,
    normalizeEmail,
    isValidEmail,
    normalizeRoleKey,
    normalizeHandlerName,
    getHandlerRoleKey,
    getHandlerOpenRecord,
    isComplaintUnopened,
    TICKET_CATEGORIES,
    getTicketCategory,
    MAX_SANGGAH,
    INPUT_LIMITS,
    SANGGAH_CATEGORIES,
    INTERACTION_STAFF_ROLES,
    getInteractionStaffRole,
    validateInteractionEntry,
    LOGIN_ROLES,
    LOGIN_GUARD_CONFIG,
    isBackendReady,
    validateUsername,
    validateAccountPassword,
    getLoginGuardStatus,
    syncServerLoginGuard,
    fetchSignupQuotas,
    submitForgotAccountRequest,
    attemptSignup,
    attemptLogin,
    resetLoginGuard,
    restoreSession,
    logout,
    fetchRoles,
    updateRoleActive,
    checkRoleActiveRemote,
    fetchAccounts,
    createAccountRemote,
    updateAccountRemote,
    forceLogoutAccountRemote,
    revealAccountPasswordRemote,
    deleteAccountRemote,
    fetchAccountStatus,
    fetchCitizens,
    upsertCitizenRemote,
    deleteCitizenRemote,
    fetchComplaints,
    generateNextTicketId,
    createComplaintRemote,
    updateComplaintRemote,
    deleteComplaintRemote,
    fetchInteractions,
    createInteractionsRemote,
    deleteInteractionRemote,
    fetchUnitNotificationEmails,
    findNotificationEmailOwnerRemote,
    registerUnitNotificationEmailRemote,
    toggleUnitNotificationEmailRemote,
    deleteUnitNotificationEmailRemote,
    fetchEmailServiceStatus,
    sendTicketNotificationEmail,
    sendTestNotificationEmail,
    DEVICE_ONLINE_WINDOW_MS,
    DEVICE_PAGE_LABELS,
    isDeviceCurrentlyOnline,
    fetchDeviceActivities,
    deleteDeviceActivityRemote,
    pruneOldDeviceActivitiesRemote,
    loadRoles,
    saveRoles,
    loadUsers: loadRoles,
    saveUsers: saveRoles,
    loadComplaints,
    saveComplaints,
    hasStoredCitizens,
    loadCitizens,
    saveCitizens,
    normalizeNik,
    normalizeName,
    normalizePhone,
    sanitizePelaporInput,
    normalizePelaporValue,
    validatePelapor,
    countPhoneDigits,
    sanitizePhoneInput,
    validatePhoneNumber,
    sanitizeMultilineText,
    validateComplaintDetail,
    validateTextLength,
    findCitizenByNik,
    findCitizensByPhone,
    findCitizensByName,
    upsertCitizen,
    getSession,
    saveSession,
    clearSession,
    formatDateTime,
    escapeHtml
  };
})(window);
