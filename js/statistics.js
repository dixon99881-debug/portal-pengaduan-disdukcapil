(function (global) {
  "use strict";

  const MONTH_NAMES_ID = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember"
  ];

  const MONTH_SHORT_ID = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Mei",
    "Jun",
    "Jul",
    "Agu",
    "Sep",
    "Okt",
    "Nov",
    "Des"
  ];

  const DAY_SHORT_MON_FIRST = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

  const TIME_SLOTS = [
    { key: "pagi", label: "Pagi", hours: "07:00 – 11:59", match: (h) => h >= 7 && h <= 11 },
    { key: "siang", label: "Siang", hours: "12:00 – 14:59", match: (h) => h >= 12 && h <= 14 },
    { key: "sore", label: "Sore", hours: "15:00 – 17:59", match: (h) => h >= 15 && h <= 17 },
    {
      key: "luar",
      label: "Di Luar Jam Kerja",
      hours: "18:00 – 06:59",
      match: (h) => h < 7 || h >= 18
    }
  ];

  const UNIT_DEFS = [
    { key: "kabid", title: "Kabid", desc: "Penanganan teknis layanan Adminduk (Dafduk, Capil, PIAK)" },
    { key: "sekretaris", title: "Sekretaris Dinas", desc: "Koordinasi pelayanan, antrean & eskalasi Sekdin" },
    { key: "kadin", title: "Kepala Dinas", desc: "Keputusan akhir & penyelesaian eskalasi pimpinan" }
  ];

  // ==========================================================================
  // Local-Timezone Safe Date Helpers (No UTC-Shift Bugs)
  // ==========================================================================
  function parsePortalDateTime(raw) {
    if (!raw) return null;
    if (raw instanceof Date) {
      return Number.isFinite(raw.getTime()) ? raw : null;
    }
    const str = String(raw).trim();
    if (!str) return null;

    // Match local portal format: "YYYY-MM-DD HH:mm" or "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DD"
    const localMatch = str.match(
      /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/
    );
    if (localMatch) {
      const y = Number(localMatch[1]);
      const m = Number(localMatch[2]) - 1;
      const d = Number(localMatch[3]);
      const hh = localMatch[4] !== undefined ? Number(localMatch[4]) : 0;
      const mm = localMatch[5] !== undefined ? Number(localMatch[5]) : 0;
      const ss = localMatch[6] !== undefined ? Number(localMatch[6]) : 0;
      const dt = new Date(y, m, d, hh, mm, ss, 0);
      return Number.isFinite(dt.getTime()) ? dt : null;
    }

    const parsed = Date.parse(str);
    if (Number.isFinite(parsed)) {
      return new Date(parsed);
    }
    return null;
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  }

  function endOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  }

  function toDayKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function toMonthKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }

  function formatShortDateId(d) {
    return `${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatMonthYearId(year, monthIndex) {
    return `${MONTH_NAMES_ID[monthIndex]} ${year}`;
  }

  function getComplaintDate(complaint) {
    if (!complaint) return null;
    const d1 = parsePortalDateTime(complaint.waktuLapor);
    if (d1) return d1;
    const d2 = parsePortalDateTime(complaint.createdAt);
    if (d2) return d2;
    if (Array.isArray(complaint.logs) && complaint.logs.length > 0) {
      const d3 = parsePortalDateTime(complaint.logs[0].time);
      if (d3) return d3;
    }
    return null;
  }

  function getPeriodBounds(periodKey, { monthValue = "", now = new Date() } = {}) {
    const ref = now instanceof Date ? now : new Date(now);
    const todayStart = startOfDay(ref);
    const todayEnd = endOfDay(ref);

    if (periodKey === "custom_month" && /^\d{4}-\d{2}$/.test(String(monthValue || ""))) {
      const [yStr, mStr] = String(monthValue).split("-");
      const y = Number(yStr);
      const mIdx = Number(mStr) - 1;
      const start = new Date(y, mIdx, 1, 0, 0, 0, 0);
      const end = new Date(y, mIdx + 1, 0, 23, 59, 59, 999);
      const prevStart = new Date(y, mIdx - 1, 1, 0, 0, 0, 0);
      const prevEnd = new Date(y, mIdx, 0, 23, 59, 59, 999);
      return {
        periodKey: "custom_month",
        monthValue: `${yStr}-${mStr}`,
        label: `Bulan ${formatMonthYearId(y, mIdx)}`,
        rangeLabel: `${formatShortDateId(start)} – ${formatShortDateId(end)}`,
        compareLabel: `Dibandingkan dengan ${formatMonthYearId(prevStart.getFullYear(), prevStart.getMonth())}`,
        shortCompareNoun: "bulan sebelumnya",
        start,
        end,
        prevStart,
        prevEnd,
        granularity: "day"
      };
    }

    if (periodKey === "week") {
      // Indonesian work week: Monday to Sunday
      const monOffset = (ref.getDay() + 6) % 7;
      const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - monOffset, 0, 0, 0, 0);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);
      const prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7, 0, 0, 0, 0);
      const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 23, 59, 59, 999);
      return {
        periodKey: "week",
        label: "Minggu Ini",
        rangeLabel: `${formatShortDateId(start)} – ${formatShortDateId(end)}`,
        compareLabel: `Dibandingkan dengan minggu lalu (${formatShortDateId(prevStart)} – ${formatShortDateId(prevEnd)})`,
        shortCompareNoun: "minggu lalu",
        start,
        end,
        prevStart,
        prevEnd,
        granularity: "week_day"
      };
    }

    if (periodKey === "7d") {
      const start = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 6, 0, 0, 0, 0);
      const end = todayEnd;
      const prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7, 0, 0, 0, 0);
      const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 23, 59, 59, 999);
      return {
        periodKey: "7d",
        label: "7 Hari Terakhir",
        rangeLabel: `${formatShortDateId(start)} – ${formatShortDateId(end)}`,
        compareLabel: `Dibandingkan dengan 7 hari sebelumnya (${formatShortDateId(prevStart)} – ${formatShortDateId(prevEnd)})`,
        shortCompareNoun: "7 hari sebelumnya",
        start,
        end,
        prevStart,
        prevEnd,
        granularity: "day"
      };
    }

    if (periodKey === "30d") {
      const start = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 29, 0, 0, 0, 0);
      const end = todayEnd;
      const prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 30, 0, 0, 0, 0);
      const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 23, 59, 59, 999);
      return {
        periodKey: "30d",
        label: "30 Hari Terakhir",
        rangeLabel: `${formatShortDateId(start)} – ${formatShortDateId(end)}`,
        compareLabel: `Dibandingkan dengan 30 hari sebelumnya (${formatShortDateId(prevStart)} – ${formatShortDateId(prevEnd)})`,
        shortCompareNoun: "30 hari sebelumnya",
        start,
        end,
        prevStart,
        prevEnd,
        granularity: "day"
      };
    }

    if (periodKey === "year") {
      const y = ref.getFullYear();
      const start = new Date(y, 0, 1, 0, 0, 0, 0);
      const end = new Date(y, 11, 31, 23, 59, 59, 999);
      const prevStart = new Date(y - 1, 0, 1, 0, 0, 0, 0);
      const prevEnd = new Date(y - 1, 11, 31, 23, 59, 59, 999);
      return {
        periodKey: "year",
        label: `Tahun ${y}`,
        rangeLabel: `1 Jan ${y} – 31 Des ${y}`,
        compareLabel: `Dibandingkan dengan Tahun ${y - 1}`,
        shortCompareNoun: `tahun ${y - 1}`,
        start,
        end,
        prevStart,
        prevEnd,
        granularity: "month"
      };
    }

    if (periodKey === "all") {
      return {
        periodKey: "all",
        label: "Semua Waktu",
        rangeLabel: "Seluruh riwayat pengaduan tercatat",
        compareLabel: "Menampilkan keseluruhan data tanpa batas periode",
        shortCompareNoun: "",
        start: null,
        end: null,
        prevStart: null,
        prevEnd: null,
        granularity: "all_month"
      };
    }

    // Default: "month" (Bulan Ini)
    const y = ref.getFullYear();
    const mIdx = ref.getMonth();
    const start = new Date(y, mIdx, 1, 0, 0, 0, 0);
    const end = new Date(y, mIdx + 1, 0, 23, 59, 59, 999);
    const prevStart = new Date(y, mIdx - 1, 1, 0, 0, 0, 0);
    const prevEnd = new Date(y, mIdx, 0, 23, 59, 59, 999);
    return {
      periodKey: "month",
      label: `Bulan Ini (${formatMonthYearId(y, mIdx)})`,
      rangeLabel: `${formatShortDateId(start)} – ${formatShortDateId(end)}`,
      compareLabel: `Dibandingkan dengan ${formatMonthYearId(prevStart.getFullYear(), prevStart.getMonth())}`,
      shortCompareNoun: "bulan lalu",
      start,
      end,
      prevStart,
      prevEnd,
      granularity: "day"
    };
  }

  function isInRange(dt, start, end) {
    if (!start || !end) return true;
    if (!dt) return false;
    const ms = dt.getTime();
    return ms >= start.getTime() && ms <= end.getTime();
  }

  function isEscalated(complaint) {
    if (!complaint) return false;
    if (complaint.tujuanAwal && complaint.posisiSaatIni && complaint.tujuanAwal !== complaint.posisiSaatIni) {
      return true;
    }
    return Array.isArray(complaint.logs) && complaint.logs.some((l) => l && l.type === "eskalasi");
  }

  function getResolutionDurationMinutes(complaint) {
    if (!complaint || complaint.status !== "Selesai") return null;
    const logs = Array.isArray(complaint.logs) ? complaint.logs : [];
    const inputLog = logs.find((l) => l && l.type === "input");
    const startDt =
      parsePortalDateTime(inputLog && inputLog.time) ||
      parsePortalDateTime(complaint.waktuLapor) ||
      parsePortalDateTime(complaint.createdAt);
    if (!startDt) return null;

    let endDt = null;
    for (let i = logs.length - 1; i >= 0; i -= 1) {
      const l = logs[i];
      if (l && (l.type === "selesai" || l.type === "tanggapan_sanggah")) {
        const candidate = parsePortalDateTime(l.time);
        if (candidate) {
          endDt = candidate;
          break;
        }
      }
    }
    if (!endDt) return null;

    const diffMs = endDt.getTime() - startDt.getTime();
    if (diffMs < 0) return null;
    return Math.round(diffMs / 60000);
  }

  function formatDurationId(minutes) {
    if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "-";
    const totalMin = Math.max(0, Math.round(minutes));
    if (totalMin < 60) return `${totalMin} menit`;
    const hours = Math.floor(totalMin / 60);
    const remMin = totalMin % 60;
    if (hours < 24) {
      return remMin > 0 ? `${hours} jam ${remMin} mnt` : `${hours} jam`;
    }
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days} hari ${remHours} jam` : `${days} hari`;
  }

  function formatPercent(part, total) {
    if (!total || total <= 0) return "0%";
    const pct = (part / total) * 100;
    if (pct === 0) return "0%";
    if (pct >= 99.95) return "100%";
    return `${pct.toFixed(1).replace(".", ",")}%`;
  }

  function buildDeltaSummary(current, previous, { hasCompare = true } = {}) {
    if (!hasCompare) {
      return { diff: 0, text: "", variant: "neutral" };
    }
    const diff = current - previous;
    if (previous === 0 && current === 0) {
      return { diff: 0, text: "Tetap (0)", variant: "neutral" };
    }
    if (previous === 0 && current > 0) {
      return { diff, text: `Baru (+${current})`, variant: "up" };
    }
    if (diff === 0) {
      return { diff: 0, text: "Tetap (0%)", variant: "neutral" };
    }
    const pct = Math.round((Math.abs(diff) / previous) * 100);
    if (diff > 0) {
      return { diff, text: `+${diff} (+${pct}%)`, variant: "up" };
    }
    return { diff, text: `${diff} (-${pct}%)`, variant: "down" };
  }

  function resolveCategoryMeta(complaint, categories) {
    const fallback = categories[categories.length - 1] || {
      key: "lainnya",
      label: "Lainnya (Administrasi Kependudukan)",
      shortLabel: "Adminduk Lainnya",
      group: "Umum"
    };
    if (!complaint) return fallback;
    const raw = String(complaint.kategori || complaint.kategoriLabel || "").trim().toLowerCase();
    return (
      categories.find(
        (c) =>
          c.key.toLowerCase() === raw ||
          c.label.toLowerCase() === raw ||
          c.shortLabel.toLowerCase() === raw
      ) || fallback
    );
  }

  function resolveUnitKey(handlerName) {
    const raw = String(handlerName || "").trim().toLowerCase();
    if (raw === "kabid" || raw.startsWith("kabid ") || raw.startsWith("kepala bidang")) return "kabid";
    if (raw === "sekretaris" || raw === "sekdin" || raw === "sekretaris dinas") return "sekretaris";
    if (raw === "kadin" || raw === "kepala dinas") return "kadin";
    return "";
  }

  function buildTimeSeries(filteredList, bounds) {
    const buckets = [];
    const bucketMap = new Map();

    if (bounds.granularity === "week_day" && bounds.start && bounds.end) {
      for (let i = 0; i < 7; i += 1) {
        const d = new Date(
          bounds.start.getFullYear(),
          bounds.start.getMonth(),
          bounds.start.getDate() + i
        );
        const key = toDayKey(d);
        const entry = {
          key,
          shortLabel: DAY_SHORT_MON_FIRST[i],
          axisSub: `${d.getDate()}/${d.getMonth() + 1}`,
          fullLabel: `${DAY_SHORT_MON_FIRST[i]}, ${formatShortDateId(d)}`,
          total: 0,
          done: 0,
          active: 0
        };
        buckets.push(entry);
        bucketMap.set(key, entry);
      }
    } else if (bounds.granularity === "day" && bounds.start && bounds.end) {
      const cur = new Date(bounds.start.getFullYear(), bounds.start.getMonth(), bounds.start.getDate());
      const limit = startOfDay(bounds.end);
      while (cur <= limit) {
        const key = toDayKey(cur);
        const entry = {
          key,
          shortLabel: String(cur.getDate()),
          axisSub: cur.getDate() === 1 ? MONTH_SHORT_ID[cur.getMonth()] : "",
          fullLabel: formatShortDateId(cur),
          total: 0,
          done: 0,
          active: 0
        };
        buckets.push(entry);
        bucketMap.set(key, entry);
        cur.setDate(cur.getDate() + 1);
      }
    } else if (bounds.granularity === "month" && bounds.start) {
      const y = bounds.start.getFullYear();
      for (let m = 0; m < 12; m += 1) {
        const d = new Date(y, m, 1);
        const key = toMonthKey(d);
        const entry = {
          key,
          shortLabel: MONTH_SHORT_ID[m],
          axisSub: "",
          fullLabel: formatMonthYearId(y, m),
          total: 0,
          done: 0,
          active: 0
        };
        buckets.push(entry);
        bucketMap.set(key, entry);
      }
    } else {
      // "all_month": derive contiguous month range from earliest to latest complaint (or current 6 months if empty)
      const dates = filteredList.map(getComplaintDate).filter(Boolean).sort((a, b) => a - b);
      const now = new Date();
      const first = dates.length > 0 ? new Date(dates[0].getFullYear(), dates[0].getMonth(), 1) : new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const last = dates.length > 0 ? new Date(dates[dates.length - 1].getFullYear(), dates[dates.length - 1].getMonth(), 1) : new Date(now.getFullYear(), now.getMonth(), 1);
      const cur = new Date(first.getFullYear(), first.getMonth(), 1);
      let guard = 0;
      while (cur <= last && guard < 36) {
        const key = toMonthKey(cur);
        const entry = {
          key,
          shortLabel: `${MONTH_SHORT_ID[cur.getMonth()]} ${String(cur.getFullYear()).slice(-2)}`,
          axisSub: "",
          fullLabel: formatMonthYearId(cur.getFullYear(), cur.getMonth()),
          total: 0,
          done: 0,
          active: 0
        };
        buckets.push(entry);
        bucketMap.set(key, entry);
        cur.setMonth(cur.getMonth() + 1);
        guard += 1;
      }
    }

    for (const c of filteredList) {
      const dt = getComplaintDate(c);
      if (!dt) continue;
      const key =
        bounds.granularity === "month" || bounds.granularity === "all_month"
          ? toMonthKey(dt)
          : toDayKey(dt);
      const target = bucketMap.get(key);
      if (!target) continue;
      target.total += 1;
      if (c.status === "Selesai") target.done += 1;
      else target.active += 1;
    }

    let peakBucket = null;
    for (const b of buckets) {
      if (b.total > 0 && (!peakBucket || b.total > peakBucket.total)) {
        peakBucket = b;
      }
    }
    const sumTotal = buckets.reduce((acc, b) => acc + b.total, 0);
    const avgPerBucket = buckets.length > 0 ? sumTotal / buckets.length : 0;

    return {
      buckets,
      peakBucket,
      avgPerBucket,
      bucketUnitLabel:
        bounds.granularity === "month" || bounds.granularity === "all_month" ? "bulan" : "hari"
    };
  }

  // ==========================================================================
  // Main Analytics Computation
  // ==========================================================================
  function computeStatistics(complaintsList, categoriesList, options = {}) {
    const allComplaints = Array.isArray(complaintsList) ? complaintsList : [];
    const categories = Array.isArray(categoriesList) ? categoriesList : [];
    const bounds = getPeriodBounds(options.periodKey || "month", {
      monthValue: options.monthValue || "",
      now: options.now || new Date()
    });
    const hasCompare = Boolean(bounds.prevStart && bounds.prevEnd);

    const currentList = allComplaints.filter((c) => isInRange(getComplaintDate(c), bounds.start, bounds.end));
    const prevList = hasCompare
      ? allComplaints.filter((c) => isInRange(getComplaintDate(c), bounds.prevStart, bounds.prevEnd))
      : [];

    const total = currentList.length;
    const prevTotal = prevList.length;
    const uniqueNiks = new Set(
      currentList.map((c) => String(c.nik || "").replace(/\D/g, "")).filter((n) => n.length === 16)
    ).size;

    const doneCount = currentList.filter((c) => c.status === "Selesai").length;
    const processCount = currentList.filter((c) => c.status === "Proses").length;
    const disputedCount = currentList.filter((c) => c.status === "Disanggah").length;
    const escalatedCount = currentList.filter(isEscalated).length;
    const sanggahTotalCount = currentList.filter(
      (c) => Array.isArray(c.sanggahan) && c.sanggahan.length > 0
    ).length;

    const completionRate = total > 0 ? (doneCount / total) * 100 : 0;
    const prevDoneCount = prevList.filter((c) => c.status === "Selesai").length;
    const prevCompletionRate = prevTotal > 0 ? (prevDoneCount / prevTotal) * 100 : 0;
    const rateDeltaPoints = hasCompare && prevTotal > 0 ? completionRate - prevCompletionRate : null;

    // Resolution durations
    const durations = currentList
      .map(getResolutionDurationMinutes)
      .filter((v) => v !== null && Number.isFinite(v));
    const avgResolutionMin =
      durations.length > 0
        ? durations.reduce((sum, v) => sum + v, 0) / durations.length
        : null;
    const minResolutionMin = durations.length > 0 ? Math.min(...durations) : null;
    const maxResolutionMin = durations.length > 0 ? Math.max(...durations) : null;

    // Previous category counts map
    const prevCatCounts = new Map();
    for (const c of prevList) {
      const cat = resolveCategoryMeta(c, categories);
      prevCatCounts.set(cat.key, (prevCatCounts.get(cat.key) || 0) + 1);
    }

    // Current category ranking
    const categoryStats = categories.map((cat) => {
      const items = currentList.filter((c) => resolveCategoryMeta(c, categories).key === cat.key);
      const count = items.length;
      const done = items.filter((c) => c.status === "Selesai").length;
      const process = items.filter((c) => c.status === "Proses").length;
      const disputed = items.filter((c) => c.status === "Disanggah").length;
      const escalated = items.filter(isEscalated).length;
      const prevCount = prevCatCounts.get(cat.key) || 0;
      const delta = buildDeltaSummary(count, prevCount, { hasCompare });
      return {
        key: cat.key,
        label: cat.label,
        shortLabel: cat.shortLabel,
        group: cat.group,
        count,
        prevCount,
        sharePct: total > 0 ? (count / total) * 100 : 0,
        shareLabel: formatPercent(count, total),
        done,
        process,
        disputed,
        active: process + disputed,
        escalated,
        completionRate: count > 0 ? (done / count) * 100 : 0,
        completionLabel: count > 0 ? formatPercent(done, count) : "-",
        delta
      };
    });

    categoryStats.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.active !== a.active) return b.active - a.active;
      return a.shortLabel.localeCompare(b.shortLabel, "id");
    });

    const maxCategoryCount = categoryStats.length > 0 ? categoryStats[0].count : 0;
    const topCategories =
      maxCategoryCount > 0
        ? categoryStats.filter((item) => item.count === maxCategoryCount)
        : [];

    // Service Group breakdown
    const groupMap = new Map();
    for (const item of categoryStats) {
      const existing = groupMap.get(item.group) || {
        group: item.group,
        count: 0,
        done: 0,
        active: 0
      };
      existing.count += item.count;
      existing.done += item.done;
      existing.active += item.active;
      groupMap.set(item.group, existing);
    }
    const groupStats = Array.from(groupMap.values())
      .map((g) => ({
        ...g,
        sharePct: total > 0 ? (g.count / total) * 100 : 0,
        shareLabel: formatPercent(g.count, total)
      }))
      .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group, "id"));

    // Unit handler breakdown
    const unitStats = UNIT_DEFS.map((u) => {
      const items = currentList.filter((c) => resolveUnitKey(c.posisiSaatIni) === u.key);
      const count = items.length;
      const done = items.filter((c) => c.status === "Selesai").length;
      const process = items.filter((c) => c.status === "Proses").length;
      const disputed = items.filter((c) => c.status === "Disanggah").length;
      const unopened = items.filter((c) => {
        if (c.status === "Selesai") return false;
        const opened = c.openedBy && typeof c.openedBy === "object" ? c.openedBy[u.key] : null;
        return !opened;
      }).length;
      const unitDurations = items
        .map(getResolutionDurationMinutes)
        .filter((v) => v !== null && Number.isFinite(v));
      const avgMin =
        unitDurations.length > 0
          ? unitDurations.reduce((s, v) => s + v, 0) / unitDurations.length
          : null;
      return {
        key: u.key,
        title: u.title,
        desc: u.desc,
        count,
        sharePct: total > 0 ? (count / total) * 100 : 0,
        shareLabel: formatPercent(count, total),
        done,
        process,
        disputed,
        active: process + disputed,
        unopened,
        completionLabel: count > 0 ? formatPercent(done, count) : "-",
        avgResolutionLabel: formatDurationId(avgMin)
      };
    });

    // Time-of-day distribution
    const slotCounts = TIME_SLOTS.map((slot) => ({
      key: slot.key,
      label: slot.label,
      hours: slot.hours,
      count: 0,
      shareLabel: "0%",
      isPeak: false
    }));
    for (const c of currentList) {
      const dt = getComplaintDate(c);
      if (!dt) continue;
      const hour = dt.getHours();
      const matchedSlot = TIME_SLOTS.find((s) => s.match(hour));
      if (matchedSlot) {
        const slotItem = slotCounts.find((x) => x.key === matchedSlot.key);
        if (slotItem) slotItem.count += 1;
      }
    }
    const maxSlotCount = Math.max(0, ...slotCounts.map((s) => s.count));
    for (const s of slotCounts) {
      s.shareLabel = formatPercent(s.count, total);
      s.isPeak = maxSlotCount > 0 && s.count === maxSlotCount;
    }

    // Sanggahan reasons breakdown
    const sanggahReasonMap = new Map();
    for (const c of currentList) {
      if (!Array.isArray(c.sanggahan)) continue;
      for (const s of c.sanggahan) {
        const reason = String((s && s.kategori) || "Lainnya").trim() || "Lainnya";
        sanggahReasonMap.set(reason, (sanggahReasonMap.get(reason) || 0) + 1);
      }
    }
    const sanggahReasons = Array.from(sanggahReasonMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);

    const series = buildTimeSeries(currentList, bounds);

    return {
      bounds,
      hasCompare,
      filteredComplaints: currentList,
      total,
      prevTotal,
      totalDelta: buildDeltaSummary(total, prevTotal, { hasCompare }),
      uniqueNiks,
      doneCount,
      processCount,
      disputedCount,
      activeCount: processCount + disputedCount,
      escalatedCount,
      escalationRateLabel: formatPercent(escalatedCount, total),
      sanggahTotalCount,
      completionRate,
      completionRateLabel: formatPercent(doneCount, total),
      rateDeltaPoints,
      avgResolutionMin,
      avgResolutionLabel: formatDurationId(avgResolutionMin),
      minResolutionLabel: formatDurationId(minResolutionMin),
      maxResolutionLabel: formatDurationId(maxResolutionMin),
      resolvedWithDurationCount: durations.length,
      categoryStats,
      topCategories,
      maxCategoryCount,
      groupStats,
      unitStats,
      slotCounts,
      sanggahReasons,
      series
    };
  }

  // ==========================================================================
  // Pure Inline SVG Trend Bar Chart Renderer (100% Offline)
  // ==========================================================================
  function escapeXml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderTrendSvg(stats) {
    const series = stats && stats.series;
    const buckets = (series && series.buckets) || [];
    if (buckets.length === 0) {
      return '<div class="empty-card"><div class="empty-card-title">Belum ada data tren</div></div>';
    }

    const maxVal = Math.max(1, ...buckets.map((b) => b.total));
    // Choose a clean Y-axis ceiling
    const yTicks = 4;
    const step = maxVal <= 4 ? 1 : Math.ceil(maxVal / yTicks);
    const yMax = step * yTicks;

    const svgW = 760;
    const svgH = 218;
    const padLeft = 36;
    const padRight = 14;
    const padTop = 24;
    const padBottom = 42;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    const gridLines = [];
    for (let i = 0; i <= yTicks; i += 1) {
      const val = i * step;
      const y = padTop + plotH - (val / yMax) * plotH;
      gridLines.push(
        `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${svgW - padRight}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>`
      );
      gridLines.push(
        `<text x="${padLeft - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#71717a" font-family="inherit">${val}</text>`
      );
    }

    const count = buckets.length;
    const slotW = plotW / count;
    const barW = Math.max(8, Math.min(36, slotW * 0.56));
    const labelStride = count > 22 ? 3 : count > 14 ? 2 : 1;

    const bars = [];
    for (let i = 0; i < count; i += 1) {
      const b = buckets[i];
      const cx = padLeft + i * slotW + slotW / 2;
      const x = cx - barW / 2;
      const totalH = (b.total / yMax) * plotH;
      const doneH = (b.done / yMax) * plotH;
      const activeH = Math.max(0, totalH - doneH);

      const yDone = padTop + plotH - doneH;
      const yActive = yDone - activeH;
      const tooltip = `${b.fullLabel}: ${b.total} pengaduan (${b.done} selesai, ${b.active} aktif)`;

      const parts = [`<g><title>${escapeXml(tooltip)}</title>`];
      // Invisible full-height hover column
      parts.push(
        `<rect x="${(padLeft + i * slotW).toFixed(1)}" y="${padTop}" width="${slotW.toFixed(1)}" height="${plotH}" fill="transparent"/>`
      );

      if (b.total === 0) {
        parts.push(
          `<rect x="${x.toFixed(1)}" y="${(padTop + plotH - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="rgba(255,255,255,0.08)"/>`
        );
      } else {
        if (b.done > 0) {
          parts.push(
            `<rect x="${x.toFixed(1)}" y="${yDone.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, doneH).toFixed(1)}" rx="2.5" fill="#22c55e"/>`
          );
        }
        if (b.active > 0) {
          parts.push(
            `<rect x="${x.toFixed(1)}" y="${yActive.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, activeH).toFixed(1)}" rx="2.5" fill="#3b82f6"/>`
          );
        }
        // Value label above bar
        const labelY = Math.max(12, yActive - 6);
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#e4e4e7" font-family="inherit">${b.total}</text>`
        );
      }

      const showLabel = i % labelStride === 0 || i === count - 1;
      if (showLabel) {
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(padTop + plotH + 17).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#a1a1aa" font-family="inherit">${escapeXml(b.shortLabel)}</text>`
        );
        if (b.axisSub) {
          parts.push(
            `<text x="${cx.toFixed(1)}" y="${(padTop + plotH + 31).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#71717a" font-family="inherit">${escapeXml(b.axisSub)}</text>`
          );
        }
      }

      parts.push("</g>");
      bars.push(parts.join(""));
    }

    const peakText = series.peakBucket
      ? `<strong>${escapeXml(series.peakBucket.fullLabel)}</strong> (${series.peakBucket.total} tiket)`
      : "<strong>Belum ada pengaduan</strong>";
    const avgFormatted = series.avgPerBucket.toFixed(1).replace(".", ",");

    return `
      <svg class="stats-svg-chart" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Grafik tren pengaduan ${escapeXml(stats.bounds.label)}">
        ${gridLines.join("")}
        ${bars.join("")}
      </svg>
      <div class="stats-chart-summary-row">
        <span>Puncak pengaduan: ${peakText}</span>
        <span>Rata-rata: <strong>${avgFormatted} tiket / ${escapeXml(series.bucketUnitLabel)}</strong></span>
        <span>Total periode: <strong>${stats.total} tiket</strong> (${stats.doneCount} selesai, ${stats.activeCount} aktif)</span>
      </div>
    `;
  }

  // ==========================================================================
  // Safe Official CSV Report Builder (UTF-8 BOM + Formula Neutralization)
  // ==========================================================================
  function csvCell(value) {
    let str = String(value ?? "").replace(/\r?\n/g, " ");
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildStatisticsCsv(stats, options = {}) {
    const rows = [];
    const pushRow = (arr) => rows.push(arr.map(csvCell).join(","));
    const interactionsByTicket = options && options.interactionsByTicket ? options.interactionsByTicket : null;

    pushRow(["LAPORAN STATISTIK PENGADUAN DISDUKCAPIL KOTA PONTIANAK"]);
    pushRow(["Periode", stats.bounds.label]);
    pushRow(["Rentang Tanggal", stats.bounds.rangeLabel]);
    pushRow(["Dicetak Pada", new Date().toLocaleString("id-ID")]);
    pushRow([]);

    pushRow(["RINGKASAN UTAMA"]);
    pushRow(["Metrik", "Nilai", "Keterangan"]);
    pushRow(["Total Pengaduan", stats.total, stats.totalDelta.text || "-"]);
    pushRow(["Pelapor Unik (NIK)", stats.uniqueNiks, "Berdasarkan NIK 16 digit"]);
    pushRow([
      "Keluhan Paling Sering",
      stats.topCategories.length > 0
        ? stats.topCategories.map((c) => c.label).join(" / ")
        : "Belum ada data",
      stats.maxCategoryCount > 0
        ? `${stats.maxCategoryCount} tiket (${formatPercent(stats.maxCategoryCount, stats.total)})`
        : "-"
    ]);
    pushRow(["Selesai", stats.doneCount, stats.completionRateLabel]);
    pushRow(["Dalam Proses", stats.processCount, formatPercent(stats.processCount, stats.total)]);
    pushRow(["Disanggah", stats.disputedCount, formatPercent(stats.disputedCount, stats.total)]);
    pushRow(["Dieskalasi", stats.escalatedCount, stats.escalationRateLabel]);
    pushRow(["Rata-rata Waktu Penyelesaian", stats.avgResolutionLabel, `${stats.resolvedWithDurationCount} tiket terukur`]);
    pushRow([]);

    pushRow(["PERINGKAT KELUHAN PALING SERING DIKELUHKAN"]);
    pushRow(["Peringkat", "Kategori Layanan", "Bidang", "Jumlah", "Porsi (%)", "Periode Sebelumnya", "Perubahan", "Proses", "Disanggah", "Selesai", "Tingkat Tuntas"]);
    stats.categoryStats.forEach((cat, idx) => {
      pushRow([
        idx + 1,
        cat.label,
        cat.group,
        cat.count,
        cat.shareLabel,
        stats.hasCompare ? cat.prevCount : "-",
        cat.delta.text || "-",
        cat.process,
        cat.disputed,
        cat.done,
        cat.completionLabel
      ]);
    });
    pushRow([]);

    pushRow(["DISTRIBUSI BEBAN UNIT PENANGAN"]);
    pushRow(["Unit Penangan", "Jumlah Tiket", "Porsi", "Proses", "Disanggah", "Belum Dibuka", "Selesai", "Tingkat Tuntas", "Rata-rata Waktu"]);
    stats.unitStats.forEach((u) => {
      pushRow([
        u.title,
        u.count,
        u.shareLabel,
        u.process,
        u.disputed,
        u.unopened,
        u.done,
        u.completionLabel,
        u.avgResolutionLabel
      ]);
    });
    pushRow([]);

    pushRow(["DAFTAR TIKET PADA PERIODE TERPILIH"]);
    pushRow([
      "Nomor Tiket",
      "Waktu Melapor",
      "NIK",
      "Pelapor",
      "Kategori",
      "Tujuan Awal",
      "Posisi Saat Ini",
      "Pihak Lain yang Pernah Berurusan",
      "Status",
      "Rincian Keluhan"
    ]);
    stats.filteredComplaints.forEach((c) => {
      const ticketInteractions =
        interactionsByTicket && typeof interactionsByTicket.get === "function"
          ? interactionsByTicket.get(c.id) || []
          : interactionsByTicket && Array.isArray(interactionsByTicket[c.id])
            ? interactionsByTicket[c.id]
            : [];
      const contactsText =
        ticketInteractions.length > 0
          ? ticketInteractions
              .map((it) => {
                const roleLabel = it.staffRoleLabel || it.staffRole || "";
                const unitPart = it.unitDetail ? ` - ${it.unitDetail}` : "";
                return `${it.staffName} (${roleLabel}${unitPart})`;
              })
              .join("; ")
          : "-";
      pushRow([
        c.id,
        c.waktuLapor || c.createdAt,
        c.nik,
        c.pelapor,
        c.kategoriLabel || c.kategori,
        c.tujuanAwal,
        c.posisiSaatIni,
        contactsText,
        c.status,
        c.detail
      ]);
    });

    return `\uFEFF${rows.join("\r\n")}\r\n`;
  }

  global.PortalStatistics = {
    parsePortalDateTime,
    getPeriodBounds,
    computeStatistics,
    renderTrendSvg,
    buildStatisticsCsv,
    formatDurationId,
    formatPercent,
    toMonthKey
  };
})(typeof window !== "undefined" ? window : globalThis);
