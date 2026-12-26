import { getServerConfig, hydrateEnv } from "../server/config.mjs";
import { openLocalDatabase } from "../server/db.mjs";

hydrateEnv();
const config = getServerConfig(process.env);
const { db } = openLocalDatabase(config.dbPath, config.initialPasswords);

const now = new Date();
const year = now.getFullYear();

function formatDisplay(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  const hh = String(dateObj.getHours()).padStart(2, "0");
  const mm = String(dateObj.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

const t1 = new Date(now.getTime() - 2 * 60 * 60 * 1000);
const t2 = new Date(now.getTime() - 5 * 60 * 60 * 1000);
const t3 = new Date(now.getTime() - 24 * 60 * 60 * 1000);

const DEMO_CITIZENS = [
  { nik: "6171010101900001", nama: "Budi Santoso (Demo)", no_hp: "081234560001" },
  { nik: "6171021504950002", nama: "Siti Rahmawati (Demo)", no_hp: "081234560002" },
  { nik: "6171032208880003", nama: "Hendra Wijaya (Demo)", no_hp: "081234560003" }
];

const DEMO_COMPLAINTS = [
  {
    id: `TK-${year}-001`,
    nik: "6171010101900001",
    pelapor: "Budi Santoso (Demo)",
    kontak: "081234560001",
    waktu_lapor: formatDisplay(t1),
    kategori: "ktp_ikd",
    kategori_label: "KTP-el & Identitas Kependudukan Digital (IKD)",
    tujuan_awal: "Kabid",
    posisi_saat_ini: "Kabid",
    status: "Proses",
    detail: "Sudah melakukan perekaman KTP-el 2 minggu lalu, namun status pencetakan masih belum selesai dan aplikasi IKD belum bisa aktivasi.",
    created_at_display: formatDisplay(t1),
    attachments: [],
    sanggahan: [],
    opened_by: {
      petugas: { at: formatDisplay(t1), actor: "Petugas Loket" }
    },
    logs: [
      {
        type: "input",
        time: formatDisplay(t1),
        role: "Petugas Loket",
        actor: "Petugas Loket",
        action: "Input Keluhan Masyarakat",
        note: `Diterima di loket (NIK: 6171010101900001, Melapor: ${formatDisplay(t1)}) [Kategori: KTP-el & IKD] dan diteruskan ke Kabid`
      }
    ],
    created_at: t1.toISOString()
  },
  {
    id: `TK-${year}-002`,
    nik: "6171021504950002",
    pelapor: "Siti Rahmawati (Demo)",
    kontak: "081234560002",
    waktu_lapor: formatDisplay(t2),
    kategori: "layanan_petugas",
    kategori_label: "Kualitas Pelayanan, Antrean & Etika Petugas",
    tujuan_awal: "Sekretaris Dinas",
    posisi_saat_ini: "Sekretaris Dinas",
    status: "Proses",
    detail: "Nomor antrean online yang sudah diambil pagi hari tidak sinkron dengan panggilan di layar loket pelayanan.",
    created_at_display: formatDisplay(t2),
    attachments: [],
    sanggahan: [],
    opened_by: {
      petugas: { at: formatDisplay(t2), actor: "Petugas Loket" }
    },
    logs: [
      {
        type: "input",
        time: formatDisplay(t2),
        role: "Petugas Loket",
        actor: "Petugas Loket",
        action: "Input Keluhan Masyarakat",
        note: `Diterima di loket (NIK: 6171021504950002, Melapor: ${formatDisplay(t2)}) [Kategori: Pelayanan & Antrean] dan diteruskan ke Sekretaris Dinas`
      }
    ],
    created_at: t2.toISOString()
  },
  {
    id: `TK-${year}-003`,
    nik: "6171032208880003",
    pelapor: "Hendra Wijaya (Demo)",
    kontak: "081234560003",
    waktu_lapor: formatDisplay(t3),
    kategori: "sinkronisasi_nik",
    kategori_label: "Sinkronisasi NIK & Masalah Data (SIAK)",
    tujuan_awal: "Kabid",
    posisi_saat_ini: "Kabid",
    status: "Selesai",
    detail: "NIK belum terbaca saat pendaftaran BPJS Kesehatan, mohon konsolidasi data ke server pusat.",
    created_at_display: formatDisplay(t3),
    attachments: [],
    sanggahan: [],
    opened_by: {
      petugas: { at: formatDisplay(t3), actor: "Petugas Loket" },
      kabid: { at: formatDisplay(new Date(t3.getTime() + 60 * 60 * 1000)), actor: "Kabid" }
    },
    logs: [
      {
        type: "input",
        time: formatDisplay(t3),
        role: "Petugas Loket",
        actor: "Petugas Loket",
        action: "Input Keluhan Masyarakat",
        note: `Diterima di loket (NIK: 6171032208880003, Melapor: ${formatDisplay(t3)}) [Kategori: Sinkronisasi NIK / SIAK] dan diteruskan ke Kabid`
      },
      {
        type: "selesai",
        time: formatDisplay(new Date(t3.getTime() + 2 * 60 * 60 * 1000)),
        role: "Kabid",
        actor: "Kabid",
        action: "Penyelesaian Tiket oleh Kabid",
        note: "Konsolidasi NIK ke data pusat telah dilakukan. Silakan cek ulang ke BPJS dalam 1×24 jam."
      }
    ],
    created_at: t3.toISOString()
  }
];

const upsertCitizen = db.prepare(
  `INSERT INTO citizens (nik, nama, no_hp, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?)
   ON CONFLICT(nik) DO NOTHING`
);

const insertComplaint = db.prepare(
  `INSERT OR IGNORE INTO complaints (
    id, nik, pelapor, kontak, waktu_lapor, kategori, kategori_label,
    tujuan_awal, posisi_saat_ini, status, detail, created_at_display,
    attachments_json, sanggahan_json, opened_by_json, logs_json, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

let addedCitizens = 0;
let addedComplaints = 0;
const nowIso = now.toISOString();

for (const c of DEMO_CITIZENS) {
  const res = upsertCitizen.run(c.nik, c.nama, c.no_hp, nowIso, nowIso);
  if (res.changes > 0) addedCitizens += 1;
}

for (const t of DEMO_COMPLAINTS) {
  const res = insertComplaint.run(
    t.id,
    t.nik,
    t.pelapor,
    t.kontak,
    t.waktu_lapor,
    t.kategori,
    t.kategori_label,
    t.tujuan_awal,
    t.posisi_saat_ini,
    t.status,
    t.detail,
    t.created_at_display,
    JSON.stringify(t.attachments),
    JSON.stringify(t.sanggahan),
    JSON.stringify(t.opened_by),
    JSON.stringify(t.logs),
    t.created_at,
    t.created_at
  );
  if (res.changes > 0) addedComplaints += 1;
}

db.close();
console.log(
  `[seed:demo] Selesai. Ditambahkan ${addedCitizens} data masyarakat demo & ${addedComplaints} tiket demo ke ${config.dbPath}.`
);
