(async function () {
  const Data = window.PortalData;
  const Attachments = window.PortalAttachments;
  if (!Data) return;

  const sessionCheck =
    typeof Data.restoreSession === "function"
      ? await Data.restoreSession()
      : { ok: false, reason: "none", session: null };

  if (!sessionCheck || !sessionCheck.ok || !sessionCheck.session || !sessionCheck.session.role) {
    if (
      sessionCheck &&
      (sessionCheck.reason === "role_inactive" || sessionCheck.reason === "account_inactive")
    ) {
      window.location.replace("index.html?auth=inactive");
    } else {
      window.location.replace("index.html?auth=required");
    }
    return;
  }

  const session = sessionCheck.session;

  // Application State (populated from Local Server SQLite DB)
  let users = Data.loadRoles ? Data.loadRoles() : [];
  let personnelAccounts = [];
  let complaints = [];
  let citizens = [];
  let citizenInteractions = [];
  let unitNotificationEmails = [];
  let deviceActivities = [];
  let accountStatusList = [];
  let accountStatusSummary = { total: 0, online: 0, offline: 0, totalSessions: 0, byRole: [] };
  let emailServiceStatus = null;
  let isSyncingData = false;
  let lastSyncedAt = 0;
  let isLoadingDevices = false;
  let devicesLastLoadedAt = 0;
  let isLoadingAccountStatus = false;
  let accountStatusLastLoadedAt = 0;
  let isDeletingDevice = false;
  let isPruningDevices = false;
  let isCreatingComplaint = false;
  let isProcessingComplaint = false;
  let isSubmittingSanggah = false;
  let isDeletingTicket = false;
  let isDeletingCitizen = false;
  let isSavingRole = false;
  let isRegisteringNotifyEmail = false;
  let isDeletingNotifyEmail = false;
  const busyNotifyActionIds = new Set();
  let matchedCitizen = null;
  let confirmNameUpdate = false;
  let bypassDuplicateTicket = false;
  const initialRole = Data.normalizeRoleKey ? Data.normalizeRoleKey(session.role) : session.role;
  const currentRole = Data.ROLE_META[initialRole] ? initialRole : "petugas";
  const currentUserDisplayName =
    currentRole === "admin"
      ? (Data.ROLE_META.admin && Data.ROLE_META.admin.badge) || "Admin"
      : String(session.username || session.name || "").trim() ||
        (Data.ROLE_META[currentRole] && Data.ROLE_META[currentRole].badge) ||
        currentRole;
  let currentPage = "overview";
  let statsPeriod = "month"; // 'week' | 'month' | '7d' | '30d' | 'year' | 'all' | 'custom_month'
  let statsCustomMonth = "";
  let latestStatsResult = null;
  let complaintScope = "assigned"; // 'assigned' | 'all' (used by Pejabat)
  let complaintStatusFilter = "all"; // 'all' | 'unread' | 'Proses' | 'Disanggah' | 'Selesai' | 'escalated'
  let complaintCategoryFilter = "all";
  let complaintSearch = "";
  let userSearch = "";
  let userRoleFilter = "all";
  let accountSearch = "";
  let accountRoleFilter = "all";
  let accountStatusFilter = "all";
  let accountsLastLoadedAt = 0;
  let isRefreshingAccounts = false;
  let isAddingAccount = false;
  let isSavingAccountEdit = false;
  let isForcingAccountLogout = false;
  let isDeletingAccount = false;
  let revealedAccountPassword = "";
  let isAccountPasswordVisible = false;
  let isRevealingAccountPassword = false;
  const busyAccountActionIds = new Set();
  let citizenSearch = "";
  let citizenStatusFilter = "all";
  let notifySearch = "";
  let notifyUnitFilter = "all";
  let deviceStatusFilter = "all"; // 'all' | 'online' | 'today' | '7d'
  let deviceRoleFilter = "all";
  let deviceTypeFilter = "all";
  let deviceSearch = "";
  let deviceCurrentPage = 1;
  const DEVICES_PAGE_SIZE = 12;
  let activeDeviceDetailId = "";
  let presenceStatusFilter = "all"; // 'all' | 'online' | 'offline'
  let presenceRoleFilter = "all";
  let presenceSearch = "";
  let activeDrawerTicketId = null;
  let activeCitizenDetailNik = "";
  let pendingComplaintFiles = [];
  let pendingSanggahFiles = [];
  let pendingCreateInteractions = [];
  let pendingProcessInteractions = [];
  let isSavingDrawerInteraction = false;
  let isSavingCitizenInteraction = false;
  const busyDeleteInteractionIds = new Set();
  let drawerObjectUrls = [];
  let activePreviewObjectUrl = null;
  let activePreviewContext = null;

  // DOM References: Sidebar & Topbar
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const btnMobileMenu = document.getElementById("btn-mobile-menu");
  const btnSidebarClose = document.getElementById("btn-sidebar-close");

  const navOverview = document.getElementById("nav-overview");
  const navStatistics = document.getElementById("nav-statistics");
  const navComplaints = document.getElementById("nav-complaints");
  const navComplaintsLabel = document.getElementById("nav-complaints-label");
  const navBadgeComplaints = document.getElementById("nav-badge-complaints");
  const navCreate = document.getElementById("nav-create");
  const navPresence = document.getElementById("nav-presence");
  const navBadgePresence = document.getElementById("nav-badge-presence");
  const navUsers = document.getElementById("nav-users");
  const navBadgeUsers = document.getElementById("nav-badge-users");
  const navCitizens = document.getElementById("nav-citizens");
  const navBadgeCitizens = document.getElementById("nav-badge-citizens");
  const navNotifications = document.getElementById("nav-notifications");
  const navBadgeNotifications = document.getElementById("nav-badge-notifications");
  const navDevices = document.getElementById("nav-devices");
  const navBadgeDevices = document.getElementById("nav-badge-devices");
  const navUnread = document.getElementById("nav-unread");
  const navBadgeUnread = document.getElementById("nav-badge-unread");

  const sidebarRoleName = document.getElementById("sidebar-role-name");
  const sidebarRoleCaption = document.getElementById("sidebar-role-caption");
  const logoutBtn = document.getElementById("btn-logout");

  const topbarTitle = document.getElementById("topbar-title");
  const topbarSubtitle = document.getElementById("topbar-subtitle");
  const topbarCtaBtn = document.getElementById("topbar-cta-btn");
  const topbarCtaIcon = document.getElementById("topbar-cta-icon");
  const topbarCtaLabel = document.getElementById("topbar-cta-label");

  // Pages
  const pageOverview = document.getElementById("page-overview");
  const pageStatistics = document.getElementById("page-statistics");
  const pageComplaints = document.getElementById("page-complaints");
  const pageCreate = document.getElementById("page-create");
  const pagePresence = document.getElementById("page-presence");
  const pageUsers = document.getElementById("page-users");
  const pageCitizens = document.getElementById("page-citizens");
  const pageNotifications = document.getElementById("page-notifications");
  const pageDevices = document.getElementById("page-devices");

  // Overview DOM
  const statTotalEl = document.getElementById("stat-total-complaints");
  const metricCardUnread = document.getElementById("metric-card-unread");
  const statUnreadEl = document.getElementById("stat-unread-complaints");
  const statUnreadCaption = document.getElementById("stat-unread-caption");
  const statProcessEl = document.getElementById("stat-process-complaints");
  const statDisputedEl = document.getElementById("stat-disputed-complaints");
  const statDoneEl = document.getElementById("stat-done-complaints");
  const statEscalatedEl = document.getElementById("stat-escalated-complaints");

  const recentListTitle = document.getElementById("recent-list-title");
  const recentListSubtitle = document.getElementById("recent-list-subtitle");
  const recentComplaintsList = document.getElementById("recent-complaints-list");
  const btnSeeAllComplaints = document.getElementById("btn-see-all-complaints");
  const btnOverviewOpenStats = document.getElementById("btn-overview-open-stats");
  const overviewTopTrends = document.getElementById("overview-top-trends");
  const overviewCategoryBreakdown = document.getElementById("overview-category-breakdown");

  // Statistics Page DOM
  const statsPeriodControl = document.getElementById("stats-period-control");
  const statsMonthPicker = document.getElementById("stats-month-picker");
  const btnExportStatsCsv = document.getElementById("btn-export-stats-csv");
  const statsPeriodRange = document.getElementById("stats-period-range");
  const statsPeriodCompare = document.getElementById("stats-period-compare");
  const statsKpiTotal = document.getElementById("stats-kpi-total");
  const statsKpiTotalDelta = document.getElementById("stats-kpi-total-delta");
  const statsKpiTotalSub = document.getElementById("stats-kpi-total-sub");
  const statsKpiTopName = document.getElementById("stats-kpi-top-name");
  const statsKpiTopShare = document.getElementById("stats-kpi-top-share");
  const statsKpiTopSub = document.getElementById("stats-kpi-top-sub");
  const statsKpiRate = document.getElementById("stats-kpi-rate");
  const statsKpiRateDelta = document.getElementById("stats-kpi-rate-delta");
  const statsKpiRateSub = document.getElementById("stats-kpi-rate-sub");
  const statsKpiAvgTime = document.getElementById("stats-kpi-avg-time");
  const statsKpiEscalationBadge = document.getElementById("stats-kpi-escalation-badge");
  const statsKpiAvgTimeSub = document.getElementById("stats-kpi-avg-time-sub");
  const statsTrendTitle = document.getElementById("stats-trend-title");
  const statsTrendSubtitle = document.getElementById("stats-trend-subtitle");
  const statsTrendChart = document.getElementById("stats-trend-chart");
  const statsCategorySubtitle = document.getElementById("stats-category-subtitle");
  const statsCategoryTbody = document.getElementById("stats-category-tbody");
  const statsUnitList = document.getElementById("stats-unit-list");
  const statsGroupAndHours = document.getElementById("stats-group-and-hours");

  // Complaints Page DOM
  const scopeControl = document.getElementById("scope-control");
  const countScopeAssigned = document.getElementById("count-scope-assigned");
  const countScopeAll = document.getElementById("count-scope-all");
  const countStatusAll = document.getElementById("count-status-all");
  const segBtnUnread = document.getElementById("seg-btn-unread");
  const countStatusUnread = document.getElementById("count-status-unread");
  const countStatusProcess = document.getElementById("count-status-process");
  const countStatusDisputed = document.getElementById("count-status-disputed");
  const countStatusDone = document.getElementById("count-status-done");
  const countStatusEscalated = document.getElementById("count-status-escalated");
  const filterComplaintCategory = document.getElementById("filter-complaint-category");
  const searchComplaintsInput = document.getElementById("search-complaints");
  const tableComplaintsBody = document.getElementById("table-complaints-body");

  // Create Page DOM
  const formComplaint = document.getElementById("form-complaint");
  const inpNik = document.getElementById("inp-nik");
  const btnSearchNik = document.getElementById("btn-search-nik");
  const nikDigitCounter = document.getElementById("nik-digit-counter");
  const nikLookupResult = document.getElementById("nik-lookup-result");
  const demoNikList = document.getElementById("demo-nik-list");
  const inpPelapor = document.getElementById("inp-pelapor");
  const pelaporCharCounter = document.getElementById("pelapor-char-counter");
  const pelaporMismatchBox = document.getElementById("pelapor-mismatch-box");
  const inpKontak = document.getElementById("inp-kontak");
  const kontakDigitCounter = document.getElementById("kontak-digit-counter");
  const kontakSyncHint = document.getElementById("kontak-sync-hint");
  const citizenMatchSuggestion = document.getElementById("citizen-match-suggestion");
  const inpKategori = document.getElementById("inp-kategori");
  const kategoriHint = document.getElementById("kategori-hint");
  const inpWaktuLapor = document.getElementById("inp-waktu-lapor");
  const inpTujuan = document.getElementById("inp-tujuan");
  const inpDetail = document.getElementById("inp-detail");
  const detailCharCounter = document.getElementById("detail-char-counter");
  const interactionStaffSuggestions = document.getElementById("interaction-staff-suggestions");
  const createInteractionsCounter = document.getElementById("create-interactions-counter");
  const inpCreateContactName = document.getElementById("inp-create-contact-name");
  const inpCreateContactRole = document.getElementById("inp-create-contact-role");
  const inpCreateContactUnit = document.getElementById("inp-create-contact-unit");
  const inpCreateContactDate = document.getElementById("inp-create-contact-date");
  const inpCreateContactNotes = document.getElementById("inp-create-contact-notes");
  const btnAddCreateContact = document.getElementById("btn-add-create-contact");
  const createInteractionsList = document.getElementById("create-interactions-list");
  const complaintUploadZone = document.getElementById("complaint-upload-zone");
  const inpComplaintFiles = document.getElementById("inp-complaint-files");
  const complaintAttachCounter = document.getElementById("complaint-attach-counter");
  const complaintUploadAlerts = document.getElementById("complaint-upload-alerts");
  const complaintUploadList = document.getElementById("complaint-upload-list");
  const duplicateTicketWarning = document.getElementById("duplicate-ticket-warning");
  const btnResetComplaint = document.getElementById("btn-reset-complaint");

  // Account Presence Page DOM (All Roles)
  const statPresenceOnlineEl = document.getElementById("stat-presence-online");
  const statPresenceOfflineEl = document.getElementById("stat-presence-offline");
  const statPresenceTotalEl = document.getElementById("stat-presence-total");
  const statPresenceSessionsEl = document.getElementById("stat-presence-sessions");
  const presenceDivisionGridEl = document.getElementById("presence-division-grid");
  const countPresenceAllEl = document.getElementById("count-presence-all");
  const countPresenceOnlineEl = document.getElementById("count-presence-online");
  const countPresenceOfflineEl = document.getElementById("count-presence-offline");
  const filterPresenceRoleSelect = document.getElementById("filter-presence-role");
  const searchPresenceInput = document.getElementById("search-presence");
  const btnRefreshPresence = document.getElementById("btn-refresh-presence");
  const presenceCountSummaryEl = document.getElementById("presence-count-summary");
  const presenceLastUpdatedEl = document.getElementById("presence-last-updated");
  const tablePresenceListEl = document.getElementById("table-presence-list");

  // Roles Page DOM
  const searchUsersInput = document.getElementById("search-users");
  const filterUserRoleSelect = document.getElementById("filter-user-role");
  const tableUserListEl = document.getElementById("table-user-list");

  // Personnel Accounts Management DOM (Admin)
  const accountsPanel = document.getElementById("accounts-panel");
  const formAddAccount = document.getElementById("form-add-account");
  const inpAccountRole = document.getElementById("inp-account-role");
  const inpAccountUsername = document.getElementById("inp-account-username");
  const inpAccountPassword = document.getElementById("inp-account-password");
  const btnAddAccount = document.getElementById("btn-add-account");
  const searchAccountsInput = document.getElementById("search-accounts");
  const filterAccountRoleSelect = document.getElementById("filter-account-role");
  const filterAccountStatusSelect = document.getElementById("filter-account-status");
  const btnRefreshAccounts = document.getElementById("btn-refresh-accounts");
  const accountsCountSummary = document.getElementById("accounts-count-summary");
  const tableAccountListEl = document.getElementById("table-account-list");

  // Edit & Delete Personnel Account Modals DOM (Admin)
  const modalEditAccount = document.getElementById("modal-edit-account");
  const formEditAccount = document.getElementById("form-edit-account");
  const editAccountId = document.getElementById("edit-account-id");
  const editAccountContext = document.getElementById("edit-account-context");
  const inpEditAccountUsername = document.getElementById("inp-edit-account-username");
  const inpEditAccountRole = document.getElementById("inp-edit-account-role");
  const inpEditAccountActive = document.getElementById("inp-edit-account-active");
  const editAccountPasswordDisplay = document.getElementById("edit-account-password-display");
  const btnRevealAccountPassword = document.getElementById("btn-reveal-account-password");
  const btnCopyAccountPassword = document.getElementById("btn-copy-account-password");
  const editAccountPasswordNote = document.getElementById("edit-account-password-note");
  const inpEditAccountPassword = document.getElementById("inp-edit-account-password");
  const editAccountDivisionWarning = document.getElementById("edit-account-division-warning");
  const editAccountError = document.getElementById("edit-account-error");
  const btnEditAccountForceLogout = document.getElementById("btn-edit-account-force-logout");
  const btnSaveEditAccount = document.getElementById("btn-save-edit-account");
  const modalDeleteAccount = document.getElementById("modal-delete-account");
  const deleteAccountTargetId = document.getElementById("delete-account-target-id");
  const modalDeleteAccountContext = document.getElementById("modal-delete-account-context");
  const btnConfirmDeleteAccount = document.getElementById("btn-confirm-delete-account");

  // Citizens Page DOM (Admin)
  const searchCitizensInput = document.getElementById("search-citizens");
  const filterCitizenStatusSelect = document.getElementById("filter-citizen-status");
  const citizensCountSummary = document.getElementById("citizens-count-summary");
  const tableCitizenListEl = document.getElementById("table-citizen-list");

  // Detail Drawer DOM
  const drawerDetail = document.getElementById("drawer-detail");
  const drawerTicketId = document.getElementById("drawer-ticket-id");
  const drawerStatusBadge = document.getElementById("drawer-status-badge");
  const drawerStepper = document.getElementById("drawer-stepper");
  const drawerReadStatus = document.getElementById("drawer-read-status");
  const drawerPelaporName = document.getElementById("drawer-pelapor-name");
  const drawerPelaporNik = document.getElementById("drawer-pelapor-nik");
  const drawerPelaporContact = document.getElementById("drawer-pelapor-contact");
  const drawerPelaporRecordBtn = document.getElementById("drawer-pelapor-record-btn");
  const drawerPelaporHistoryBtn = document.getElementById("drawer-pelapor-history-btn");
  const drawerWaktuLapor = document.getElementById("drawer-waktu-lapor");
  const drawerTujuanAwal = document.getElementById("drawer-tujuan-awal");
  const drawerKategori = document.getElementById("drawer-kategori");
  const drawerCurrentHolder = document.getElementById("drawer-current-holder");
  const drawerDescription = document.getElementById("drawer-description");
  const drawerAttachmentsSection = document.getElementById("drawer-attachments-section");
  const drawerAttachmentsCount = document.getElementById("drawer-attachments-count");
  const drawerAttachmentsList = document.getElementById("drawer-attachments-list");
  const drawerInteractionsSection = document.getElementById("drawer-interactions-section");
  const drawerInteractionsCount = document.getElementById("drawer-interactions-count");
  const btnDrawerToggleInteraction = document.getElementById("btn-drawer-toggle-interaction");
  const formDrawerInteraction = document.getElementById("form-drawer-interaction");
  const inpDrawerContactName = document.getElementById("inp-drawer-contact-name");
  const inpDrawerContactRole = document.getElementById("inp-drawer-contact-role");
  const inpDrawerContactUnit = document.getElementById("inp-drawer-contact-unit");
  const inpDrawerContactDate = document.getElementById("inp-drawer-contact-date");
  const inpDrawerContactNotes = document.getElementById("inp-drawer-contact-notes");
  const btnDrawerCancelInteraction = document.getElementById("btn-drawer-cancel-interaction");
  const btnDrawerSaveInteraction = document.getElementById("btn-drawer-save-interaction");
  const drawerInteractionsList = document.getElementById("drawer-interactions-list");
  const drawerOtherInteractionsWrap = document.getElementById("drawer-other-interactions-wrap");
  const drawerSanggahSection = document.getElementById("drawer-sanggah-section");
  const drawerSanggahQuota = document.getElementById("drawer-sanggah-quota");
  const drawerSanggahList = document.getElementById("drawer-sanggah-list");
  const drawerSanggahLimitNote = document.getElementById("drawer-sanggah-limit-note");
  const drawerTimelineList = document.getElementById("drawer-timeline-list");
  const drawerFooterActions = document.getElementById("drawer-footer-actions");
  const drawerDeleteBtn = document.getElementById("drawer-delete-btn");
  const drawerSanggahBtn = document.getElementById("drawer-sanggah-btn");
  const drawerProcessBtn = document.getElementById("drawer-process-btn");

  // Process Modal DOM
  const modalProcess = document.getElementById("modal-process");
  const formProcess = document.getElementById("form-process");
  const modalProcessTitleText = document.getElementById("modal-process-title-text");
  const modalProcessId = document.getElementById("modal-process-id");
  const modalProcessTicketId = document.getElementById("modal-process-ticket-id");
  const modalProcessContext = document.getElementById("modal-process-context");
  const choiceSelesai = document.getElementById("choice-selesai");
  const choiceSelesaiTitle = document.getElementById("choice-selesai-title");
  const choiceSelesaiDesc = document.getElementById("choice-selesai-desc");
  const choiceEskalasi = document.getElementById("choice-eskalasi");
  const choiceEskalasiTitle = document.getElementById("choice-eskalasi-title");
  const choiceEskalasiDesc = document.getElementById("choice-eskalasi-desc");
  const processActionRadios = document.querySelectorAll('input[name="process-action"]');
  const modalProcessTargetWrap = document.getElementById("container-escalation-target");
  const modalProcessTarget = document.getElementById("modal-process-target");
  const modalProcessHint = document.getElementById("modal-process-hint");
  const modalProcessNoteLabel = document.getElementById("modal-process-note-label");
  const modalProcessNote = document.getElementById("modal-process-note");
  const processNoteCounter = document.getElementById("process-note-counter");
  const processInteractionsBox = document.getElementById("process-interactions-box");
  const processInteractionsCount = document.getElementById("process-interactions-count");
  const inpProcessContactName = document.getElementById("inp-process-contact-name");
  const inpProcessContactRole = document.getElementById("inp-process-contact-role");
  const inpProcessContactUnit = document.getElementById("inp-process-contact-unit");
  const inpProcessContactNotes = document.getElementById("inp-process-contact-notes");
  const btnAddProcessContact = document.getElementById("btn-add-process-contact");
  const processInteractionsList = document.getElementById("process-interactions-list");

  // Sanggah Modal DOM
  const modalSanggah = document.getElementById("modal-sanggah");
  const formSanggah = document.getElementById("form-sanggah");
  const modalSanggahId = document.getElementById("modal-sanggah-id");
  const modalSanggahTicketId = document.getElementById("modal-sanggah-ticket-id");
  const modalSanggahRound = document.getElementById("modal-sanggah-round");
  const modalSanggahContext = document.getElementById("modal-sanggah-context");
  const inpSanggahKategori = document.getElementById("inp-sanggah-kategori");
  const inpSanggahWaktu = document.getElementById("inp-sanggah-waktu");
  const inpSanggahTujuan = document.getElementById("inp-sanggah-tujuan");
  const modalSanggahRoutingHint = document.getElementById("modal-sanggah-routing-hint");
  const inpSanggahAlasan = document.getElementById("inp-sanggah-alasan");
  const sanggahAlasanCounter = document.getElementById("sanggah-alasan-counter");
  const inpSanggahBukti = document.getElementById("inp-sanggah-bukti");
  const sanggahBuktiCounter = document.getElementById("sanggah-bukti-counter");
  const sanggahUploadZone = document.getElementById("sanggah-upload-zone");
  const inpSanggahFiles = document.getElementById("inp-sanggah-files");
  const sanggahAttachCounter = document.getElementById("sanggah-attach-counter");
  const sanggahUploadAlerts = document.getElementById("sanggah-upload-alerts");
  const sanggahUploadList = document.getElementById("sanggah-upload-list");
  const chkConfirmSanggahOnce = document.getElementById("chk-confirm-sanggah-once");

  // Attachment Preview Modal DOM
  const modalAttachmentPreview = document.getElementById("modal-attachment-preview");
  const previewFileName = document.getElementById("preview-file-name");
  const previewFileExt = document.getElementById("preview-file-ext");
  const previewStage = document.getElementById("preview-stage");
  const previewMeta = document.getElementById("preview-meta");
  const btnPreviewDownload = document.getElementById("btn-preview-download");

  // Role Settings Modal DOM
  const modalUser = document.getElementById("modal-user");
  const modalUserTitle = document.getElementById("modal-user-title");
  const formUser = document.getElementById("form-user");
  const userEditId = document.getElementById("user-edit-id");
  const roleEditName = document.getElementById("role-edit-name");
  const roleEditDesc = document.getElementById("role-edit-desc");
  const roleEditHint = document.getElementById("role-edit-hint");
  const inpUserActive = document.getElementById("inp-user-active");
  const btnSaveRole = document.getElementById("btn-save-role");

  // Delete Ticket Confirmation Modal DOM (Admin)
  const modalDeleteTicket = document.getElementById("modal-delete-ticket");
  const modalDeleteTicketId = document.getElementById("modal-delete-ticket-id");
  const deleteTicketTargetId = document.getElementById("delete-ticket-target-id");
  const modalDeleteTicketContext = document.getElementById("modal-delete-ticket-context");
  const btnConfirmDeleteTicket = document.getElementById("btn-confirm-delete-ticket");

  // Citizen Detail & Delete Modals DOM (Admin)
  const modalCitizenDetail = document.getElementById("modal-citizen-detail");
  const modalCitizenDetailNik = document.getElementById("modal-citizen-detail-nik");
  const modalCitizenDetailBody = document.getElementById("modal-citizen-detail-body");
  const btnCitizenDetailDelete = document.getElementById("btn-citizen-detail-delete");
  const modalDeleteCitizen = document.getElementById("modal-delete-citizen");
  const modalDeleteCitizenNik = document.getElementById("modal-delete-citizen-nik");
  const deleteCitizenTargetNik = document.getElementById("delete-citizen-target-nik");
  const modalDeleteCitizenContext = document.getElementById("modal-delete-citizen-context");
  const modalDeleteCitizenWarning = document.getElementById("modal-delete-citizen-warning");
  const btnConfirmDeleteCitizen = document.getElementById("btn-confirm-delete-citizen");

  // Unit Email Notification Page & Delete Modal DOM
  const notifyServiceBanner = document.getElementById("notify-service-banner");
  const formNotifyEmail = document.getElementById("form-notify-email");
  const inpNotifyUnit = document.getElementById("inp-notify-unit");
  const notifyUnitHint = document.getElementById("notify-unit-hint");
  const inpNotifyName = document.getElementById("inp-notify-name");
  const inpNotifyEmail = document.getElementById("inp-notify-email");
  const notifyEmailFeedback = document.getElementById("notify-email-feedback");
  const btnRegisterNotifyEmail = document.getElementById("btn-register-notify-email");
  const searchNotifyEmailsInput = document.getElementById("search-notify-emails");
  const filterNotifyUnitWrap = document.getElementById("filter-notify-unit-wrap");
  const filterNotifyUnitSelect = document.getElementById("filter-notify-unit");
  const notifyCountSummary = document.getElementById("notify-count-summary");
  const tableNotifyEmailListEl = document.getElementById("table-notify-email-list");
  const modalDeleteNotifyEmail = document.getElementById("modal-delete-notify-email");
  const deleteNotifyTargetId = document.getElementById("delete-notify-target-id");
  const modalDeleteNotifyContext = document.getElementById("modal-delete-notify-context");
  const btnConfirmDeleteNotify = document.getElementById("btn-confirm-delete-notify");

  // Device Activity Page & Modals DOM (Admin)
  const statDevicesOnlineEl = document.getElementById("stat-devices-online");
  const statDevicesTodayEl = document.getElementById("stat-devices-today");
  const statDevices7dEl = document.getElementById("stat-devices-7d");
  const statDevicesTotalEl = document.getElementById("stat-devices-total");
  const statDevicesBreakdownEl = document.getElementById("stat-devices-breakdown");
  const countDeviceAllEl = document.getElementById("count-device-all");
  const countDeviceOnlineEl = document.getElementById("count-device-online");
  const countDeviceTodayEl = document.getElementById("count-device-today");
  const countDevice7dEl = document.getElementById("count-device-7d");
  const filterDeviceRoleSelect = document.getElementById("filter-device-role");
  const filterDeviceTypeSelect = document.getElementById("filter-device-type");
  const searchDevicesInput = document.getElementById("search-devices");
  const btnRefreshDevices = document.getElementById("btn-refresh-devices");
  const devicesCountSummary = document.getElementById("devices-count-summary");
  const devicesLastUpdatedEl = document.getElementById("devices-last-updated");
  const btnPruneOldDevices = document.getElementById("btn-prune-old-devices");
  const tableDeviceListEl = document.getElementById("table-device-list");
  const devicesPaginationEl = document.getElementById("devices-pagination");
  const devicesPaginationInfoEl = document.getElementById("devices-pagination-info");
  const btnDevicesPrev = document.getElementById("btn-devices-prev");
  const btnDevicesNext = document.getElementById("btn-devices-next");
  const modalDeviceDetail = document.getElementById("modal-device-detail");
  const modalDeviceDetailTitle = document.getElementById("modal-device-detail-title");
  const modalDeviceDetailStatus = document.getElementById("modal-device-detail-status");
  const modalDeviceDetailBody = document.getElementById("modal-device-detail-body");
  const btnDeviceDetailDelete = document.getElementById("btn-device-detail-delete");
  const modalDeleteDevice = document.getElementById("modal-delete-device");
  const deleteDeviceTargetId = document.getElementById("delete-device-target-id");
  const modalDeleteDeviceContext = document.getElementById("modal-delete-device-context");
  const btnConfirmDeleteDevice = document.getElementById("btn-confirm-delete-device");

  const toastContainer = document.getElementById("toast-container");

  // ==========================================================================
  // Helpers
  // ==========================================================================
  const MAX_SANGGAH = Data.MAX_SANGGAH || 1;
  const INPUT_LIMITS = Data.INPUT_LIMITS || {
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
  };

  function isOfficerRole(role) {
    return role !== "admin" && role !== "petugas";
  }

  function isKabidHolder(holder) {
    const text = String(holder || "").trim().toLowerCase();
    return text === "kabid" || text.startsWith("kabid ") || text.startsWith("kepala bidang");
  }

  function isComplaintActive(complaint) {
    return complaint.status === "Proses" || complaint.status === "Disanggah";
  }

  function isComplaintUnopened(complaint) {
    if (Data.isComplaintUnopened) return Data.isComplaintUnopened(complaint);
    return false;
  }

  function getUnreadSummaryForCurrentRole() {
    const isOfficer = isOfficerRole(currentRole);
    const totalUnread = complaints.filter(isComplaintUnopened).length;
    const assignedUnread = isOfficer
      ? getAssignedComplaints().filter(isComplaintUnopened).length
      : totalUnread;
    return {
      isOfficer,
      totalUnread,
      assignedUnread,
      primaryUnread: isOfficer ? assignedUnread : totalUnread
    };
  }

  function sortUnopenedFirst(list) {
    const unopened = [];
    const opened = [];
    list.forEach((item) => {
      if (isComplaintUnopened(item)) {
        unopened.push(item);
      } else {
        opened.push(item);
      }
    });
    return unopened.concat(opened);
  }

  function getUnreadPillHtml(complaint) {
    if (!isComplaintUnopened(complaint)) return "";
    const handlerRole = Data.getHandlerRoleKey
      ? Data.getHandlerRoleKey(complaint.posisiSaatIni)
      : "";
    if (handlerRole && currentRole === handlerRole) {
      return `<span class="unread-pill" title="Tiket ini belum pernah Anda buka">Belum dibuka</span>`;
    }
    const shortHandler =
      (handlerRole && Data.ROLE_META[handlerRole] && Data.ROLE_META[handlerRole].label) ||
      complaint.posisiSaatIni ||
      "Penangan";
    return `<span class="unread-pill is-monitoring" title="Belum pernah dibuka oleh ${Data.escapeHtml(complaint.posisiSaatIni)}">Belum dibuka · ${Data.escapeHtml(shortHandler)}</span>`;
  }

  function markComplaintOpened(complaint) {
    if (!complaint) return false;
    if (!complaint.openedBy || typeof complaint.openedBy !== "object" || Array.isArray(complaint.openedBy)) {
      complaint.openedBy = {};
    }
    if (!complaint.openedBy[currentRole]) {
      const activeUser = getActiveUser();
      complaint.openedBy[currentRole] = {
        at: Data.formatDateTime(),
        actor: activeUser.name
      };
      if (typeof Data.updateComplaintRemote === "function") {
        Data.updateComplaintRemote(complaint).catch((err) => {
          console.error("Failed to persist openedBy state:", err);
        });
      }
      return true;
    }
    return false;
  }

  async function markComplaintUnreadForCurrentRole(ticketId) {
    const complaint = complaints.find((c) => c.id === ticketId);
    if (!complaint || complaint.status === "Selesai") return;
    const handlerRole = Data.getHandlerRoleKey
      ? Data.getHandlerRoleKey(complaint.posisiSaatIni)
      : "";
    if (handlerRole !== currentRole) return;
    if (complaint.openedBy && complaint.openedBy[currentRole]) {
      const prevRecord = complaint.openedBy[currentRole];
      delete complaint.openedBy[currentRole];
      try {
        if (typeof Data.updateComplaintRemote === "function") {
          await Data.updateComplaintRemote(complaint);
        }
      } catch (err) {
        complaint.openedBy[currentRole] = prevRecord;
        showToast("Gagal memperbarui status tiket di server lokal.", "error");
        return;
      }
    }
    closeDetailDrawer();
    renderAll();
    showToast(`Tiket ${complaint.id} ditandai belum dibuka`, "info");
  }

  function openUnreadShortcut({ preferGlobalIfEmpty = false } = {}) {
    const { isOfficer, assignedUnread, totalUnread } = getUnreadSummaryForCurrentRole();
    if (isOfficer) {
      complaintScope =
        assignedUnread > 0 ? "assigned" : preferGlobalIfEmpty && totalUnread > 0 ? "all" : "assigned";
    } else {
      complaintScope = "all";
    }
    complaintStatusFilter = "unread";
    complaintCategoryFilter = "all";
    complaintSearch = "";
    if (searchComplaintsInput) searchComplaintsInput.value = "";
    navigateTo("complaints");
  }

  function getSanggahanList(complaint) {
    return Array.isArray(complaint && complaint.sanggahan) ? complaint.sanggahan : [];
  }

  function hasBeenDisputed(complaint) {
    if (!complaint) return false;
    if (getSanggahanList(complaint).length >= MAX_SANGGAH) return true;
    return (
      Array.isArray(complaint.logs) &&
      complaint.logs.some((l) => l.type === "sanggah")
    );
  }

  function getOpenSanggah(complaint) {
    const list = getSanggahanList(complaint);
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].status !== "Ditanggapi") return list[i];
    }
    return null;
  }

  function getLastResolutionLog(complaint) {
    const logs = Array.isArray(complaint && complaint.logs) ? complaint.logs : [];
    for (let i = logs.length - 1; i >= 0; i -= 1) {
      const log = logs[i];
      if (log.type === "selesai" || log.type === "tanggapan_sanggah") {
        const cleanNote = String(log.note || "")
          .replace(/^\[(SELESAI|JAWABAN SANGGAH · (?:SELESAI|FINAL))\]\s*/i, "")
          .trim();
        return {
          time: log.time || "",
          role: log.role || "",
          actor: log.actor || "",
          note: cleanNote || log.note || ""
        };
      }
    }
    return null;
  }

  function isComplaintEscalated(complaint) {
    return (
      Array.isArray(complaint.logs) &&
      complaint.logs.some(
        (l) => l.type === "eskalasi" || String(l.action || "").toLowerCase().includes("eskalasi")
      )
    );
  }

  function canCurrentRoleSanggah(complaint) {
    if (!complaint || currentRole !== "petugas" || complaint.status !== "Selesai") {
      return false;
    }
    return !hasBeenDisputed(complaint);
  }

  function getSanggahPillHtml(complaint) {
    if (!hasBeenDisputed(complaint)) return "";
    if (complaint.status === "Disanggah") {
      return `<span class="sanggah-round-pill">Sanggah</span>`;
    }
    return `<span class="sanggah-round-pill is-resolved">Sanggah · Final</span>`;
  }

  function getComplaintCategoryMeta(complaint) {
    const resolved =
      Data.getTicketCategory &&
      Data.getTicketCategory(complaint && (complaint.kategori || complaint.kategoriLabel));
    if (resolved) return resolved;
    return {
      key: "uncategorized",
      label: "Belum Dikategorikan",
      shortLabel: "Umum",
      group: "Disdukcapil",
      recommendedTarget: "",
      description: ""
    };
  }

  function getCategoryChipHtml(complaint, { useFullLabel = false } = {}) {
    const meta = getComplaintCategoryMeta(complaint);
    const text = useFullLabel ? meta.label : meta.shortLabel;
    return `<span class="category-chip" title="${Data.escapeHtml(meta.label)}">${Data.escapeHtml(text)}</span>`;
  }

  function buildGroupedCategoryOptionsHtml(includeAllOption = false) {
    const categories = Array.isArray(Data.TICKET_CATEGORIES) ? Data.TICKET_CATEGORIES : [];
    const groups = new Map();
    categories.forEach((cat) => {
      if (!groups.has(cat.group)) groups.set(cat.group, []);
      groups.get(cat.group).push(cat);
    });

    const parts = [];
    if (includeAllOption) {
      parts.push(`<option value="all">Semua Kategori</option>`);
    } else {
      parts.push(`<option value="" disabled selected>Pilih kategori layanan...</option>`);
    }

    groups.forEach((items, groupName) => {
      const opts = items
        .map(
          (cat) =>
            `<option value="${Data.escapeHtml(cat.key)}">${Data.escapeHtml(
              includeAllOption ? cat.shortLabel : cat.label
            )}</option>`
        )
        .join("");
      parts.push(`<optgroup label="${Data.escapeHtml(groupName)}">${opts}</optgroup>`);
    });

    return parts.join("");
  }

  function populateCategorySelects() {
    if (inpKategori) {
      inpKategori.innerHTML = buildGroupedCategoryOptionsHtml(false);
    }
    if (filterComplaintCategory) {
      filterComplaintCategory.innerHTML = buildGroupedCategoryOptionsHtml(true);
      filterComplaintCategory.value = complaintCategoryFilter;
    }
  }

  function syncCategoryHintAndRouting(autoRoute = false) {
    if (!inpKategori || !kategoriHint) return;
    const cat = Data.getTicketCategory ? Data.getTicketCategory(inpKategori.value) : null;
    if (!cat) {
      kategoriHint.textContent =
        "Pilih kategori layanan Adminduk agar unit tujuan penangan (Kabid / Sekretaris Dinas) disarankan otomatis.";
      return;
    }

    if (autoRoute && cat.recommendedTarget && inpTujuan) {
      inpTujuan.value = cat.recommendedTarget;
    }

    const targetText = cat.recommendedTarget
      ? ` Unit disarankan: ${cat.recommendedTarget} (dapat diubah).`
      : "";
    kategoriHint.textContent = `${cat.description}${targetText}`;
  }

  function getComplaintAttachments(complaint) {
    return Array.isArray(complaint && complaint.attachments) ? complaint.attachments : [];
  }

  function getAllTicketAttachments(complaint) {
    const base = getComplaintAttachments(complaint).slice();
    getSanggahanList(complaint).forEach((s) => {
      if (Array.isArray(s.attachments)) {
        s.attachments.forEach((a) => base.push(a));
      }
    });
    return base;
  }

  function getAttachPillHtml(complaint) {
    const count = getAllTicketAttachments(complaint).length;
    if (count === 0) return "";
    return `
      <span class="attach-meta" title="${count} lampiran">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
        <span>${count}</span>
      </span>
    `;
  }

  // ==========================================================================
  // Citizen Contact / Interaction Records Helpers (Pihak Selain Kabid)
  // ==========================================================================
  function buildInteractionRoleOptionsHtml(selectedKey = "kasi") {
    const roles = Array.isArray(Data.INTERACTION_STAFF_ROLES) ? Data.INTERACTION_STAFF_ROLES : [];
    return roles
      .map(
        (r) =>
          `<option value="${Data.escapeHtml(r.key)}"${r.key === selectedKey ? " selected" : ""}>${Data.escapeHtml(r.label)}</option>`
      )
      .join("");
  }

  function populateInteractionRoleSelects() {
    [inpCreateContactRole, inpDrawerContactRole, inpProcessContactRole].forEach((sel) => {
      if (!sel) return;
      const prev = sel.value || "kasi";
      sel.innerHTML = buildInteractionRoleOptionsHtml(prev);
    });
  }

  function refreshInteractionStaffSuggestions() {
    if (!interactionStaffSuggestions) return;
    const uniqueNames = new Map();
    citizenInteractions.forEach((it) => {
      const clean = String(it && it.staffName || "").trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!uniqueNames.has(key)) uniqueNames.set(key, clean);
    });
    const sorted = Array.from(uniqueNames.values()).sort((a, b) => a.localeCompare(b, "id"));
    interactionStaffSuggestions.innerHTML = sorted
      .map((name) => `<option value="${Data.escapeHtml(name)}"></option>`)
      .join("");
  }

  function getInteractionsByNik(nik) {
    const normalized = Data.normalizeNik(nik);
    if (normalized.length !== 16) return [];
    return citizenInteractions.filter((it) => Data.normalizeNik(it.nik) === normalized);
  }

  function getInteractionsByTicket(ticketId) {
    const clean = String(ticketId || "").trim();
    if (!clean) return [];
    return citizenInteractions.filter((it) => it.complaintId === clean);
  }

  function getOtherInteractionsForTicket(complaint) {
    if (!complaint) return [];
    const normalized = Data.normalizeNik(complaint.nik);
    if (normalized.length !== 16) return [];
    return citizenInteractions.filter(
      (it) => Data.normalizeNik(it.nik) === normalized && it.complaintId !== complaint.id
    );
  }

  function getUniqueInteractionSummary(list) {
    const map = new Map();
    (Array.isArray(list) ? list : []).forEach((it) => {
      if (!it || !it.staffName) return;
      const key = `${it.staffName.trim().toLowerCase()}|${it.staffRole || "lainnya"}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          staffName: it.staffName,
          staffRole: it.staffRole,
          staffRoleShort: it.staffRoleShort || it.staffRoleLabel || "Lainnya",
          staffRoleLabel: it.staffRoleLabel || it.staffRoleShort || "Lainnya",
          unitDetail: it.unitDetail || "",
          count: 1
        });
      } else {
        existing.count += 1;
        if (!existing.unitDetail && it.unitDetail) existing.unitDetail = it.unitDetail;
      }
    });
    return Array.from(map.values());
  }

  function getInteractionRoleBadgeClass(roleKey) {
    if (roleKey === "kasi" || roleKey === "subkoordinator") return "is-kasi";
    if (
      roleKey === "bawahan_kabid" ||
      roleKey === "operator_layanan" ||
      roleKey === "petugas_loket" ||
      roleKey === "staf_sekretariat"
    ) {
      return "is-bawahan";
    }
    if (roleKey === "sekretaris" || roleKey === "kadin") return "is-pimpinan";
    return "";
  }

  function canDeleteInteractionRecord(item) {
    if (!item || !item.id) return false;
    if (currentRole === "admin") return true;
    const currentUid = String((session && session.userId) || "").trim();
    return Boolean(currentUid && item.recordedUserId && item.recordedUserId === currentUid);
  }

  function formatInteractionDateDisplay(rawDate) {
    const str = String(rawDate || "").trim();
    if (!str) return "";
    const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (Number.isFinite(dt.getTime())) {
        return dt.toLocaleDateString("id-ID", {
          day: "numeric",
          month: "short",
          year: "numeric"
        });
      }
    }
    return str;
  }

  function formatInteractionSummaryLine(item) {
    const roleText = item.staffRoleShort || item.staffRoleLabel || "Lainnya";
    const unitPart = item.unitDetail ? ` · ${item.unitDetail}` : "";
    return `${item.staffName} (${roleText}${unitPart})`;
  }

  function getContactsPillHtml(complaint) {
    if (!complaint) return "";
    const ticketContacts = getInteractionsByTicket(complaint.id);
    const nikContacts = getInteractionsByNik(complaint.nik);
    const sourceList = ticketContacts.length > 0 ? ticketContacts : nikContacts;
    if (sourceList.length === 0) return "";
    const unique = getUniqueInteractionSummary(sourceList);
    const tooltip = unique
      .map((u) => `${u.staffName} (${u.staffRoleLabel}${u.unitDetail ? ` · ${u.unitDetail}` : ""})`)
      .join(", ");
    const label =
      ticketContacts.length > 0
        ? `${unique.length} pihak lain`
        : `NIK: ${unique.length} pihak lain`;
    return `<span class="contacts-meta-pill" title="Pernah berurusan: ${Data.escapeHtml(tooltip)}">${Data.escapeHtml(label)}</span>`;
  }

  function buildInteractionCardHtml(item, options = {}) {
    const {
      removablePendingScope = "",
      pendingIndex = -1,
      allowDelete = false,
      showTicketLink = false,
      isOtherTicket = false
    } = options;

    const badgeCls = getInteractionRoleBadgeClass(item.staffRole);
    const dateLabel = formatInteractionDateDisplay(item.interactionDate);
    const metaParts = [];
    if (item.unitDetail) metaParts.push(`<span>Unit: ${Data.escapeHtml(item.unitDetail)}</span>`);
    if (dateLabel) metaParts.push(`<span>Waktu urusan: ${Data.escapeHtml(dateLabel)}</span>`);

    const ticketPillHtml =
      showTicketLink && item.complaintId
        ? `<button type="button" class="interaction-ticket-link" data-action="open-ticket-from-citizen" data-ticket="${Data.escapeHtml(item.complaintId)}" title="Buka tiket ${Data.escapeHtml(item.complaintId)}">${Data.escapeHtml(item.complaintId)}</button>`
        : showTicketLink && !item.complaintId
          ? `<span class="interaction-count-pill">Catatan Umum</span>`
          : "";

    const notesHtml = item.notes
      ? `<div class="interaction-card-notes">${Data.escapeHtml(item.notes)}</div>`
      : "";

    const auditParts = [];
    if (item.recordedBy) {
      auditParts.push(`Dicatat oleh ${formatActorRoleLabel(item.recordedBy, item.recordedRole)}`);
    }
    if (item.createdAt) {
      const parsed = Date.parse(item.createdAt);
      if (Number.isFinite(parsed)) {
        auditParts.push(Data.formatDateTime(new Date(parsed)));
      }
    }
    const auditHtml =
      auditParts.length > 0
        ? `<div class="interaction-card-audit">${Data.escapeHtml(auditParts.join(" · "))}</div>`
        : "";

    let actionBtnHtml = "";
    if (removablePendingScope && pendingIndex >= 0) {
      actionBtnHtml = `<button type="button" class="upload-file-icon-btn is-danger" data-action="remove-pending-interaction" data-interaction-scope="${Data.escapeHtml(removablePendingScope)}" data-index="${pendingIndex}" title="Hapus dari daftar">Hapus</button>`;
    } else if (allowDelete && canDeleteInteractionRecord(item)) {
      const isBusy = busyDeleteInteractionIds.has(item.id);
      actionBtnHtml = `<button type="button" class="upload-file-icon-btn is-danger" data-action="delete-interaction" data-interaction-id="${Data.escapeHtml(item.id)}"${isBusy ? " disabled" : ""} title="Hapus record">${isBusy ? "..." : "Hapus"}</button>`;
    }

    return `
      <div class="interaction-card ${isOtherTicket ? "is-other-ticket" : ""}">
        <div class="interaction-card-main">
          <div class="interaction-card-top">
            <span class="interaction-staff-name">${Data.escapeHtml(item.staffName)}</span>
            <span class="interaction-role-badge ${badgeCls}">${Data.escapeHtml(item.staffRoleLabel || item.staffRoleShort || "Lainnya")}</span>
            ${ticketPillHtml}
          </div>
          ${metaParts.length > 0 ? `<div class="interaction-card-meta">${metaParts.join("")}</div>` : ""}
          ${notesHtml}
          ${auditHtml}
        </div>
        ${actionBtnHtml ? `<div class="interaction-card-actions">${actionBtnHtml}</div>` : ""}
      </div>
    `;
  }

  function extractStructuralHandlersForNik(nik) {
    const relatedTickets = getComplaintsByNik(nik);
    const map = new Map();
    relatedTickets.forEach((t) => {
      (Array.isArray(t.logs) ? t.logs : []).forEach((log) => {
        if (!log || log.type === "kontak") return;
        const role = String(log.role || "").trim();
        const actor = String(log.actor || "").trim();
        if (!role && !actor) return;
        const key = `${actor.toLowerCase()}|${role.toLowerCase()}`;
        const existing = map.get(key);
        if (!existing) {
          map.set(key, {
            actor: actor || role,
            role: role || "-",
            tickets: new Set([t.id]),
            lastTime: log.time || ""
          });
        } else {
          existing.tickets.add(t.id);
          if (log.time) existing.lastTime = log.time;
        }
      });
    });
    return Array.from(map.values()).map((entry) => ({
      actor: entry.actor,
      role: entry.role,
      ticketCount: entry.tickets.size,
      lastTime: entry.lastTime
    }));
  }

  function renderPendingCreateInteractions() {
    if (createInteractionsCounter) {
      createInteractionsCounter.textContent = `${pendingCreateInteractions.length} pihak`;
    }
    if (!createInteractionsList) return;
    if (pendingCreateInteractions.length === 0) {
      createInteractionsList.hidden = true;
      createInteractionsList.innerHTML = "";
      return;
    }
    createInteractionsList.hidden = false;
    createInteractionsList.innerHTML = pendingCreateInteractions
      .map((item, idx) =>
        buildInteractionCardHtml(item, {
          removablePendingScope: "create",
          pendingIndex: idx
        })
      )
      .join("");
  }

  function clearCreateContactInputs() {
    if (inpCreateContactName) inpCreateContactName.value = "";
    if (inpCreateContactUnit) inpCreateContactUnit.value = "";
    if (inpCreateContactDate) inpCreateContactDate.value = "";
    if (inpCreateContactNotes) inpCreateContactNotes.value = "";
  }

  function clearPendingCreateInteractions() {
    pendingCreateInteractions = [];
    clearCreateContactInputs();
    renderPendingCreateInteractions();
  }

  function addPendingCreateInteraction({ silentIfEmpty = false } = {}) {
    const rawName = inpCreateContactName ? inpCreateContactName.value.trim() : "";
    const rawUnit = inpCreateContactUnit ? inpCreateContactUnit.value.trim() : "";
    const rawDate = inpCreateContactDate ? inpCreateContactDate.value.trim() : "";
    const rawNotes = inpCreateContactNotes ? inpCreateContactNotes.value.trim() : "";

    if (!rawName && !rawUnit && !rawDate && !rawNotes) {
      if (!silentIfEmpty) {
        showToast("Isi nama pegawai / pihak yang pernah berurusan terlebih dahulu.", "error");
        if (inpCreateContactName) inpCreateContactName.focus();
      }
      return { ok: true, added: false };
    }

    if (pendingCreateInteractions.length >= 15) {
      showToast("Maksimal 15 record pihak terkait per tiket.", "error");
      return { ok: false, added: false };
    }

    const check = Data.validateInteractionEntry({
      staffName: rawName,
      staffRole: inpCreateContactRole ? inpCreateContactRole.value : "kasi",
      unitDetail: rawUnit,
      interactionDate: rawDate,
      notes: rawNotes
    });
    if (!check.ok) {
      showToast(check.message, "error");
      if (inpCreateContactName) inpCreateContactName.focus();
      return { ok: false, added: false };
    }

    pendingCreateInteractions.push(check.value);
    clearCreateContactInputs();
    renderPendingCreateInteractions();
    return { ok: true, added: true };
  }

  function renderPendingProcessInteractions() {
    if (processInteractionsCount) {
      processInteractionsCount.textContent =
        pendingProcessInteractions.length > 0
          ? `${pendingProcessInteractions.length} pihak`
          : "Opsional";
    }
    if (!processInteractionsList) return;
    if (pendingProcessInteractions.length === 0) {
      processInteractionsList.hidden = true;
      processInteractionsList.innerHTML = "";
      return;
    }
    processInteractionsList.hidden = false;
    processInteractionsList.innerHTML = pendingProcessInteractions
      .map((item, idx) =>
        buildInteractionCardHtml(item, {
          removablePendingScope: "process",
          pendingIndex: idx
        })
      )
      .join("");
  }

  function clearProcessContactInputs() {
    if (inpProcessContactName) inpProcessContactName.value = "";
    if (inpProcessContactUnit) inpProcessContactUnit.value = "";
    if (inpProcessContactNotes) inpProcessContactNotes.value = "";
  }

  function clearPendingProcessInteractions() {
    pendingProcessInteractions = [];
    clearProcessContactInputs();
    if (processInteractionsBox) processInteractionsBox.open = false;
    renderPendingProcessInteractions();
  }

  function addPendingProcessInteraction({ silentIfEmpty = false } = {}) {
    const rawName = inpProcessContactName ? inpProcessContactName.value.trim() : "";
    const rawUnit = inpProcessContactUnit ? inpProcessContactUnit.value.trim() : "";
    const rawNotes = inpProcessContactNotes ? inpProcessContactNotes.value.trim() : "";

    if (!rawName && !rawUnit && !rawNotes) {
      if (!silentIfEmpty) {
        showToast("Isi nama pegawai / bawahan / Kasi terlebih dahulu.", "error");
        if (inpProcessContactName) inpProcessContactName.focus();
      }
      return { ok: true, added: false };
    }

    if (pendingProcessInteractions.length >= 15) {
      showToast("Maksimal 15 record pihak terkait sekaligus.", "error");
      return { ok: false, added: false };
    }

    const check = Data.validateInteractionEntry({
      staffName: rawName,
      staffRole: inpProcessContactRole ? inpProcessContactRole.value : "bawahan_kabid",
      unitDetail: rawUnit,
      interactionDate: new Date().toISOString().slice(0, 10),
      notes: rawNotes
    });
    if (!check.ok) {
      showToast(check.message, "error");
      if (inpProcessContactName) inpProcessContactName.focus();
      return { ok: false, added: false };
    }

    pendingProcessInteractions.push(check.value);
    clearProcessContactInputs();
    renderPendingProcessInteractions();
    return { ok: true, added: true };
  }

  function buildAttachmentCardHtml(meta, options = {}) {
    const { removable = false, scope = "saved", previewUrl = "" } = options;
    const isImage = meta.category === "image";
    const extUpper = String(meta.label || meta.ext || "FILE").toUpperCase();
    const docClass = meta.ext === "pdf" ? "is-pdf" : meta.ext === "docx" ? "is-docx" : "";
    const thumbHtml = isImage
      ? previewUrl
        ? `<img src="${Data.escapeHtml(previewUrl)}" alt="${Data.escapeHtml(meta.originalName)}" />`
        : `<img data-thumb-id="${Data.escapeHtml(meta.id)}" alt="${Data.escapeHtml(meta.originalName)}" hidden /><span class="upload-file-doc-badge" data-thumb-fallback="${Data.escapeHtml(meta.id)}">${Data.escapeHtml(extUpper)}</span>`
      : `<span class="upload-file-doc-badge ${docClass}">${Data.escapeHtml(extUpper)}</span>`;

    const sizeText = Attachments ? Attachments.formatFileSize(meta.size) : `${meta.size || 0} B`;
    const dimText = meta.width && meta.height ? ` · ${meta.width}×${meta.height}` : "";

    return `
      <div class="upload-file-card" data-attachment-card="${Data.escapeHtml(meta.id)}">
        <button
          type="button"
          class="upload-file-thumb"
          data-action="preview-attachment"
          data-attachment-id="${Data.escapeHtml(meta.id)}"
          data-attachment-scope="${Data.escapeHtml(scope)}"
          title="Lihat pratinjau ${Data.escapeHtml(meta.originalName)}"
        >
          ${thumbHtml}
        </button>
        <div class="upload-file-info">
          <div class="upload-file-name" title="${Data.escapeHtml(meta.originalName)}">${Data.escapeHtml(meta.originalName)}</div>
          <div class="upload-file-meta">${Data.escapeHtml(extUpper)} · ${Data.escapeHtml(sizeText)}${Data.escapeHtml(dimText)}</div>
        </div>
        <div class="upload-file-actions">
          <button
            type="button"
            class="upload-file-icon-btn"
            data-action="preview-attachment"
            data-attachment-id="${Data.escapeHtml(meta.id)}"
            data-attachment-scope="${Data.escapeHtml(scope)}"
          >Lihat</button>
          ${
            removable
              ? `<button
                  type="button"
                  class="upload-file-icon-btn is-danger"
                  data-action="remove-pending-attachment"
                  data-attachment-id="${Data.escapeHtml(meta.id)}"
                  data-attachment-scope="${Data.escapeHtml(scope)}"
                  aria-label="Hapus ${Data.escapeHtml(meta.originalName)}"
                >Hapus</button>`
              : `<button
                  type="button"
                  class="upload-file-icon-btn"
                  data-action="download-attachment"
                  data-attachment-id="${Data.escapeHtml(meta.id)}"
                >Unduh</button>`
          }
        </div>
      </div>
    `;
  }

  function createUploadController({ scope, zoneEl, inputEl, counterEl, alertsEl, listEl, getItems, setItems }) {
    let isScanning = false;

    function updateCounter() {
      if (!counterEl || !Attachments) return;
      const items = getItems();
      counterEl.textContent = `${items.length} / ${Attachments.MAX_FILES} file`;
      counterEl.classList.toggle("is-complete", items.length > 0);
    }

    function clearAlerts() {
      if (!alertsEl) return;
      alertsEl.hidden = true;
      alertsEl.innerHTML = "";
    }

    function showAlerts(rejectedList) {
      if (!alertsEl || !Array.isArray(rejectedList) || rejectedList.length === 0) return;
      const hasSecurityThreat = rejectedList.some((r) => r.severity === "security");
      const heading = hasSecurityThreat
        ? "File tidak dapat diunggah karena tidak valid atau berisiko"
        : "Sebagian file tidak memenuhi ketentuan";

      alertsEl.innerHTML = `
        <div class="inline-alert is-danger">
          <div class="upload-alert-head">
            <div class="inline-alert-title">${heading}</div>
            <button type="button" class="upload-alert-dismiss" data-action="dismiss-upload-alerts" data-attachment-scope="${Data.escapeHtml(scope)}">Tutup</button>
          </div>
          <ul class="upload-alert-list">
            ${rejectedList
              .map(
                (item) => `
                  <li class="upload-alert-item">
                    <strong>${Data.escapeHtml(item.fileName)}</strong>
                    <div>${Data.escapeHtml(item.reason)}</div>
                  </li>
                `
              )
              .join("")}
          </ul>
        </div>
      `;
      alertsEl.hidden = false;
    }

    function renderList() {
      updateCounter();
      if (!listEl) return;
      const items = getItems();
      if (items.length === 0) {
        listEl.hidden = true;
        listEl.innerHTML = "";
        return;
      }
      listEl.hidden = false;
      listEl.innerHTML = items
        .map((entry) =>
          buildAttachmentCardHtml(entry.meta, {
            removable: true,
            scope,
            previewUrl: entry.previewUrl || ""
          })
        )
        .join("");
    }

    function removeById(id) {
      const items = getItems();
      const idx = items.findIndex((entry) => entry.meta.id === id);
      if (idx === -1) return;
      const [removed] = items.splice(idx, 1);
      if (removed && removed.previewUrl) {
        URL.revokeObjectURL(removed.previewUrl);
      }
      setItems(items);
      renderList();
      showToast(`Lampiran "${removed.meta.originalName}" dihapus`, "info");
    }

    function clear() {
      const items = getItems();
      items.forEach((entry) => {
        if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      });
      setItems([]);
      clearAlerts();
      renderList();
      if (inputEl) inputEl.value = "";
    }

    async function handleFiles(fileList) {
      if (!Attachments || isScanning) return;
      const incoming = Array.from(fileList || []);
      if (incoming.length === 0) return;

      isScanning = true;
      if (zoneEl) zoneEl.classList.add("is-disabled");
      clearAlerts();

      const currentItems = getItems().slice();
      const rejected = [];
      let addedCount = 0;

      try {
        for (let i = 0; i < incoming.length; i += 1) {
          const file = incoming[i];

          if (currentItems.length >= Attachments.MAX_FILES) {
            rejected.push({
              fileName: file.name || "file",
              code: "MAX_FILES_EXCEEDED",
              severity: "validation",
              reason: `Maksimal ${Attachments.MAX_FILES} lampiran per pengajuan. Hapus salah satu file terlebih dahulu.`
            });
            continue;
          }

          const duplicate = currentItems.some(
            (e) =>
              e.meta.originalName.toLowerCase() === String(file.name || "").toLowerCase() &&
              e.meta.originalSize === file.size
          );
          if (duplicate) {
            rejected.push({
              fileName: file.name || "file",
              code: "DUPLICATE_FILE",
              severity: "validation",
              reason: "File yang sama sudah ada di daftar lampiran."
            });
            continue;
          }

          const result = await Attachments.validateAndSanitizeFile(file);
          if (!result.ok) {
            rejected.push(result);
            continue;
          }

          const currentTotal = currentItems.reduce((sum, e) => sum + (e.meta.size || 0), 0);
          if (currentTotal + result.attachment.size > Attachments.MAX_TOTAL_SIZE_BYTES) {
            rejected.push({
              fileName: file.name || "file",
              code: "TOTAL_SIZE_EXCEEDED",
              severity: "validation",
              reason: `Total ukuran seluruh lampiran melebihi batas ${Attachments.formatFileSize(Attachments.MAX_TOTAL_SIZE_BYTES)}.`
            });
            continue;
          }

          const previewUrl =
            result.attachment.category === "image" ? URL.createObjectURL(result.blob) : "";
          currentItems.push({
            meta: result.attachment,
            blob: result.blob,
            previewUrl
          });
          addedCount += 1;
        }
      } finally {
        isScanning = false;
        if (zoneEl) zoneEl.classList.remove("is-disabled");
        if (inputEl) inputEl.value = "";
      }

      setItems(currentItems);
      renderList();

      if (rejected.length > 0) {
        showAlerts(rejected);
        const hasThreat = rejected.some((r) => r.severity === "security");
        showToast(
          hasThreat
            ? `${rejected.length} file ditolak karena format tidak aman.`
            : `${rejected.length} file tidak memenuhi ketentuan upload.`,
          "error"
        );
      }

      if (addedCount > 0) {
        showToast(`${addedCount} lampiran ditambahkan`, "success");
      }
    }

    if (zoneEl && inputEl) {
      zoneEl.addEventListener("click", (event) => {
        if (event.target === inputEl || isScanning) return;
        inputEl.click();
      });

      zoneEl.addEventListener("keydown", (event) => {
        if ((event.key === "Enter" || event.key === " ") && !isScanning) {
          event.preventDefault();
          inputEl.click();
        }
      });

      inputEl.addEventListener("change", () => {
        if (inputEl.files && inputEl.files.length > 0) {
          handleFiles(inputEl.files);
        }
      });

      ["dragenter", "dragover"].forEach((evtName) => {
        zoneEl.addEventListener(evtName, (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!isScanning) zoneEl.classList.add("is-dragover");
        });
      });

      ["dragleave", "dragend"].forEach((evtName) => {
        zoneEl.addEventListener(evtName, (event) => {
          event.preventDefault();
          event.stopPropagation();
          zoneEl.classList.remove("is-dragover");
        });
      });

      zoneEl.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        zoneEl.classList.remove("is-dragover");
        if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length > 0) {
          handleFiles(event.dataTransfer.files);
        }
      });
    }

    renderList();

    return {
      clear,
      clearAlerts,
      removeById,
      renderList,
      handleFiles
    };
  }

  const complaintUploader = createUploadController({
    scope: "pending-complaint",
    zoneEl: complaintUploadZone,
    inputEl: inpComplaintFiles,
    counterEl: complaintAttachCounter,
    alertsEl: complaintUploadAlerts,
    listEl: complaintUploadList,
    getItems: () => pendingComplaintFiles,
    setItems: (items) => {
      pendingComplaintFiles = items;
    }
  });

  const sanggahUploader = createUploadController({
    scope: "pending-sanggah",
    zoneEl: sanggahUploadZone,
    inputEl: inpSanggahFiles,
    counterEl: sanggahAttachCounter,
    alertsEl: sanggahUploadAlerts,
    listEl: sanggahUploadList,
    getItems: () => pendingSanggahFiles,
    setItems: (items) => {
      pendingSanggahFiles = items;
    }
  });

  function findAttachmentEntry(attachmentId, scope = "") {
    if (scope === "pending-complaint") {
      const hit = pendingComplaintFiles.find((e) => e.meta.id === attachmentId);
      if (hit) return { meta: hit.meta, blob: hit.blob };
    }
    if (scope === "pending-sanggah") {
      const hit = pendingSanggahFiles.find((e) => e.meta.id === attachmentId);
      if (hit) return { meta: hit.meta, blob: hit.blob };
    }
    for (let i = 0; i < pendingComplaintFiles.length; i += 1) {
      if (pendingComplaintFiles[i].meta.id === attachmentId) {
        return { meta: pendingComplaintFiles[i].meta, blob: pendingComplaintFiles[i].blob };
      }
    }
    for (let i = 0; i < pendingSanggahFiles.length; i += 1) {
      if (pendingSanggahFiles[i].meta.id === attachmentId) {
        return { meta: pendingSanggahFiles[i].meta, blob: pendingSanggahFiles[i].blob };
      }
    }
    for (let i = 0; i < complaints.length; i += 1) {
      const all = getAllTicketAttachments(complaints[i]);
      const found = all.find((a) => a.id === attachmentId);
      if (found) return { meta: found, blob: null };
    }
    return null;
  }

  function revokeDrawerObjectUrls() {
    drawerObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    drawerObjectUrls = [];
  }

  async function hydrateDrawerThumbnails(containerEl, attachmentsList) {
    if (!containerEl || !Attachments || !Array.isArray(attachmentsList)) return;
    const expectedTicketId = activeDrawerTicketId;
    for (let i = 0; i < attachmentsList.length; i += 1) {
      const att = attachmentsList[i];
      if (!att || att.category !== "image") continue;
      const blob = await Attachments.getBlob(att.id, att.storagePath || "");
      if (!blob || activeDrawerTicketId !== expectedTicketId) continue;
      const imgEl = containerEl.querySelector(`img[data-thumb-id="${att.id}"]`);
      const fallbackEl = containerEl.querySelector(`[data-thumb-fallback="${att.id}"]`);
      if (imgEl) {
        const url = URL.createObjectURL(blob);
        drawerObjectUrls.push(url);
        imgEl.src = url;
        imgEl.hidden = false;
        if (fallbackEl) fallbackEl.hidden = true;
      }
    }
  }

  function closeAttachmentPreview() {
    if (activePreviewObjectUrl) {
      URL.revokeObjectURL(activePreviewObjectUrl);
      activePreviewObjectUrl = null;
    }
    activePreviewContext = null;
    if (modalAttachmentPreview) modalAttachmentPreview.hidden = true;
    if (previewStage) previewStage.innerHTML = "";
    syncBodyScrollLock();
  }

  async function openAttachmentPreview(attachmentId, scope = "") {
    if (!modalAttachmentPreview || !Attachments) return;
    const found = findAttachmentEntry(attachmentId, scope);
    if (!found) {
      showToast("Data lampiran tidak ditemukan.", "error");
      return;
    }

    if (activePreviewObjectUrl) {
      URL.revokeObjectURL(activePreviewObjectUrl);
      activePreviewObjectUrl = null;
    }

    const { meta } = found;
    const blob = found.blob || (await Attachments.getBlob(meta.id, meta.storagePath || ""));
    activePreviewContext = { meta, blob };

    if (previewFileName) previewFileName.textContent = meta.originalName || "Lampiran";
    if (previewFileExt) previewFileExt.textContent = String(meta.label || meta.ext || "FILE").toUpperCase();

    if (previewStage) {
      if (meta.category === "image" && blob) {
        activePreviewObjectUrl = URL.createObjectURL(blob);
        previewStage.innerHTML = `<img src="${Data.escapeHtml(activePreviewObjectUrl)}" alt="${Data.escapeHtml(meta.originalName)}" />`;
      } else if (meta.category === "image") {
        previewStage.innerHTML = `
          <div class="preview-doc-stage">
            <div class="preview-doc-icon">${Data.escapeHtml(String(meta.label || "IMG").toUpperCase())}</div>
            <p class="preview-doc-note">Data biner gambar tidak ditemukan di penyimpanan server lokal.</p>
          </div>
        `;
      } else {
        const docClass = meta.ext === "pdf" ? "is-pdf" : meta.ext === "docx" ? "is-docx" : "";
        previewStage.innerHTML = `
          <div class="preview-doc-stage">
            <div class="preview-doc-icon ${docClass}">${Data.escapeHtml(String(meta.label || meta.ext || "DOC").toUpperCase())}</div>
            <div class="cell-primary">${Data.escapeHtml(meta.originalName)}</div>
            <p class="preview-doc-note">
              Demi keamanan, dokumen tidak dieksekusi langsung di dalam halaman browser. Klik <strong>Unduh File</strong> di bawah untuk membuka secara lokal.
            </p>
          </div>
        `;
      }
    }

    if (previewMeta) {
      const sizeText = Attachments.formatFileSize(meta.size);
      const dimRow =
        meta.width && meta.height
          ? `
            <div class="preview-meta-item">
              <span class="preview-meta-label">Dimensi</span>
              <span class="preview-meta-value">${meta.width} × ${meta.height} px</span>
            </div>
          `
          : "";
      previewMeta.innerHTML = `
        <div class="preview-meta-item">
          <span class="preview-meta-label">Nama File</span>
          <span class="preview-meta-value">${Data.escapeHtml(meta.originalName)}</span>
        </div>
        <div class="preview-meta-item">
          <span class="preview-meta-label">Ukuran &amp; Format</span>
          <span class="preview-meta-value">${Data.escapeHtml(sizeText)} · ${Data.escapeHtml(String(meta.label || meta.ext || "-").toUpperCase())}</span>
        </div>
        ${dimRow}
        <div class="preview-meta-item">
          <span class="preview-meta-label">Waktu Unggah</span>
          <span class="preview-meta-value">${Data.escapeHtml(meta.uploadedAt || "-")}</span>
        </div>
      `;
    }

    if (btnPreviewDownload) {
      btnPreviewDownload.disabled = !blob;
    }

    modalAttachmentPreview.hidden = false;
    syncBodyScrollLock();
  }

  function formatActorRoleLabel(actor, role) {
    const cleanActor = String(actor || "").trim();
    const cleanRole = String(role || "").trim();
    if (!cleanActor) return cleanRole || "-";
    if (!cleanRole || cleanActor.toLowerCase() === cleanRole.toLowerCase()) {
      return cleanActor;
    }
    return `${cleanActor} (${cleanRole})`;
  }

  function getActiveUser() {
    const meta = Data.ROLE_META[currentRole] || Data.ROLE_META.petugas;
    const matched = users.find((u) => u.role === currentRole);
    return {
      id: session.accountId || (matched ? matched.id : 0),
      name: currentUserDisplayName,
      roleLabel: meta.badge,
      role: currentRole,
      active: matched ? Boolean(matched.active) : true
    };
  }

  function canCurrentRoleProcess(complaint) {
    if (!isOfficerRole(currentRole) || complaint.status === "Selesai") return false;
    const meta = Data.ROLE_META[currentRole];
    return Boolean(meta && complaint.posisiSaatIni === meta.handlerTitle);
  }

  function canCurrentRoleDeleteTicket() {
    return currentRole === "admin";
  }

  function canCurrentRoleManageCitizens() {
    return currentRole === "admin";
  }

  function canCurrentRoleViewCitizens() {
    return Boolean(Data.ROLE_META[currentRole]);
  }

  function canCurrentRoleManageNotifications() {
    return currentRole === "admin" || isOfficerRole(currentRole);
  }

  function getNotificationUnitLabel(unitKey) {
    const meta = Data.getNotificationUnitMeta ? Data.getNotificationUnitMeta(unitKey) : null;
    if (meta) return meta.label;
    const roleMeta = Data.ROLE_META[unitKey];
    return roleMeta ? roleMeta.badge : String(unitKey || "-");
  }

  function getVisibleNotificationEmails() {
    if (currentRole === "admin") return unitNotificationEmails;
    if (isOfficerRole(currentRole)) {
      return unitNotificationEmails.filter((item) => item.unitRole === currentRole);
    }
    return [];
  }

  function triggerUnitTicketEmailNotification({ ticketId, eventType = "new_ticket", actionNote = "" }) {
    if (!ticketId || typeof Data.sendTicketNotificationEmail !== "function") return;
    Data.sendTicketNotificationEmail({ ticketId, eventType, actionNote })
      .then((res) => {
        if (!res) return;
        if (res.ok && Number(res.sentCount) > 0) {
          showToast(
            `Notifikasi email dikirim ke ${res.sentCount} penerima unit ${res.unitLabel || ""}`.trim(),
            "info"
          );
        } else if (res.reason === "email_not_configured") {
          console.info(
            `[notify-email] Email pengirim server belum dikonfigurasi (${res.recipientCount || 0} penerima di unit ${res.unitLabel || "-"}).`
          );
        } else if (res.reason === "delivery_failed") {
          console.error("[notify-email] Pengiriman email gagal:", res.message);
          showToast(
            `Tiket tersimpan, namun notifikasi email ke unit ${res.unitLabel || "tujuan"} gagal dikirim.`,
            "error"
          );
        }
      })
      .catch((err) => {
        console.error("[notify-email] Unexpected error:", err);
      });
  }

  function getComplaintsByNik(nik) {
    const normalized = Data.normalizeNik(nik);
    if (normalized.length !== 16) return [];
    return complaints.filter((c) => Data.normalizeNik(c.nik) === normalized);
  }

  function getAssignedComplaints() {
    const meta = Data.ROLE_META[currentRole];
    if (!meta || !isOfficerRole(currentRole)) return complaints;
    return complaints.filter((c) => c.posisiSaatIni === meta.handlerTitle);
  }

  function getStatusBadgeHtml(status) {
    if (status === "Selesai") {
      return `<span class="status-badge is-done">Selesai</span>`;
    }
    if (status === "Disanggah") {
      return `<span class="status-badge is-disputed">Disanggah</span>`;
    }
    return `<span class="status-badge is-process">Dalam Proses</span>`;
  }

  function showToast(message, type = "info") {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type === "success" ? "is-success" : type === "error" ? "is-error" : ""}`;
    toast.setAttribute("role", "status");
    toast.textContent = message;
    toastContainer.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("is-visible"));

    setTimeout(() => {
      toast.classList.remove("is-visible");
      setTimeout(() => toast.remove(), 240);
    }, 3200);
  }

  function getLocalDateTimeInputValue(dateObj) {
    const now = dateObj || new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    return `${y}-${m}-${d}T${hh}:${mm}`;
  }

  function setInitialWaktuLapor() {
    if (!inpWaktuLapor) return;
    inpWaktuLapor.value = getLocalDateTimeInputValue();
  }

  function generateTicketId() {
    const year = new Date().getFullYear();
    let maxSeq = 0;
    complaints.forEach((c) => {
      const match = String(c.id || "").match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxSeq) maxSeq = num;
      }
    });
    return `TK-${year}-${String(maxSeq + 1).padStart(3, "0")}`;
  }

  // ==========================================================================
  // Sidebar, Navigation & Topbar
  // ==========================================================================
  function syncBodyScrollLock() {
    const isSidebarOpen = Boolean(sidebar && sidebar.classList.contains("is-open"));
    const anyOverlayOpen =
      isSidebarOpen ||
      Boolean(drawerDetail && !drawerDetail.hidden) ||
      Boolean(modalProcess && !modalProcess.hidden) ||
      Boolean(modalUser && !modalUser.hidden) ||
      Boolean(modalSanggah && !modalSanggah.hidden) ||
      Boolean(modalAttachmentPreview && !modalAttachmentPreview.hidden) ||
      Boolean(modalDeleteTicket && !modalDeleteTicket.hidden) ||
      Boolean(modalCitizenDetail && !modalCitizenDetail.hidden) ||
      Boolean(modalDeleteCitizen && !modalDeleteCitizen.hidden) ||
      Boolean(modalDeleteNotifyEmail && !modalDeleteNotifyEmail.hidden) ||
      Boolean(modalDeviceDetail && !modalDeviceDetail.hidden) ||
      Boolean(modalDeleteDevice && !modalDeleteDevice.hidden) ||
      Boolean(modalEditAccount && !modalEditAccount.hidden) ||
      Boolean(modalDeleteAccount && !modalDeleteAccount.hidden);
    document.body.classList.toggle("is-scroll-locked", anyOverlayOpen);
    if (btnMobileMenu) {
      btnMobileMenu.setAttribute("aria-expanded", String(isSidebarOpen));
    }
  }

  function openMobileSidebar() {
    sidebar.classList.add("is-open");
    sidebarBackdrop.hidden = false;
    syncBodyScrollLock();
  }

  function closeMobileSidebar() {
    sidebar.classList.remove("is-open");
    sidebarBackdrop.hidden = true;
    syncBodyScrollLock();
  }

  if (typeof window.matchMedia === "function") {
    const desktopMediaQuery = window.matchMedia("(min-width: 861px)");
    const handleViewportChange = (ev) => {
      if (ev.matches && sidebar && sidebar.classList.contains("is-open")) {
        closeMobileSidebar();
      }
    };
    if (typeof desktopMediaQuery.addEventListener === "function") {
      desktopMediaQuery.addEventListener("change", handleViewportChange);
    } else if (typeof desktopMediaQuery.addListener === "function") {
      desktopMediaQuery.addListener(handleViewportChange);
    }
  }

  function navigateTo(page) {
    if (page === "create" && currentRole !== "petugas") {
      page = "complaints";
    }
    if ((page === "users" || page === "devices") && currentRole !== "admin") {
      page = "overview";
    }
    if (page === "citizens" && !canCurrentRoleViewCitizens()) {
      page = "overview";
    }
    if (page === "notifications" && !canCurrentRoleManageNotifications()) {
      page = "overview";
    }
    currentPage = page;
    closeMobileSidebar();
    if (
      window.PortalDeviceTracker &&
      typeof window.PortalDeviceTracker.setPage === "function"
    ) {
      window.PortalDeviceTracker.setPage(currentPage);
    }
    if (currentPage === "notifications") {
      loadEmailServiceStatus({ silent: true });
    } else if (currentPage === "presence") {
      if (Date.now() - accountStatusLastLoadedAt > 4000) {
        loadAccountStatus({ silent: true });
      }
    } else if (currentPage === "users" && currentRole === "admin") {
      if (Date.now() - accountsLastLoadedAt > 5000) {
        loadPersonnelAccounts({ silent: true });
      }
    } else if (currentPage === "devices" && currentRole === "admin") {
      if (Date.now() - devicesLastLoadedAt > 5000) {
        loadDeviceActivities({ silent: true });
      }
    }
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderSidebarAndTopbar() {
    const activeUser = getActiveUser();
    const meta = Data.ROLE_META[currentRole] || Data.ROLE_META.petugas;
    const isOfficer = isOfficerRole(currentRole);

    // Visibility of role-specific nav items
    navCreate.hidden = currentRole !== "petugas";
    navUsers.hidden = currentRole !== "admin";
    if (navCitizens) navCitizens.hidden = !canCurrentRoleViewCitizens();
    if (navNotifications) navNotifications.hidden = !canCurrentRoleManageNotifications();
    if (navDevices) navDevices.hidden = currentRole !== "admin";

    // Nav label & badge
    const unreadSummary = getUnreadSummaryForCurrentRole();
    navComplaintsLabel.textContent = isOfficer ? "Tiket Masuk" : "Daftar Pengaduan";
    const pendingForBadge = isOfficer
      ? getAssignedComplaints().filter(isComplaintActive).length
      : complaints.filter(isComplaintActive).length;
    navBadgeComplaints.textContent = String(pendingForBadge);
    navBadgeUsers.textContent = String(personnelAccounts.length);
    if (navBadgeCitizens) navBadgeCitizens.textContent = String(citizens.length);
    if (navBadgeNotifications) {
      const activeNotifyCount = getVisibleNotificationEmails().filter((item) => item.active).length;
      navBadgeNotifications.textContent = String(activeNotifyCount);
    }
    if (navBadgePresence) {
      const onlineAccountsCount = Number(accountStatusSummary.online || 0);
      navBadgePresence.textContent = String(onlineAccountsCount);
      navBadgePresence.classList.toggle("has-live", onlineAccountsCount > 0);
    }
    if (navBadgeDevices) {
      const nowMs = Date.now();
      const onlineDevicesCount = deviceActivities.filter((d) => isDeviceOnline(d, nowMs)).length;
      navBadgeDevices.textContent = String(onlineDevicesCount);
      navBadgeDevices.classList.toggle("has-live", onlineDevicesCount > 0);
    }

    if (navBadgeUnread) {
      navBadgeUnread.textContent = String(unreadSummary.primaryUnread);
      navBadgeUnread.classList.toggle("has-unread", unreadSummary.primaryUnread > 0);
    }
    if (navUnread) {
      navUnread.classList.toggle("has-unread", unreadSummary.primaryUnread > 0);
    }

    const isUnreadViewActive = currentPage === "complaints" && complaintStatusFilter === "unread";

    // Active nav highlight
    [
      [navOverview, currentPage === "overview"],
      [navStatistics, currentPage === "statistics"],
      [navComplaints, currentPage === "complaints" && !isUnreadViewActive],
      [navCreate, currentPage === "create"],
      [navPresence, currentPage === "presence"],
      [navUsers, currentPage === "users"],
      [navCitizens, currentPage === "citizens"],
      [navNotifications, currentPage === "notifications"],
      [navDevices, currentPage === "devices"],
      [navUnread, isUnreadViewActive]
    ].forEach(([el, active]) => {
      if (!el) return;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-current", active ? "page" : "false");
    });

    // Active role strip in sidebar footer
    if (sidebarRoleName) {
      sidebarRoleName.textContent = currentUserDisplayName;
    }
    if (sidebarRoleCaption) {
      sidebarRoleCaption.textContent = currentRole === "admin" ? "Peran aktif" : meta.badge;
    }

    // Topbar title & subtitle
    const pageCopy = {
      overview: {
        title: "Ringkasan",
        subtitle: meta.subtext
      },
      statistics: {
        title: "Statistik Pengaduan",
        subtitle: "Analisis keluhan paling sering, tren mingguan dan bulanan, serta kinerja unit penangan"
      },
      complaints: isUnreadViewActive
        ? {
            title: isOfficer ? `Belum Dibuka (${meta.handlerTitle})` : "Belum Dibuka",
            subtitle: isOfficer
              ? "Tiket di unit Anda yang belum pernah dibuka"
              : "Tiket aktif yang belum dibuka oleh unit penangan"
          }
        : {
            title: isOfficer ? `Tiket Masuk (${meta.handlerTitle})` : "Daftar Pengaduan",
            subtitle: isOfficer
              ? "Kelola tiket yang ditugaskan ke unit Anda"
              : "Daftar seluruh laporan pengaduan masyarakat"
          },
      create: {
        title: "Buat Pengaduan",
        subtitle: "Catat laporan masyarakat dari loket"
      },
      presence: {
        title: "Status Akun",
        subtitle: "Pantau akun yang sedang aktif (login) dan akun yang tidak sedang login"
      },
      users: {
        title: "Kelola Peran & Akun",
        subtitle: "Pengaturan status akses divisi dan daftar akun personel terdaftar"
      },
      citizens: {
        title: "Data Masyarakat",
        subtitle:
          currentRole === "admin"
            ? "Pengecekan data masyarakat, rekam jejak pihak yang pernah ditemui (selain Kabid), dan pengelolaan data"
            : "Pencarian data masyarakat beserta rekam jejak siapa saja pihak yang pernah berurusan selain Kabid"
      },
      notifications: {
        title: "Notifikasi Email",
        subtitle:
          currentRole === "admin"
            ? "Kelola email penerima notifikasi tiket untuk setiap unit (1 email untuk 1 unit)"
            : `Daftarkan email untuk menerima notifikasi tiket masuk ke unit ${meta.handlerTitle}`
      },
      devices: {
        title: "Aktivitas Perangkat",
        subtitle: "Pantau perangkat yang sedang aktif dan riwayat kunjungan terbaru di website"
      }
    };

    const copy = pageCopy[currentPage] || pageCopy.overview;
    topbarTitle.textContent = copy.title;
    topbarSubtitle.textContent = copy.subtitle;

    // Contextual Topbar CTA
    if (currentRole === "petugas" && currentPage !== "create") {
      topbarCtaBtn.hidden = false;
      if (topbarCtaIcon) topbarCtaIcon.style.display = "";
      topbarCtaLabel.textContent = "Buat Pengaduan";
    } else if (currentRole === "admin" && currentPage === "overview") {
      topbarCtaBtn.hidden = false;
      if (topbarCtaIcon) topbarCtaIcon.style.display = "none";
      topbarCtaLabel.textContent = "Data Masyarakat";
    } else if (isOfficer && currentPage === "overview") {
      topbarCtaBtn.hidden = false;
      if (topbarCtaIcon) topbarCtaIcon.style.display = "none";
      topbarCtaLabel.textContent = pendingForBadge > 0 ? `Tugas Saya (${pendingForBadge})` : "Tiket Masuk";
    } else {
      topbarCtaBtn.hidden = true;
    }

    // Show active page section
    pageOverview.hidden = currentPage !== "overview";
    if (pageStatistics) pageStatistics.hidden = currentPage !== "statistics";
    pageComplaints.hidden = currentPage !== "complaints";
    pageCreate.hidden = currentPage !== "create";
    if (pagePresence) pagePresence.hidden = currentPage !== "presence";
    pageUsers.hidden = currentPage !== "users";
    if (pageCitizens) pageCitizens.hidden = currentPage !== "citizens";
    if (pageNotifications) pageNotifications.hidden = currentPage !== "notifications";
    if (pageDevices) pageDevices.hidden = currentPage !== "devices";
  }

  // ==========================================================================
  // Page 1: Overview
  // ==========================================================================
  function renderOverview() {
    const meta = Data.ROLE_META[currentRole] || Data.ROLE_META.petugas;
    const isOfficer = isOfficerRole(currentRole);

    const total = complaints.length;
    const { totalUnread, assignedUnread } = getUnreadSummaryForCurrentRole();
    const inProcess = complaints.filter((c) => c.status === "Proses").length;
    const disputed = complaints.filter((c) => c.status === "Disanggah").length;
    const done = complaints.filter((c) => c.status === "Selesai").length;
    const escalated = complaints.filter(isComplaintEscalated).length;

    statTotalEl.textContent = String(total);
    if (statUnreadEl) statUnreadEl.textContent = String(totalUnread);
    if (metricCardUnread) {
      metricCardUnread.classList.toggle("is-unread-highlight", totalUnread > 0);
    }
    if (statUnreadCaption) {
      if (isOfficer && totalUnread > 0) {
        statUnreadCaption.textContent =
          assignedUnread > 0 ? `${assignedUnread} di unit Anda` : "0 di unit Anda";
      } else {
        statUnreadCaption.textContent = "";
      }
    }
    statProcessEl.textContent = String(inProcess);
    if (statDisputedEl) statDisputedEl.textContent = String(disputed);
    statDoneEl.textContent = String(done);
    statEscalatedEl.textContent = String(escalated);

    // Recent / Priority Tickets List (prioritize unopened tickets on top)
    const listSource = sortUnopenedFirst(isOfficer ? getAssignedComplaints() : complaints);
    recentListTitle.textContent = isOfficer ? `Ditugaskan ke ${meta.handlerTitle}` : "Pengaduan Terbaru";
    recentListSubtitle.textContent = isOfficer
      ? `${listSource.length} tiket di unit Anda`
      : `${complaints.length} tiket tercatat`;

    const previewItems = listSource.slice(0, 6);
    if (previewItems.length === 0) {
      recentComplaintsList.innerHTML = `
        <div class="empty-card">
          <div class="empty-card-title">${isOfficer ? "Belum ada tiket di unit Anda" : "Belum ada pengaduan"}</div>
          <div class="empty-card-desc">${
            isOfficer
              ? "Tiket yang diarahkan atau dieskalasi ke unit Anda akan muncul di sini."
              : "Catat laporan masyarakat melalui menu Buat Pengaduan."
          }</div>
        </div>
      `;
    } else {
      recentComplaintsList.innerHTML = previewItems
        .map((item) => {
          const unread = isComplaintUnopened(item);
          return `
            <button type="button" class="recent-item ${unread ? "is-unread" : ""}" data-action="detail" data-ticket="${Data.escapeHtml(item.id)}">
              <div class="recent-item-top">
                <div class="recent-item-left">
                  <span class="ticket-code">${Data.escapeHtml(item.id)}</span>
                  ${getUnreadPillHtml(item)}
                  ${getCategoryChipHtml(item)}
                  ${getSanggahPillHtml(item)}
                  ${getContactsPillHtml(item)}
                  ${getAttachPillHtml(item)}
                  <span class="cell-primary">${Data.escapeHtml(item.pelapor)}</span>
                </div>
                ${getStatusBadgeHtml(item.status)}
              </div>
              <div class="recent-item-detail">${Data.escapeHtml(item.detail)}</div>
              <div class="recent-item-foot">
                <span>${Data.escapeHtml(item.posisiSaatIni)}</span>
                <span>${Data.escapeHtml(item.waktuLapor || item.createdAt)}</span>
              </div>
            </button>
          `;
        })
        .join("");
    }

    // Render Compact Top-Trends Strip (Minggu Ini & Bulan Ini) on Overview
    if (overviewTopTrends && window.PortalStatistics && Array.isArray(Data.TICKET_CATEGORIES)) {
      const weekStats = window.PortalStatistics.computeStatistics(
        complaints,
        Data.TICKET_CATEGORIES,
        { periodKey: "week" }
      );
      const monthStats = window.PortalStatistics.computeStatistics(
        complaints,
        Data.TICKET_CATEGORIES,
        { periodKey: "month" }
      );

      const renderTopCard = (periodKey, caption, statsObj) => {
        if (!statsObj || statsObj.total === 0 || statsObj.topCategories.length === 0) {
          return `
            <button type="button" class="overview-trend-item" data-open-stats-period="${periodKey}">
              <span class="overview-trend-period">${caption}</span>
              <span class="overview-trend-label">Belum ada keluhan</span>
              <span class="overview-trend-meta">0 pengaduan tercatat</span>
            </button>
          `;
        }
        const topNames =
          statsObj.topCategories.length === 1
            ? statsObj.topCategories[0].shortLabel
            : `${statsObj.topCategories[0].shortLabel} (+${statsObj.topCategories.length - 1} seri)`;
        const shareStr = window.PortalStatistics.formatPercent(
          statsObj.maxCategoryCount,
          statsObj.total
        );
        const metaLine =
          statsObj.topCategories.length === 1
            ? `${statsObj.maxCategoryCount} dari ${statsObj.total} tiket (${shareStr})`
            : `Masing-masing ${statsObj.maxCategoryCount} tiket dari ${statsObj.total}`;
        return `
          <button type="button" class="overview-trend-item" data-open-stats-period="${periodKey}">
            <span class="overview-trend-period">${caption}</span>
            <span class="overview-trend-label" title="${Data.escapeHtml(topNames)}">${Data.escapeHtml(topNames)}</span>
            <span class="overview-trend-meta">${Data.escapeHtml(metaLine)}</span>
          </button>
        `;
      };

      overviewTopTrends.innerHTML =
        renderTopCard("week", "Terbanyak Minggu Ini", weekStats) +
        renderTopCard("month", "Terbanyak Bulan Ini", monthStats);
    }

    // Render Compact Category Breakdown List
    if (overviewCategoryBreakdown && Array.isArray(Data.TICKET_CATEGORIES)) {
      overviewCategoryBreakdown.innerHTML = Data.TICKET_CATEGORIES.map((cat) => {
        const matched = complaints.filter((c) => getComplaintCategoryMeta(c).key === cat.key);
        const totalCat = matched.length;
        const activeCat = matched.filter(isComplaintActive).length;
        const metaText =
          activeCat > 0 ? `${cat.group} · ${activeCat} aktif` : cat.group;

        return `
          <button
            type="button"
            class="category-row-btn ${totalCat > 0 ? "has-tickets" : ""}"
            data-action="filter-category"
            data-category-key="${Data.escapeHtml(cat.key)}"
          >
            <span class="category-row-info">
              <span class="category-row-name">${Data.escapeHtml(cat.shortLabel)}</span>
              <span class="category-row-meta">${Data.escapeHtml(metaText)}</span>
            </span>
            <span class="category-row-count">${totalCat}</span>
          </button>
        `;
      }).join("");
    }
  }

  // ==========================================================================
  // Page 1B: Statistics & Complaint Analytics
  // ==========================================================================
  function applyDeltaBadge(el, text, variant) {
    if (!el) return;
    el.textContent = text || "";
    el.className = "stats-delta-badge";
    if (variant) {
      el.classList.add(`is-${variant}`);
    }
  }

  function renderStatisticsPage() {
    if (!window.PortalStatistics || !Array.isArray(Data.TICKET_CATEGORIES)) return;

    const Stats = window.PortalStatistics;
    if (statsMonthPicker && !statsMonthPicker.value) {
      statsMonthPicker.value = Stats.toMonthKey(new Date());
    }

    const stats = Stats.computeStatistics(complaints, Data.TICKET_CATEGORIES, {
      periodKey: statsPeriod,
      monthValue: statsCustomMonth
    });
    latestStatsResult = stats;

    // Sync active period buttons
    if (statsPeriodControl) {
      statsPeriodControl.querySelectorAll("[data-stats-period]").forEach((btn) => {
        const active = btn.dataset.statsPeriod === statsPeriod;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }

    if (statsPeriodRange) {
      statsPeriodRange.textContent = `Periode: ${stats.bounds.label} (${stats.bounds.rangeLabel})`;
    }
    if (statsPeriodCompare) {
      statsPeriodCompare.textContent = stats.bounds.compareLabel;
    }

    // KPI 1: Total Pengaduan
    if (statsKpiTotal) statsKpiTotal.textContent = String(stats.total);
    applyDeltaBadge(
      statsKpiTotalDelta,
      stats.totalDelta.text,
      stats.totalDelta.variant === "neutral" ? "" : stats.totalDelta.variant
    );
    if (statsKpiTotalSub) {
      const avgText = stats.series.avgPerBucket.toFixed(1).replace(".", ",");
      statsKpiTotalSub.textContent = `${stats.uniqueNiks} pelapor unik (NIK) · rata-rata ${avgText} tiket/${stats.series.bucketUnitLabel}`;
    }

    // KPI 2: Keluhan Paling Sering
    if (stats.topCategories.length === 0) {
      if (statsKpiTopName) statsKpiTopName.textContent = "Belum ada data";
      applyDeltaBadge(statsKpiTopShare, "", "");
      if (statsKpiTopSub) {
        statsKpiTopSub.textContent = "Belum ada keluhan masuk pada periode ini";
      }
    } else if (stats.topCategories.length === 1) {
      const top = stats.topCategories[0];
      if (statsKpiTopName) statsKpiTopName.textContent = top.shortLabel;
      applyDeltaBadge(statsKpiTopShare, top.shareLabel, "info");
      if (statsKpiTopSub) {
        statsKpiTopSub.textContent = `${top.count} dari ${stats.total} tiket · ${top.group}`;
      }
    } else {
      const names = stats.topCategories.slice(0, 2).map((c) => c.shortLabel).join(", ");
      const extra =
        stats.topCategories.length > 2 ? ` (+${stats.topCategories.length - 2} lainnya)` : "";
      if (statsKpiTopName) statsKpiTopName.textContent = `${names}${extra}`;
      applyDeltaBadge(statsKpiTopShare, `${stats.topCategories.length} seri`, "info");
      if (statsKpiTopSub) {
        statsKpiTopSub.textContent = `Posisi teratas seri · masing-masing ${stats.maxCategoryCount} tiket (${Stats.formatPercent(stats.maxCategoryCount, stats.total)})`;
      }
    }

    // KPI 3: Tingkat Penyelesaian
    if (statsKpiRate) statsKpiRate.textContent = stats.completionRateLabel;
    if (stats.rateDeltaPoints !== null && Number.isFinite(stats.rateDeltaPoints)) {
      const roundedPts = Math.round(stats.rateDeltaPoints);
      if (roundedPts > 0) {
        applyDeltaBadge(statsKpiRateDelta, `+${roundedPts} poin`, "positive");
      } else if (roundedPts < 0) {
        applyDeltaBadge(statsKpiRateDelta, `${roundedPts} poin`, "up");
      } else {
        applyDeltaBadge(statsKpiRateDelta, "Tetap", "");
      }
    } else {
      applyDeltaBadge(statsKpiRateDelta, "", "");
    }
    if (statsKpiRateSub) {
      statsKpiRateSub.textContent = `${stats.doneCount} selesai · ${stats.processCount} proses · ${stats.disputedCount} disanggah`;
    }

    // KPI 4: Rata-rata Waktu Penyelesaian & Eskalasi
    if (statsKpiAvgTime) statsKpiAvgTime.textContent = stats.avgResolutionLabel;
    applyDeltaBadge(
      statsKpiEscalationBadge,
      stats.total > 0 ? `Eskalasi ${stats.escalationRateLabel}` : "",
      stats.escalatedCount > 0 ? "warn" : ""
    );
    if (statsKpiAvgTimeSub) {
      if (stats.resolvedWithDurationCount > 0) {
        statsKpiAvgTimeSub.textContent = `Tercepat ${stats.minResolutionLabel} · Terlama ${stats.maxResolutionLabel} (${stats.resolvedWithDurationCount} tiket selesai)`;
      } else {
        statsKpiAvgTimeSub.textContent = `Belum ada tiket selesai terukur · ${stats.escalatedCount} dieskalasi`;
      }
    }

    // Trend SVG Chart
    if (statsTrendTitle) {
      const modeTitle =
        stats.bounds.granularity === "week_day"
          ? "Tren Harian (Senin – Minggu)"
          : stats.bounds.granularity === "day"
            ? `Tren Harian — ${stats.bounds.label}`
            : `Tren Bulanan — ${stats.bounds.label}`;
      statsTrendTitle.textContent = modeTitle;
    }
    if (statsTrendSubtitle) {
      statsTrendSubtitle.textContent = `Distribusi volume pengaduan per ${stats.series.bucketUnitLabel} (${stats.bounds.rangeLabel})`;
    }
    if (statsTrendChart) {
      statsTrendChart.innerHTML = Stats.renderTrendSvg(stats);
    }

    // Category Ranking Table
    if (statsCategorySubtitle) {
      const nonZeroCats = stats.categoryStats.filter((c) => c.count > 0).length;
      statsCategorySubtitle.textContent =
        stats.total > 0
          ? `${nonZeroCats} dari ${stats.categoryStats.length} kategori menerima laporan pada ${stats.bounds.label}. Klik baris kategori untuk menyaring daftar tiket.`
          : `Belum ada pengaduan pada periode ${stats.bounds.label}.`;
    }

    if (statsCategoryTbody) {
      const maxBarBase = Math.max(1, stats.maxCategoryCount);
      statsCategoryTbody.innerHTML = stats.categoryStats
        .map((cat, idx) => {
          const rank = idx + 1;
          const isTop1 = cat.count > 0 && cat.count === stats.maxCategoryCount;
          const isTop2 = !isTop1 && cat.count > 0 && rank <= 3;
          const rankClass = isTop1 ? "is-top-1" : isTop2 ? "is-top-2" : "";
          const doneWidth = cat.count > 0 ? (cat.done / maxBarBase) * 100 : 0;
          const activeWidth = cat.count > 0 ? (cat.active / maxBarBase) * 100 : 0;
          const deltaClass =
            cat.delta.variant === "up"
              ? "is-up"
              : cat.delta.variant === "down"
                ? "is-down"
                : "";
          const deltaHtml = stats.hasCompare
            ? `<span class="stats-delta-badge ${deltaClass}">${Data.escapeHtml(cat.delta.text || "Tetap")}</span>`
            : `<span class="cell-secondary">-</span>`;

          return `
            <tr class="is-clickable ${cat.count === 0 ? "stats-row-muted" : ""}" data-stats-category="${Data.escapeHtml(cat.key)}">
              <td class="col-rank"><span class="stats-rank-pill ${rankClass}">#${rank}</span></td>
              <td>
                <div class="cell-primary">${Data.escapeHtml(cat.label)}</div>
                <div class="cell-secondary">${Data.escapeHtml(cat.group)}</div>
              </td>
              <td class="col-bar">
                <div class="stats-bar-track" title="${Data.escapeHtml(`${cat.done} selesai, ${cat.active} aktif`)}">
                  <div class="stats-bar-fill-done" style="width:${doneWidth.toFixed(1)}%"></div>
                  <div class="stats-bar-fill-active" style="width:${activeWidth.toFixed(1)}%"></div>
                </div>
              </td>
              <td class="cell-right"><strong class="cell-primary">${cat.count}</strong></td>
              <td class="cell-right"><span class="cell-secondary">${Data.escapeHtml(cat.shareLabel)}</span></td>
              <td class="cell-right">${deltaHtml}</td>
              <td class="cell-right">
                <span class="stats-status-trio" title="Proses / Disanggah / Selesai">
                  <span class="trio-p">${cat.process}</span> / <span class="trio-sgg">${cat.disputed}</span> / <span class="trio-sls">${cat.done}</span>
                </span>
              </td>
              <td class="cell-right"><span class="cell-primary">${Data.escapeHtml(cat.completionLabel)}</span></td>
            </tr>
          `;
        })
        .join("");
    }

    // Unit Handler Performance Panel
    if (statsUnitList) {
      const maxUnitBase = Math.max(1, ...stats.unitStats.map((u) => u.count));
      statsUnitList.innerHTML = stats.unitStats
        .map((u) => {
          const donePct = u.count > 0 ? (u.done / maxUnitBase) * 100 : 0;
          const activePct = u.count > 0 ? (u.active / maxUnitBase) * 100 : 0;
          return `
            <div class="stats-unit-row">
              <div class="stats-unit-head">
                <div>
                  <div class="stats-unit-name">${Data.escapeHtml(u.title)}</div>
                  <div class="cell-secondary">${Data.escapeHtml(u.desc)}</div>
                </div>
                <span class="stats-unit-total">${u.count} tiket (${Data.escapeHtml(u.shareLabel)})</span>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill-done" style="width:${donePct.toFixed(1)}%"></div>
                <div class="stats-bar-fill-active" style="width:${activePct.toFixed(1)}%"></div>
              </div>
              <div class="stats-unit-metrics">
                <span>Selesai: <strong>${u.done} (${Data.escapeHtml(u.completionLabel)})</strong></span>
                <span>Proses: <strong>${u.process}</strong></span>
                <span>Disanggah: <strong>${u.disputed}</strong></span>
                <span>Belum dibuka: <strong>${u.unopened}</strong></span>
                <span>Rata-rata selesai: <strong>${Data.escapeHtml(u.avgResolutionLabel)}</strong></span>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // Service Groups + Peak Hours + Sanggahan Reasons Panel
    if (statsGroupAndHours) {
      const maxGroupBase = Math.max(1, ...stats.groupStats.map((g) => g.count));
      const groupsHtml = stats.groupStats
        .map((g) => {
          const doneW = g.count > 0 ? (g.done / maxGroupBase) * 100 : 0;
          const activeW = g.count > 0 ? (g.active / maxGroupBase) * 100 : 0;
          return `
            <div class="stats-group-item">
              <div class="stats-group-head">
                <span class="stats-group-name">${Data.escapeHtml(g.group)}</span>
                <span class="stats-group-val">${g.count} tiket (${Data.escapeHtml(g.shareLabel)})</span>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill-done" style="width:${doneW.toFixed(1)}%"></div>
                <div class="stats-bar-fill-active" style="width:${activeW.toFixed(1)}%"></div>
              </div>
            </div>
          `;
        })
        .join("");

      const slotsHtml = stats.slotCounts
        .map(
          (slot) => `
            <div class="stats-slot-card ${slot.isPeak ? "is-peak" : ""}">
              <span class="stats-slot-label">${Data.escapeHtml(slot.label)}</span>
              <span class="stats-slot-hours">${Data.escapeHtml(slot.hours)}</span>
              <span class="stats-slot-count">${slot.count} tiket <span class="cell-secondary">(${Data.escapeHtml(slot.shareLabel)})</span></span>
            </div>
          `
        )
        .join("");

      const sanggahSectionHtml =
        stats.sanggahReasons.length > 0
          ? `
            <div>
              <div class="stats-sub-heading">Alasan Sanggahan Terbanyak (${stats.sanggahTotalCount} tiket disanggah)</div>
              <div class="stats-sanggah-list">
                ${stats.sanggahReasons
                  .map(
                    (item) => `
                      <div class="stats-sanggah-row">
                        <span>${Data.escapeHtml(item.reason)}</span>
                        <strong>${item.count}×</strong>
                      </div>
                    `
                  )
                  .join("")}
              </div>
            </div>
          `
          : "";

      statsGroupAndHours.innerHTML = `
        <div>
          <div class="stats-sub-heading">Rekap Bidang Layanan Adminduk</div>
          <div class="stats-group-list">${groupsHtml}</div>
        </div>
        <div>
          <div class="stats-sub-heading">Distribusi Waktu Melapor (Kepadatan Loket)</div>
          <div class="stats-slot-grid">${slotsHtml}</div>
        </div>
        ${sanggahSectionHtml}
      `;
    }
  }

  function exportCurrentStatisticsCsv() {
    if (!window.PortalStatistics) return;
    const stats =
      latestStatsResult ||
      window.PortalStatistics.computeStatistics(complaints, Data.TICKET_CATEGORIES, {
        periodKey: statsPeriod,
        monthValue: statsCustomMonth
      });
    const interactionsByTicket = new Map();
    citizenInteractions.forEach((it) => {
      if (!it || !it.complaintId) return;
      if (!interactionsByTicket.has(it.complaintId)) {
        interactionsByTicket.set(it.complaintId, []);
      }
      interactionsByTicket.get(it.complaintId).push(it);
    });
    const csvContent = window.PortalStatistics.buildStatisticsCsv(stats, {
      interactionsByTicket
    });
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    const periodSlug =
      stats.bounds.periodKey === "custom_month" && stats.bounds.monthValue
        ? stats.bounds.monthValue
        : stats.bounds.periodKey;
    link.href = url;
    link.download = `statistik-pengaduan-disdukcapil-${periodSlug}-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Laporan statistik (${stats.bounds.label}) berhasil diekspor ke CSV.`, "success");
  }

  // ==========================================================================
  // Page 2: Complaints Workspace
  // ==========================================================================
  function renderComplaintsPage() {
    const isOfficer = isOfficerRole(currentRole);
    scopeControl.hidden = !isOfficer;

    const assignedList = getAssignedComplaints();
    countScopeAssigned.textContent = String(assignedList.length);
    countScopeAll.textContent = String(complaints.length);

    const baseList = isOfficer && complaintScope === "assigned" ? assignedList : complaints;

    // Update status filter counts based on current scope
    const unreadInBase = baseList.filter(isComplaintUnopened).length;
    countStatusAll.textContent = String(baseList.length);
    if (countStatusUnread) {
      countStatusUnread.textContent = String(unreadInBase);
    }
    if (segBtnUnread) {
      segBtnUnread.classList.toggle("has-unread", unreadInBase > 0);
    }
    countStatusProcess.textContent = String(baseList.filter((c) => c.status === "Proses").length);
    if (countStatusDisputed) {
      countStatusDisputed.textContent = String(baseList.filter((c) => c.status === "Disanggah").length);
    }
    countStatusDone.textContent = String(baseList.filter((c) => c.status === "Selesai").length);
    countStatusEscalated.textContent = String(baseList.filter(isComplaintEscalated).length);

    // Sync active filter buttons
    document.querySelectorAll("[data-scope]").forEach((btn) => {
      const active = btn.dataset.scope === complaintScope;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    document.querySelectorAll("[data-status-filter]").forEach((btn) => {
      const active = btn.dataset.statusFilter === complaintStatusFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
      if (active && currentPage === "complaints" && typeof btn.scrollIntoView === "function") {
        btn.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
      }
    });

    if (filterComplaintCategory) {
      filterComplaintCategory.value = complaintCategoryFilter;
    }

    // Apply status filter + category filter + search
    const q = complaintSearch.trim().toLowerCase();
    const filtered = sortUnopenedFirst(
      baseList.filter((item) => {
        if (complaintStatusFilter === "unread" && !isComplaintUnopened(item)) return false;
        if (complaintStatusFilter === "Proses" && item.status !== "Proses") return false;
        if (complaintStatusFilter === "Disanggah" && item.status !== "Disanggah") return false;
        if (complaintStatusFilter === "Selesai" && item.status !== "Selesai") return false;
        if (complaintStatusFilter === "escalated" && !isComplaintEscalated(item)) return false;

        const catMeta = getComplaintCategoryMeta(item);
        if (complaintCategoryFilter !== "all" && catMeta.key !== complaintCategoryFilter) {
          return false;
        }

        if (q) {
          const sanggahText = getSanggahanList(item)
            .map((s) => `${s.kategori || ""} ${s.alasan || ""}`)
            .join(" ");
          const attachText = getAllTicketAttachments(item)
            .map((a) => a.originalName || "")
            .join(" ");
          const contactsText = getInteractionsByNik(item.nik)
            .map((it) => `${it.staffName} ${it.staffRoleLabel} ${it.unitDetail} ${it.notes}`)
            .join(" ");
          const readText = isComplaintUnopened(item) ? "belum dibuka unread baru" : "sudah dibuka";
          const haystack = [
            item.id,
            item.nik,
            item.pelapor,
            item.kontak,
            catMeta.label,
            catMeta.shortLabel,
            catMeta.group,
            item.tujuanAwal,
            item.posisiSaatIni,
            item.detail,
            sanggahText,
            attachText,
            contactsText,
            readText
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
    );

    if (filtered.length === 0) {
      if (complaintStatusFilter === "unread" && !q && complaintCategoryFilter === "all") {
        const globalUnread = complaints.filter(isComplaintUnopened).length;
        const showOtherUnitsCta = isOfficer && complaintScope === "assigned" && globalUnread > 0;
        tableComplaintsBody.innerHTML = `
          <tr class="is-empty-row">
            <td colspan="6" class="empty-state">
              <div>${
                isOfficer && complaintScope === "assigned"
                  ? "Semua tiket di unit Anda sudah pernah dibuka."
                  : "Semua pengaduan aktif sudah pernah dibuka oleh unit penangan."
              }</div>
              ${
                showOtherUnitsCta
                  ? `<button type="button" class="btn-secondary btn-sm empty-state-action" data-action="show-all-unread">Lihat ${globalUnread} tiket belum dibuka di unit lain</button>`
                  : ""
              }
            </td>
          </tr>
        `;
      } else {
        tableComplaintsBody.innerHTML = `
          <tr class="is-empty-row">
            <td colspan="6" class="empty-state">
              Tidak ada pengaduan yang sesuai dengan filter atau pencarian saat ini.
            </td>
          </tr>
        `;
      }
      return;
    }

    tableComplaintsBody.innerHTML = filtered
      .map((item) => {
        const unread = isComplaintUnopened(item);
        const canProcess = canCurrentRoleProcess(item);
        const canSanggah = canCurrentRoleSanggah(item);
        const canDelete = canCurrentRoleDeleteTicket();
        const processLabel = item.status === "Disanggah" ? "Tanggapi" : "Proses";
        const processBtn = canProcess
          ? `<button type="button" class="btn-primary btn-sm" data-action="process" data-ticket="${Data.escapeHtml(item.id)}">${processLabel}</button>`
          : "";
        const sanggahBtn = canSanggah
          ? `<button type="button" class="btn-danger-outline btn-sm" data-action="sanggah" data-ticket="${Data.escapeHtml(item.id)}">Sanggah</button>`
          : "";
        const deleteBtn = canDelete
          ? `<button type="button" class="btn-danger-outline btn-sm" data-action="delete-ticket" data-ticket="${Data.escapeHtml(item.id)}">Hapus</button>`
          : "";

        return `
          <tr class="is-clickable ${unread ? "is-unread" : ""}" data-row-ticket="${Data.escapeHtml(item.id)}">
            <td class="col-ticket">
              <div class="ticket-code-row">
                <span class="ticket-code">${Data.escapeHtml(item.id)}</span>
                ${getUnreadPillHtml(item)}
                ${getSanggahPillHtml(item)}
                ${getContactsPillHtml(item)}
                ${getAttachPillHtml(item)}
              </div>
              <div class="cell-secondary">${Data.escapeHtml(item.waktuLapor || item.createdAt)}</div>
            </td>
            <td class="col-pelapor">
              <div class="cell-primary">${Data.escapeHtml(item.pelapor)}</div>
              ${item.nik ? `<div class="cell-secondary cell-mono">NIK ${Data.escapeHtml(item.nik)}</div>` : ""}
              ${
                item.kontak
                  ? `<div class="cell-secondary">${Data.escapeHtml(item.kontak)}</div>`
                  : `<div class="cell-secondary cell-muted-note">No. HP tidak dicantumkan</div>`
              }
            </td>
            <td class="col-keluhan">
              <div class="cell-category-wrap">${getCategoryChipHtml(item)}</div>
              <div class="cell-detail" title="${Data.escapeHtml(item.detail)}">${Data.escapeHtml(item.detail)}</div>
            </td>
            <td class="col-penangan" data-label="Penangan"><span class="holder-text">${Data.escapeHtml(item.posisiSaatIni)}</span></td>
            <td class="col-status">${getStatusBadgeHtml(item.status)}</td>
            <td class="cell-right col-actions">
              <div class="action-group">
                ${processBtn}
                ${sanggahBtn}
                <button type="button" class="btn-secondary btn-sm" data-action="detail" data-ticket="${Data.escapeHtml(item.id)}">Detail</button>
                ${deleteBtn}
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // ==========================================================================
  // Page 3B: Account Login Presence Status (All Roles)
  // ==========================================================================
  async function loadAccountStatus({ silent = false } = {}) {
    if (typeof Data.fetchAccountStatus !== "function" || isLoadingAccountStatus) {
      return false;
    }
    isLoadingAccountStatus = true;
    if (btnRefreshPresence && !silent) {
      btnRefreshPresence.disabled = true;
    }
    try {
      const result = await Data.fetchAccountStatus();
      accountStatusList = Array.isArray(result.items) ? result.items : [];
      accountStatusSummary = result.summary || {
        total: accountStatusList.length,
        online: accountStatusList.filter((it) => it.isOnline).length,
        offline: accountStatusList.filter((it) => !it.isOnline).length,
        totalSessions: 0,
        byRole: []
      };
      accountStatusLastLoadedAt = Date.now();
      renderSidebarAndTopbar();
      if (currentPage === "presence") {
        renderPresencePage();
      }
      return true;
    } catch (err) {
      if (
        err &&
        (err.reason === "account_inactive" ||
          err.reason === "role_inactive" ||
          err.status === 401)
      ) {
        Data.clearSession();
        window.location.replace(
          err.status === 401 ? "index.html?auth=required" : "index.html?auth=inactive"
        );
        return false;
      }
      if (!silent) {
        showToast((err && err.message) || "Gagal memuat status akun.", "error");
      }
      return false;
    } finally {
      isLoadingAccountStatus = false;
      if (btnRefreshPresence) {
        btnRefreshPresence.disabled = false;
      }
    }
  }

  function renderPresencePage() {
    if (!tablePresenceListEl) return;

    const nowMs = Date.now();
    const totalCount = accountStatusList.length;
    const onlineCount = accountStatusList.filter((it) => it.isOnline).length;
    const offlineCount = totalCount - onlineCount;
    const totalSessions = accountStatusList.reduce(
      (sum, it) => sum + Number(it.activeSessions || 0),
      0
    );

    if (statPresenceOnlineEl) statPresenceOnlineEl.textContent = String(onlineCount);
    if (statPresenceOfflineEl) statPresenceOfflineEl.textContent = String(offlineCount);
    if (statPresenceTotalEl) statPresenceTotalEl.textContent = String(totalCount);
    if (statPresenceSessionsEl) {
      statPresenceSessionsEl.textContent =
        totalSessions > 0 ? `${totalSessions} sesi login aktif` : "Belum ada sesi aktif";
    }

    const livePresenceKpi = document.querySelector('[data-presence-kpi="online"]');
    if (livePresenceKpi) {
      livePresenceKpi.classList.toggle("has-online", onlineCount > 0);
    }

    if (countPresenceAllEl) countPresenceAllEl.textContent = String(totalCount);
    if (countPresenceOnlineEl) countPresenceOnlineEl.textContent = String(onlineCount);
    if (countPresenceOfflineEl) countPresenceOfflineEl.textContent = String(offlineCount);

    document.querySelectorAll("[data-presence-status]").forEach((btn) => {
      const active = btn.dataset.presenceStatus === presenceStatusFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    if (filterPresenceRoleSelect) {
      filterPresenceRoleSelect.value = presenceRoleFilter;
    }

    if (presenceLastUpdatedEl) {
      presenceLastUpdatedEl.textContent = accountStatusLastLoadedAt
        ? `Diperbarui ${formatDeviceClock(new Date(accountStatusLastLoadedAt), true)}`
        : "";
    }

    // Render division breakdown strip
    if (presenceDivisionGridEl) {
      const roleOrder = ["petugas", "kabid", "sekretaris", "kadin", "admin"];
      const byRoleSource =
        Array.isArray(accountStatusSummary.byRole) && accountStatusSummary.byRole.length > 0
          ? accountStatusSummary.byRole
          : roleOrder.map((rk) => {
              const items = accountStatusList.filter((it) => it.role === rk);
              const on = items.filter((it) => it.isOnline).length;
              return {
                role: rk,
                roleLabel: (Data.ROLE_META[rk] && Data.ROLE_META[rk].badge) || rk,
                total: items.length,
                online: on,
                offline: items.length - on
              };
            });

      presenceDivisionGridEl.innerHTML = byRoleSource
        .map((entry) => {
          const isSelected = presenceRoleFilter === entry.role;
          const hasOnline = entry.online > 0;
          return `
            <button type="button" class="presence-division-card ${isSelected ? "is-selected" : ""} ${hasOnline ? "has-online" : ""}" data-presence-division="${Data.escapeHtml(entry.role)}" aria-pressed="${isSelected ? "true" : "false"}">
              <div class="presence-division-top">
                <span class="presence-division-name">${Data.escapeHtml(entry.roleLabel)}</span>
                ${hasOnline ? '<span class="live-dot-sm" aria-hidden="true"></span>' : '<span class="offline-dot-sm" aria-hidden="true"></span>'}
              </div>
              <div class="presence-division-stat">
                <strong>${entry.online}</strong>
                <span>aktif dari ${entry.total} akun</span>
              </div>
            </button>
          `;
        })
        .join("");
    }

    const q = presenceSearch.trim().toLowerCase();
    const filtered = accountStatusList.filter((item) => {
      if (presenceStatusFilter === "online" && !item.isOnline) return false;
      if (presenceStatusFilter === "offline" && item.isOnline) return false;
      if (presenceRoleFilter !== "all" && item.role !== presenceRoleFilter) return false;
      if (q) {
        const statusKeywords = item.isOnline ? "aktif online login" : "tidak aktif offline";
        const hay = `${item.username} ${item.roleLabel} ${item.role} ${statusKeywords}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (presenceCountSummaryEl) {
      presenceCountSummaryEl.textContent =
        filtered.length === totalCount
          ? `${totalCount} akun (${onlineCount} aktif, ${offlineCount} tidak aktif)`
          : `${filtered.length} dari ${totalCount} akun`;
    }

    if (filtered.length === 0) {
      const msg =
        totalCount === 0
          ? "Belum ada akun yang tercatat di sistem."
          : presenceStatusFilter === "online"
            ? "Tidak ada akun yang sedang login pada filter saat ini."
            : presenceStatusFilter === "offline"
              ? "Semua akun pada filter saat ini sedang aktif login."
              : "Tidak ada akun yang cocok dengan pencarian atau filter.";
      tablePresenceListEl.innerHTML = `<tr class="is-empty-row"><td colspan="4" class="empty-state">${Data.escapeHtml(msg)}</td></tr>`;
      return;
    }

    tablePresenceListEl.innerHTML = filtered
      .map((item) => {
        const selfPill = item.isCurrentUser
          ? `<span class="device-self-pill">Anda</span>`
          : "";
        const disabledNote = !item.divisionEnabled
          ? `<div class="presence-account-note">Akses divisi sedang dinonaktifkan</div>`
          : !item.accountEnabled
            ? `<div class="presence-account-note">Akses akun sedang dinonaktifkan</div>`
            : "";

        const statusBadgeHtml = item.isOnline
          ? `<span class="device-status-pill is-online"><span class="live-dot-sm" aria-hidden="true"></span><span>Sedang Aktif</span></span>`
          : `<span class="device-status-pill is-offline"><span class="offline-dot-sm" aria-hidden="true"></span><span>Tidak Aktif</span></span>`;

        const sessionMetaHtml = item.isOnline
          ? `
              <div class="presence-session-primary">Aktif ${Data.escapeHtml(formatRelativeTimeId(item.lastSeenAt, nowMs))}${
                item.activeSessions > 1 ? ` · ${item.activeSessions} sesi` : ""
              }</div>
              ${
                item.loggedInAt
                  ? `<div class="presence-session-sub">Masuk ${Data.escapeHtml(formatDeviceSmartWhen(item.loggedInAt, nowMs))}</div>`
                  : ""
              }
            `
          : `<span class="cell-secondary cell-muted-note">Sedang tidak login</span>`;

        return `
          <tr>
            <td class="col-presence-name">
              <div class="presence-name-row">
                <span class="cell-primary">${Data.escapeHtml(item.username)}</span>
                ${selfPill}
              </div>
              ${disabledNote}
            </td>
            <td class="col-presence-role" data-label="Divisi">
              <span class="notify-unit-pill">${Data.escapeHtml(item.roleLabel)}</span>
            </td>
            <td class="col-presence-status">${statusBadgeHtml}</td>
            <td class="col-presence-session" data-label="Sesi">${sessionMetaHtml}</td>
          </tr>
        `;
      })
      .join("");
  }

  // ==========================================================================
  // Page 4: Admin Roles & Personnel Accounts
  // ==========================================================================
  function isDivisionActive(roleKey) {
    const row = users.find((u) => u.role === roleKey);
    return row ? Boolean(row.active) : true;
  }

  function getDivisionQuotaInfo(roleKey, excludeAccountId = null) {
    const limits = Data.ROLE_ACCOUNT_LIMITS || { kabid: 3, sekretaris: 1, kadin: 1 };
    const limit = Object.prototype.hasOwnProperty.call(limits, roleKey)
      ? Number(limits[roleKey])
      : null;
    const count = personnelAccounts.filter(
      (a) => a.role === roleKey && (excludeAccountId === null || a.id !== excludeAccountId)
    ).length;
    return {
      count,
      limit,
      isFull: limit !== null && count >= limit
    };
  }

  function syncAdminAccountRoleSelects(editAccount = null) {
    const roleDefs = [
      { value: "petugas", label: "Petugas Loket" },
      { value: "kabid", label: "Kabid" },
      { value: "sekretaris", label: "Sekretaris Dinas" },
      { value: "kadin", label: "Kepala Dinas" }
    ];

    if (inpAccountRole) {
      Array.from(inpAccountRole.options).forEach((opt) => {
        const def = roleDefs.find((d) => d.value === opt.value);
        if (!def) return;
        const info = getDivisionQuotaInfo(def.value);
        if (info.limit !== null) {
          opt.textContent = info.isFull
            ? `${def.label} (${info.count}/${info.limit} · Penuh)`
            : `${def.label} (${info.count}/${info.limit})`;
        } else {
          opt.textContent = `${def.label} (${info.count} akun)`;
        }
      });
    }

    if (inpEditAccountRole && editAccount) {
      Array.from(inpEditAccountRole.options).forEach((opt) => {
        const def = roleDefs.find((d) => d.value === opt.value);
        if (!def) return;
        const isCurrentRole = def.value === editAccount.role;
        const info = getDivisionQuotaInfo(def.value, isCurrentRole ? null : editAccount.id);
        if (info.limit !== null) {
          const fullForMove = !isCurrentRole && info.isFull;
          opt.disabled = fullForMove;
          opt.textContent = fullForMove
            ? `${def.label} (${info.count}/${info.limit} · Penuh)`
            : `${def.label} (${info.count}/${info.limit})`;
        } else {
          opt.disabled = false;
          opt.textContent = def.label;
        }
      });
    }
  }

  async function loadPersonnelAccounts({ silent = false } = {}) {
    if (currentRole !== "admin" || typeof Data.fetchAccounts !== "function" || isRefreshingAccounts) {
      return false;
    }
    isRefreshingAccounts = true;
    if (btnRefreshAccounts) btnRefreshAccounts.disabled = true;
    try {
      const remoteAccounts = await Data.fetchAccounts();
      personnelAccounts = Array.isArray(remoteAccounts) ? remoteAccounts : [];
      accountsLastLoadedAt = Date.now();
      renderSidebarAndTopbar();
      if (currentPage === "users") {
        renderUsersPage();
      }
      if (modalEditAccount && !modalEditAccount.hidden && editAccountId && editAccountId.value) {
        const freshAcc = personnelAccounts.find((a) => a.id === Number(editAccountId.value));
        if (freshAcc) {
          renderEditAccountContext(freshAcc);
        }
      }
      return true;
    } catch (err) {
      if (
        err &&
        (err.reason === "account_inactive" ||
          err.reason === "role_inactive" ||
          err.status === 401)
      ) {
        Data.clearSession();
        window.location.replace(
          err.status === 401 ? "index.html?auth=required" : "index.html?auth=inactive"
        );
        return false;
      }
      if (!silent) {
        showToast((err && err.message) || "Gagal memuat daftar akun personel.", "error");
      }
      return false;
    } finally {
      isRefreshingAccounts = false;
      if (btnRefreshAccounts) btnRefreshAccounts.disabled = false;
    }
  }

  function formatAccountCreatedAt(isoStr) {
    const ms = Date.parse(String(isoStr || ""));
    if (!Number.isFinite(ms)) return "-";
    return new Date(ms).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function renderPersonnelAccountsTable() {
    if (!tableAccountListEl) return;
    const q = accountSearch.trim().toLowerCase();

    const filtered = personnelAccounts.filter((acc) => {
      if (accountRoleFilter !== "all" && acc.role !== accountRoleFilter) return false;
      if (accountStatusFilter === "active" && !acc.active) return false;
      if (accountStatusFilter === "inactive" && acc.active) return false;
      if (accountStatusFilter === "online" && !(acc.activeSessions > 0)) return false;
      if (q) {
        const meta = Data.ROLE_META[acc.role];
        const hay = `${acc.username} ${acc.role} ${meta ? meta.badge : ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (accountsCountSummary) {
      const onlineTotal = personnelAccounts.filter((a) => a.activeSessions > 0).length;
      const baseText =
        filtered.length === personnelAccounts.length
          ? `${personnelAccounts.length} akun`
          : `${filtered.length} dari ${personnelAccounts.length} akun`;
      accountsCountSummary.textContent =
        onlineTotal > 0 ? `${baseText} · ${onlineTotal} sedang login` : baseText;
    }

    if (filtered.length === 0) {
      const msg =
        personnelAccounts.length === 0
          ? "Belum ada akun personel terdaftar. Pegawai dapat mendaftar sendiri di halaman Daftar Akun, atau ditambahkan langsung di atas."
          : "Tidak ada akun personel yang cocok dengan pencarian atau filter.";
      tableAccountListEl.innerHTML = `<tr class="is-empty-row"><td colspan="5" class="empty-state">${Data.escapeHtml(msg)}</td></tr>`;
      return;
    }

    tableAccountListEl.innerHTML = filtered
      .map((acc) => {
        const meta = Data.ROLE_META[acc.role];
        const roleLabel = meta ? meta.badge : acc.role;
        const divisionEnabled = isDivisionActive(acc.role);
        const statusHtml = acc.active
          ? `<span class="status-badge is-done">Aktif</span>`
          : `<span class="status-badge is-inactive">Nonaktif</span>`;
        const sessionPillHtml =
          acc.activeSessions > 0
            ? `<span class="account-session-pill is-online"><span class="live-dot-sm" aria-hidden="true"></span><span>${acc.activeSessions} sesi aktif</span></span>`
            : "";
        const divWarningHtml = !divisionEnabled
          ? `<span class="account-div-warning" title="Divisi ini sedang dinonaktifkan pada tabel Status Akses Divisi di atas">Divisi nonaktif</span>`
          : "";
        const lastSeenHtml =
          acc.activeSessions > 0 && acc.lastSeenAt
            ? `<div class="account-last-seen">Aktif terakhir: ${Data.escapeHtml(formatAccountCreatedAt(acc.lastSeenAt))}</div>`
            : "";
        const isBusy = busyAccountActionIds.has(acc.id);

        return `
          <tr class="is-clickable" data-row-account="${acc.id}">
            <td class="col-account-name">
              <div class="cell-primary">${Data.escapeHtml(acc.username)}</div>
              ${lastSeenHtml}
            </td>
            <td class="col-account-role" data-label="Divisi">
              <span class="notify-unit-pill">${Data.escapeHtml(roleLabel)}</span>
            </td>
            <td class="col-account-status">
              <div class="account-status-stack">
                ${statusHtml}
                ${sessionPillHtml}
                ${divWarningHtml}
              </div>
            </td>
            <td class="col-account-created" data-label="Terdaftar">
              <span class="cell-secondary">${Data.escapeHtml(formatAccountCreatedAt(acc.createdAt))}</span>
            </td>
            <td class="cell-right col-actions">
              <div class="action-group">
                <button type="button" class="btn-secondary btn-sm" data-action="reveal-account-password" data-account-id="${acc.id}" ${isBusy ? "disabled" : ""}>
                  Cek Sandi
                </button>
                <button type="button" class="btn-secondary btn-sm" data-action="edit-account" data-account-id="${acc.id}" ${isBusy ? "disabled" : ""}>
                  Atur
                </button>
                <button type="button" class="btn-secondary btn-sm" data-action="toggle-account" data-account-id="${acc.id}" ${isBusy ? "disabled" : ""}>
                  ${acc.active ? "Nonaktifkan" : "Aktifkan"}
                </button>
                <button type="button" class="btn-danger-outline btn-sm" data-action="delete-account" data-account-id="${acc.id}" ${isBusy ? "disabled" : ""}>
                  Hapus
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderUsersPage() {
    if (!tableUserListEl) return;
    const q = userSearch.trim().toLowerCase();

    const filtered = users.filter((u) => {
      if (userRoleFilter === "active" && !u.active) return false;
      if (userRoleFilter === "inactive" && u.active) return false;
      if (q) {
        const meta = Data.ROLE_META[u.role];
        const roleBadge = meta ? meta.badge : u.role;
        const roleScope = meta ? meta.subtext : "";
        const text = `${roleBadge} ${u.role} ${roleScope}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tableUserListEl.innerHTML = `<tr class="is-empty-row"><td colspan="5" class="empty-state">Tidak ada peran yang cocok dengan pencarian.</td></tr>`;
    } else {
      tableUserListEl.innerHTML = filtered
        .map((u) => {
          const meta = Data.ROLE_META[u.role];
          const roleLabel = meta ? meta.badge : u.role;
          const roleScope = meta ? meta.subtext : "-";
          let accountCountHtml = `<span class="cell-secondary">Akun Admin</span>`;
          if (u.role !== "admin") {
            const roleAccounts = personnelAccounts.filter((a) => a.role === u.role);
            const quota = getDivisionQuotaInfo(u.role);
            const onlineInRole = roleAccounts.filter((a) => a.activeSessions > 0).length;
            const onlineBadge =
              onlineInRole > 0
                ? `<span class="account-count-online"><span class="live-dot-sm" aria-hidden="true"></span>${onlineInRole} online</span>`
                : "";
            const countLabel =
              quota.limit !== null
                ? `${roleAccounts.length} / ${quota.limit} akun${quota.isFull ? " · Penuh" : ""}`
                : `${roleAccounts.length} akun`;
            accountCountHtml = `
              <button type="button" class="account-count-link ${quota.isFull ? "is-quota-full" : ""}" data-action="filter-accounts-by-role" data-role="${Data.escapeHtml(u.role)}" title="Filter daftar personel untuk divisi ${Data.escapeHtml(roleLabel)}">
                <span>${Data.escapeHtml(countLabel)}</span>
                ${onlineBadge}
              </button>
            `;
          }
          const statusHtml = u.active
            ? `<span class="status-badge is-done">Aktif</span>`
            : `<span class="status-badge is-inactive">Nonaktif</span>`;

          return `
            <tr>
              <td class="col-role">
                <span class="cell-primary">${Data.escapeHtml(roleLabel)}</span>
              </td>
              <td class="col-scope"><span class="cell-secondary">${Data.escapeHtml(roleScope)}</span></td>
              <td class="col-role-accounts" data-label="Akun">${accountCountHtml}</td>
              <td class="col-status">${statusHtml}</td>
              <td class="cell-right col-actions">
                <button type="button" class="btn-secondary btn-sm" data-action="edit-user" data-id="${u.id}">Atur</button>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    syncAdminAccountRoleSelects();
    renderPersonnelAccountsTable();
  }

  // ==========================================================================
  // Page 5: Registered Citizens & Interaction Records (All Roles; Delete Admin Only)
  // ==========================================================================
  function renderCitizensPage() {
    if (!tableCitizenListEl) return;
    const q = citizenSearch.trim().toLowerCase();
    const qDigits = citizenSearch.replace(/\D/g, "");
    const canDelete = canCurrentRoleManageCitizens();

    const filtered = citizens.filter((c) => {
      const hasPhone = Boolean(String(c.noHp || "").trim());
      const relatedCount = getComplaintsByNik(c.nik).length;
      const relatedInteractions = getInteractionsByNik(c.nik);

      if (citizenStatusFilter === "with-interactions" && relatedInteractions.length === 0) return false;
      if (citizenStatusFilter === "with-phone" && !hasPhone) return false;
      if (citizenStatusFilter === "without-phone" && hasPhone) return false;
      if (citizenStatusFilter === "with-tickets" && relatedCount === 0) return false;

      if (q) {
        const contactsText = relatedInteractions
          .map((it) => `${it.staffName} ${it.staffRoleLabel} ${it.unitDetail} ${it.notes}`)
          .join(" ");
        const text = `${c.nama || ""} ${c.nik || ""} ${c.noHp || ""} ${contactsText}`.toLowerCase();
        const phoneMatch = qDigits.length >= 3 && Data.normalizePhone(c.noHp || "").includes(qDigits);
        if (!text.includes(q) && !phoneMatch) return false;
      }
      return true;
    });

    if (citizensCountSummary) {
      citizensCountSummary.textContent =
        filtered.length === citizens.length
          ? `${citizens.length} terdaftar`
          : `${filtered.length} dari ${citizens.length} terdaftar`;
    }

    if (filtered.length === 0) {
      const emptyMsg =
        citizens.length === 0
          ? "Belum ada data masyarakat terdaftar."
          : "Tidak ada data masyarakat yang cocok dengan pencarian atau filter.";
      tableCitizenListEl.innerHTML = `<tr class="is-empty-row"><td colspan="6" class="empty-state">${emptyMsg}</td></tr>`;
      return;
    }

    tableCitizenListEl.innerHTML = filtered
      .map((c) => {
        const related = getComplaintsByNik(c.nik);
        const relatedInteractions = getInteractionsByNik(c.nik);
        const uniqueContacts = getUniqueInteractionSummary(relatedInteractions);
        const contactsCellHtml =
          uniqueContacts.length > 0
            ? `
              <div class="citizen-contacts-chips">
                ${uniqueContacts
                  .slice(0, 2)
                  .map(
                    (u) =>
                      `<span class="citizen-contact-chip" title="${Data.escapeHtml(u.staffName)} (${Data.escapeHtml(u.staffRoleLabel)}${u.unitDetail ? ` · ${Data.escapeHtml(u.unitDetail)}` : ""})"><strong>${Data.escapeHtml(u.staffName)}</strong> · ${Data.escapeHtml(u.staffRoleShort)}</span>`
                  )
                  .join("")}
                ${
                  uniqueContacts.length > 2
                    ? `<span class="citizen-contact-more">+${uniqueContacts.length - 2} lainnya</span>`
                    : ""
                }
              </div>
            `
            : `<span class="cell-secondary cell-muted-note">Belum tercatat</span>`;

        const ticketCellHtml =
          related.length > 0
            ? `<button type="button" class="nik-history-link" data-action="filter-nik" data-nik="${Data.escapeHtml(c.nik)}">${related.length} tiket</button>`
            : `<span class="cell-secondary cell-muted-note">Belum ada tiket</span>`;

        const deleteBtnHtml = canDelete
          ? `<button type="button" class="btn-danger-outline btn-sm" data-action="delete-citizen" data-nik="${Data.escapeHtml(c.nik)}">Hapus</button>`
          : "";

        return `
          <tr class="is-clickable" data-row-citizen="${Data.escapeHtml(c.nik)}">
            <td class="col-citizen-name">
              <div class="cell-primary">${Data.escapeHtml(c.nama || "-")}</div>
            </td>
            <td class="col-citizen-nik" data-label="NIK"><span class="ticket-code">${Data.escapeHtml(c.nik)}</span></td>
            <td class="col-citizen-phone" data-label="No. HP">
              ${
                c.noHp
                  ? `<span class="holder-text">${Data.escapeHtml(c.noHp)}</span>`
                  : `<span class="cell-secondary cell-muted-note">Tidak dicantumkan</span>`
              }
            </td>
            <td class="col-citizen-contacts" data-label="Pihak Lain">${contactsCellHtml}</td>
            <td class="col-citizen-tickets">${ticketCellHtml}</td>
            <td class="cell-right col-actions">
              <div class="action-group">
                <button type="button" class="btn-secondary btn-sm" data-action="citizen-detail" data-nik="${Data.escapeHtml(c.nik)}">Rekam Jejak</button>
                ${deleteBtnHtml}
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderSidebarAndTopbar();
    if (currentPage === "overview") {
      renderOverview();
    } else if (currentPage === "statistics") {
      renderStatisticsPage();
    } else if (currentPage === "complaints") {
      renderComplaintsPage();
    } else if (currentPage === "presence") {
      renderPresencePage();
    } else if (currentPage === "users") {
      renderUsersPage();
    } else if (currentPage === "citizens") {
      renderCitizensPage();
    } else if (currentPage === "notifications") {
      renderNotificationsPage();
    } else if (currentPage === "devices") {
      renderDevicesPage();
    }

    if (activeDrawerTicketId && !drawerDetail.hidden) {
      renderDrawerContent(activeDrawerTicketId);
    }
    if (activeCitizenDetailNik && modalCitizenDetail && !modalCitizenDetail.hidden) {
      renderCitizenDetailModalContent(activeCitizenDetailNik);
    }
    if (activeDeviceDetailId && modalDeviceDetail && !modalDeviceDetail.hidden) {
      renderDeviceDetailModalContent(activeDeviceDetailId);
    }
  }

  // ==========================================================================
  // Create Complaint & NIK Lookup (Petugas Loket)
  // ==========================================================================
  function syncCitizensFromComplaints() {
    // Only seed from complaints when citizen storage has never been initialized
    if (Data.hasStoredCitizens && Data.hasStoredCitizens()) return;
    let changed = false;
    complaints.forEach((c) => {
      const nik = Data.normalizeNik(c.nik);
      if (nik.length !== 16) return;
      if (!Data.findCitizenByNik(nik, citizens)) {
        Data.upsertCitizen(citizens, {
          nik,
          nama: c.pelapor,
          noHp: c.kontak || ""
        });
        changed = true;
      }
    });
    if (changed) {
      Data.saveCitizens(citizens);
    }
  }

  function normalizeComplaintText(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function applyCharCounterState(counterEl, currentLen, maxLen, suffix = "") {
    if (!counterEl) return;
    const len = Number(currentLen) || 0;
    const suffixText = suffix ? ` ${suffix}` : "";
    counterEl.textContent = `${len.toLocaleString("id-ID")} / ${maxLen.toLocaleString("id-ID")}${suffixText}`;
    const isAtOrOver = len >= maxLen;
    const isNear = !isAtOrOver && len >= Math.floor(maxLen * 0.85);
    counterEl.classList.toggle("is-limit", isAtOrOver);
    counterEl.classList.toggle("is-near-limit", isNear);
    counterEl.classList.remove("is-complete");
  }

  function updateNikCounter() {
    if (!nikDigitCounter || !inpNik) return;
    const len = Data.normalizeNik(inpNik.value).length;
    nikDigitCounter.textContent = `${len} / ${INPUT_LIMITS.nikLength} digit`;
    nikDigitCounter.classList.toggle("is-complete", len === INPUT_LIMITS.nikLength);
  }

  function updatePelaporCounter() {
    if (!pelaporCharCounter || !inpPelapor) return;
    applyCharCounterState(pelaporCharCounter, inpPelapor.value.length, INPUT_LIMITS.pelaporMax);
  }

  function updateKontakCounter() {
    if (!kontakDigitCounter || !inpKontak) return;
    const rawVal = inpKontak.value;
    const digits = Data.countPhoneDigits
      ? Data.countPhoneDigits(rawVal)
      : String(rawVal || "").replace(/\D/g, "").length;
    const isOver =
      digits > INPUT_LIMITS.kontakMaxDigits || rawVal.length > INPUT_LIMITS.kontakMaxLength;
    const isAtCap =
      !isOver &&
      (digits === INPUT_LIMITS.kontakMaxDigits || rawVal.length === INPUT_LIMITS.kontakMaxLength);
    const isValidRange =
      !isOver && digits >= INPUT_LIMITS.kontakMinDigits && digits < INPUT_LIMITS.kontakMaxDigits;

    kontakDigitCounter.textContent = `${digits} / ${INPUT_LIMITS.kontakMaxDigits} digit`;
    kontakDigitCounter.classList.toggle("is-limit", isOver);
    kontakDigitCounter.classList.toggle("is-near-limit", isAtCap);
    kontakDigitCounter.classList.toggle("is-complete", isValidRange && !isAtCap);
  }

  function updateDetailCounter() {
    if (!detailCharCounter || !inpDetail) return;
    applyCharCounterState(
      detailCharCounter,
      inpDetail.value.length,
      INPUT_LIMITS.detailMax,
      "karakter"
    );
  }

  function updateCreateFormCounters() {
    updateNikCounter();
    updatePelaporCounter();
    updateKontakCounter();
    updateDetailCounter();
  }

  function updateProcessNoteCounter() {
    if (!processNoteCounter || !modalProcessNote) return;
    applyCharCounterState(
      processNoteCounter,
      modalProcessNote.value.length,
      INPUT_LIMITS.processNoteMax,
      "karakter"
    );
  }

  function updateSanggahCounters() {
    if (sanggahAlasanCounter && inpSanggahAlasan) {
      applyCharCounterState(
        sanggahAlasanCounter,
        inpSanggahAlasan.value.length,
        INPUT_LIMITS.sanggahAlasanMax,
        "karakter"
      );
    }
    if (sanggahBuktiCounter && inpSanggahBukti) {
      applyCharCounterState(
        sanggahBuktiCounter,
        inpSanggahBukti.value.length,
        INPUT_LIMITS.sanggahBuktiMax
      );
    }
  }

  function clearDuplicateTicketWarning() {
    bypassDuplicateTicket = false;
    if (!duplicateTicketWarning) return;
    duplicateTicketWarning.hidden = true;
    duplicateTicketWarning.innerHTML = "";
  }

  function clearPelaporMismatch() {
    confirmNameUpdate = false;
    if (!pelaporMismatchBox) return;
    pelaporMismatchBox.hidden = true;
    pelaporMismatchBox.innerHTML = "";
  }

  function clearKontakHint() {
    if (!kontakSyncHint) return;
    kontakSyncHint.hidden = true;
    kontakSyncHint.innerHTML = "";
  }

  function clearCitizenSuggestion() {
    if (!citizenMatchSuggestion) return;
    citizenMatchSuggestion.hidden = true;
    citizenMatchSuggestion.innerHTML = "";
  }

  function clearNikLookup() {
    matchedCitizen = null;
    if (nikLookupResult) {
      nikLookupResult.hidden = true;
      nikLookupResult.className = "nik-lookup-card";
      nikLookupResult.innerHTML = "";
    }
    clearPelaporMismatch();
    clearKontakHint();
    clearDuplicateTicketWarning();
  }

  function renderDemoNikList() {
    if (!demoNikList) return;
    demoNikList.innerHTML = citizens
      .map(
        (c) => `
          <button type="button" class="nik-demo-item" data-demo-nik="${Data.escapeHtml(c.nik)}">
            <span class="nik-demo-name">${Data.escapeHtml(c.nama)}</span>
            <span class="nik-demo-code">${Data.escapeHtml(c.nik)}</span>
          </button>
        `
      )
      .join("");
  }

  function findCitizenRecord(nik) {
    const normalized = Data.normalizeNik(nik);
    if (normalized.length !== 16) return null;
    return Data.findCitizenByNik(normalized, citizens);
  }

  function syncPelaporMismatchUI() {
    if (!pelaporMismatchBox || !inpPelapor) return;
    if (!matchedCitizen || !matchedCitizen.nama) {
      clearPelaporMismatch();
      return;
    }

    const typedName = inpPelapor.value.trim();
    const isDifferent =
      typedName.length > 0 &&
      Data.normalizeName(typedName) !== Data.normalizeName(matchedCitizen.nama);

    if (!isDifferent) {
      clearPelaporMismatch();
      return;
    }

    pelaporMismatchBox.innerHTML = `
      <div class="inline-alert-title">Nama berbeda dengan data NIK terdaftar</div>
      <div>NIK ini terdaftar atas nama <strong>${Data.escapeHtml(matchedCitizen.nama)}</strong>. Pastikan bukan salah NIK atau salah ketik.</div>
      <div class="inline-alert-actions">
        <button type="button" class="btn-secondary btn-sm" data-action="restore-registered-name">Gunakan "${Data.escapeHtml(matchedCitizen.nama)}"</button>
      </div>
      <label class="inline-check-row">
        <input type="checkbox" id="chk-confirm-name-update" ${confirmNameUpdate ? "checked" : ""} />
        <span>Perbarui nama pemilik NIK ini di data penduduk</span>
      </label>
    `;
    pelaporMismatchBox.hidden = false;
  }

  function syncKontakHintUI() {
    if (!kontakSyncHint || !inpKontak) return;
    if (!matchedCitizen) {
      clearKontakHint();
      return;
    }

    const typedPhone = inpKontak.value.trim();
    const typedDigits = Data.normalizePhone(typedPhone);
    const phoneValidation = Data.validatePhoneNumber
      ? Data.validatePhoneNumber(typedPhone)
      : { ok: typedDigits.length >= INPUT_LIMITS.kontakMinDigits };
    const savedPhone = String(matchedCitizen.noHp || "").trim();
    const savedDigits = Data.normalizePhone(savedPhone);

    if (savedPhone && !typedPhone) {
      kontakSyncHint.innerHTML = `Nomor HP dikosongkan untuk tiket ini. Nomor terdaftar (<strong>${Data.escapeHtml(savedPhone)}</strong>) tetap tersimpan di data penduduk.`;
      kontakSyncHint.hidden = false;
      return;
    }

    if (savedPhone && phoneValidation.ok && typedDigits.length >= INPUT_LIMITS.kontakMinDigits && typedDigits !== savedDigits) {
      kontakSyncHint.innerHTML = `Nomor HP berbeda dari data terdaftar (<strong>${Data.escapeHtml(savedPhone)}</strong>). Nomor baru akan disimpan saat pengaduan dikirim.`;
      kontakSyncHint.hidden = false;
      return;
    }

    if (!savedPhone && phoneValidation.ok && typedDigits.length >= INPUT_LIMITS.kontakMinDigits) {
      kontakSyncHint.innerHTML = `Nomor HP ini akan disimpan ke data penduduk atas nama <strong>${Data.escapeHtml(matchedCitizen.nama)}</strong>.`;
      kontakSyncHint.hidden = false;
      return;
    }

    clearKontakHint();
  }

  function updateCitizenSuggestion() {
    if (!citizenMatchSuggestion || !inpNik || !inpPelapor || !inpKontak) return;
    const currentNik = Data.normalizeNik(inpNik.value);
    const typedName = inpPelapor.value.trim();
    const typedPhone = inpKontak.value.trim();

    const phoneMatches = Data.findCitizensByPhone(typedPhone, citizens, currentNik);
    const nameMatches = matchedCitizen
      ? []
      : Data.findCitizensByName(typedName, citizens, currentNik);

    const combinedMap = new Map();
    phoneMatches.forEach((c) => {
      combinedMap.set(Data.normalizeNik(c.nik), { citizen: c, reason: "Nomor HP sama" });
    });
    nameMatches.forEach((c) => {
      const key = Data.normalizeNik(c.nik);
      if (combinedMap.has(key)) {
        combinedMap.get(key).reason = "Nama & Nomor HP sama";
      } else {
        combinedMap.set(key, { citizen: c, reason: "Nama sama" });
      }
    });

    const matches = Array.from(combinedMap.values()).slice(0, 3);
    if (matches.length === 0) {
      clearCitizenSuggestion();
      return;
    }

    const hasPhoneConflict = phoneMatches.length > 0;
    citizenMatchSuggestion.className = `inline-alert ${hasPhoneConflict ? "is-warning" : "is-info"}`;
    const heading = hasPhoneConflict
      ? "Data masyarakat dengan nomor HP ini sudah terdaftar"
      : "Ditemukan data masyarakat terdaftar dengan nama yang sama";
    const subtext =
      currentNik.length === 16 && !matchedCitizen
        ? "Periksa apakah NIK yang dimasukkan salah ketik atau pelapor ini sudah pernah terdaftar sebelumnya:"
        : "Klik \"Gunakan Data\" untuk mengisi NIK dan melihat riwayat pengaduan pelapor ini:";

    citizenMatchSuggestion.innerHTML = `
      <div class="inline-alert-title">${heading}</div>
      <div>${subtext}</div>
      <div class="suggestion-list">
        ${matches
          .map(
            ({ citizen, reason }) => `
              <div class="suggestion-row">
                <div class="suggestion-info">
                  <span class="suggestion-name">${Data.escapeHtml(citizen.nama)}</span>
                  <span class="suggestion-meta detail-mono">NIK ${Data.escapeHtml(citizen.nik)}${
                    citizen.noHp ? ` · ${Data.escapeHtml(citizen.noHp)}` : ""
                  } · ${Data.escapeHtml(reason)}</span>
                </div>
                <button type="button" class="btn-secondary btn-sm" data-action="use-citizen-suggestion" data-nik="${Data.escapeHtml(citizen.nik)}">Gunakan Data</button>
              </div>
            `
          )
          .join("")}
      </div>
    `;
    citizenMatchSuggestion.hidden = false;
  }

  function findDuplicateComplaint(nik, detail) {
    const normalizedNik = Data.normalizeNik(nik);
    const normalizedDetail = normalizeComplaintText(detail);
    if (normalizedNik.length !== 16 || normalizedDetail.length < 5) return null;

    const matching = complaints.filter(
      (c) =>
        Data.normalizeNik(c.nik) === normalizedNik &&
        normalizeComplaintText(c.detail) === normalizedDetail
    );
    if (matching.length === 0) return null;
    return matching.find((c) => isComplaintActive(c)) || matching[0];
  }

  function buildNikHistoryHtml(nik) {
    const history = complaints.filter((c) => Data.normalizeNik(c.nik) === nik);
    const nikInteractions = getInteractionsByNik(nik);
    if (history.length === 0 && nikInteractions.length === 0) return "";

    const uniqueContacts = getUniqueInteractionSummary(nikInteractions);
    const contactsPreviewHtml =
      uniqueContacts.length > 0
        ? `
          <div class="nik-contacts-preview">
            <div class="nik-history-row">
              <span class="nik-contacts-preview-title">Pernah berurusan selain Kabid (${uniqueContacts.length} pihak):</span>
              <button type="button" class="nik-history-link" data-action="citizen-detail" data-nik="${Data.escapeHtml(nik)}">Rekam jejak</button>
            </div>
            <div class="citizen-contacts-chips">
              ${uniqueContacts
                .slice(0, 4)
                .map(
                  (u) =>
                    `<span class="citizen-contact-chip" title="${Data.escapeHtml(u.staffName)} (${Data.escapeHtml(u.staffRoleLabel)})"><strong>${Data.escapeHtml(u.staffName)}</strong> · ${Data.escapeHtml(u.staffRoleShort)}</span>`
                )
                .join("")}
              ${
                uniqueContacts.length > 4
                  ? `<span class="citizen-contact-more">+${uniqueContacts.length - 4} lainnya</span>`
                  : ""
              }
            </div>
          </div>
        `
        : "";

    if (history.length === 0) {
      return contactsPreviewHtml;
    }

    const activeCount = history.filter((c) => c.status === "Proses").length;
    const disputedCount = history.filter((c) => c.status === "Disanggah").length;
    const doneCount = history.filter((c) => c.status === "Selesai").length;
    const breakdownParts = [];
    if (disputedCount > 0) breakdownParts.push(`${disputedCount} disanggah`);
    if (activeCount > 0) breakdownParts.push(`${activeCount} dalam proses`);
    if (doneCount > 0) breakdownParts.push(`${doneCount} selesai`);
    const breakdownText = breakdownParts.length > 0 ? ` (${breakdownParts.join(", ")})` : "";

    const recentTicketsHtml = history
      .slice(0, 2)
      .map(
        (t) => `
          <button type="button" class="nik-history-ticket" data-action="detail" data-ticket="${Data.escapeHtml(t.id)}">
            <div class="nik-history-ticket-top">
              <span class="nik-history-ticket-meta">
                <span class="ticket-code">${Data.escapeHtml(t.id)}</span>
                <span class="nik-history-ticket-time">${Data.escapeHtml(t.waktuLapor || t.createdAt)}</span>
              </span>
              ${getStatusBadgeHtml(t.status)}
            </div>
            <div class="nik-history-ticket-detail">${Data.escapeHtml(t.detail)}</div>
          </button>
        `
      )
      .join("");

    return `
      <div class="nik-history-section">
        <div class="nik-history-row">
          <span>Riwayat: <strong>${history.length}</strong> pengaduan${Data.escapeHtml(breakdownText)}</span>
          <button type="button" class="nik-history-link" data-action="filter-nik" data-nik="${Data.escapeHtml(nik)}">Lihat semua</button>
        </div>
        <div class="nik-history-tickets">${recentTicketsHtml}</div>
        ${contactsPreviewHtml}
      </div>
    `;
  }

  function performNikSearch(autoFill = true, options = {}) {
    if (!inpNik || !nikLookupResult) return null;
    const nik = Data.normalizeNik(inpNik.value);
    inpNik.value = nik;
    updateNikCounter();
    clearDuplicateTicketWarning();

    if (nik.length !== 16) {
      matchedCitizen = null;
      clearPelaporMismatch();
      clearKontakHint();
      nikLookupResult.className = "nik-lookup-card is-warning";
      nikLookupResult.innerHTML = `
        <div class="nik-lookup-top">
          <span class="nik-lookup-status">Format NIK belum lengkap</span>
        </div>
        <p class="nik-lookup-desc">NIK harus terdiri dari 16 digit angka (saat ini ${nik.length} digit).</p>
      `;
      nikLookupResult.hidden = false;
      updateCitizenSuggestion();
      return null;
    }

    const found = findCitizenRecord(nik);
    const historyHtml = buildNikHistoryHtml(nik);

    if (found) {
      matchedCitizen = found;
      confirmNameUpdate = false;
      if (autoFill) {
        inpPelapor.value = found.nama;
        inpKontak.value = found.noHp || "";
        updatePelaporCounter();
        updateKontakCounter();
      }

      nikLookupResult.className = "nik-lookup-card is-found";
      nikLookupResult.innerHTML = `
        <div class="nik-lookup-top">
          <span class="nik-lookup-status">Data penduduk ditemukan</span>
        </div>
        <div class="nik-lookup-meta">
          <div class="nik-meta-item">
            <span class="nik-meta-label">Nama Lengkap</span>
            <span class="nik-meta-value">${Data.escapeHtml(found.nama)}</span>
          </div>
          <div class="nik-meta-item">
            <span class="nik-meta-label">NIK</span>
            <span class="nik-meta-value detail-mono">${Data.escapeHtml(found.nik)}</span>
          </div>
          <div class="nik-meta-item">
            <span class="nik-meta-label">Nomor HP Terdaftar</span>
            <span class="nik-meta-value">${
              found.noHp
                ? Data.escapeHtml(found.noHp)
                : `<span class="cell-muted-note">Belum tercatat (opsional)</span>`
            }</span>
          </div>
        </div>
        ${historyHtml}
      `;
      nikLookupResult.hidden = false;

      syncPelaporMismatchUI();
      syncKontakHintUI();
      updateCitizenSuggestion();

      if (!options.silent) {
        showToast(`Data pelapor "${found.nama}" berhasil ditemukan`, "success");
      }
      return found;
    }

    matchedCitizen = null;
    clearPelaporMismatch();
    clearKontakHint();
    nikLookupResult.className = "nik-lookup-card is-not-found";
    nikLookupResult.innerHTML = `
      <div class="nik-lookup-top">
        <span class="nik-lookup-status">Data NIK belum terdaftar</span>
      </div>
      <p class="nik-lookup-desc">NIK <span class="detail-mono">${Data.escapeHtml(nik)}</span> tidak ditemukan pada data penduduk. Silakan isi nama pelapor secara manual; data akan otomatis tersimpan saat pengaduan dikirim.</p>
      ${historyHtml}
    `;
    nikLookupResult.hidden = false;
    updateCitizenSuggestion();

    if (!options.silent) {
      showToast("NIK tidak ditemukan. Silakan isi data pelapor secara manual.", "info");
    }
    if (options.focusIfNotFound && inpPelapor) {
      inpPelapor.focus();
    }
    return null;
  }

  async function handleCreateComplaint(event) {
    event.preventDefault();
    if (isCreatingComplaint) return;
    const nik = Data.normalizeNik(inpNik ? inpNik.value : "");
    const kategoriKey = inpKategori ? inpKategori.value : "";
    const kategoriMeta = Data.getTicketCategory ? Data.getTicketCategory(kategoriKey) : null;
    const waktuRaw = inpWaktuLapor.value;
    const tujuan = inpTujuan.value;

    if (nik.length !== INPUT_LIMITS.nikLength) {
      performNikSearch(false, { silent: true });
      showToast("NIK pelapor wajib terdiri dari 16 digit angka.", "error");
      if (inpNik) inpNik.focus();
      return;
    }

    const pelaporCheck = Data.validatePelapor
      ? Data.validatePelapor(inpPelapor ? inpPelapor.value : "")
      : {
          ok: Boolean(inpPelapor && inpPelapor.value.trim()),
          value: inpPelapor ? inpPelapor.value.trim().replace(/\s+/g, " ") : "",
          message: "Nama pelapor wajib diisi."
        };
    if (!pelaporCheck.ok) {
      showToast(pelaporCheck.message, "error");
      if (inpPelapor) inpPelapor.focus();
      return;
    }
    const pelapor = pelaporCheck.value;

    const kontakCheck = Data.validatePhoneNumber
      ? Data.validatePhoneNumber(inpKontak ? inpKontak.value : "")
      : { ok: true, value: inpKontak ? inpKontak.value.trim() : "" };
    if (!kontakCheck.ok) {
      showToast(kontakCheck.message, "error");
      if (inpKontak) inpKontak.focus();
      return;
    }
    const kontak = kontakCheck.value;

    if (!kategoriMeta) {
      showToast("Mohon pilih kategori umum tiket Disdukcapil terlebih dahulu.", "error");
      if (inpKategori) inpKategori.focus();
      return;
    }

    const detailCheck = Data.validateComplaintDetail
      ? Data.validateComplaintDetail(inpDetail ? inpDetail.value : "")
      : {
          ok: Boolean(inpDetail && inpDetail.value.trim()),
          value: inpDetail ? inpDetail.value.trim() : "",
          message: "Rincian keluhan wajib diisi."
        };
    if (!detailCheck.ok) {
      showToast(detailCheck.message, "error");
      if (inpDetail) inpDetail.focus();
      return;
    }
    const detail = detailCheck.value;

    // Auto-include a typed-but-not-yet-added related contact entry so input is never lost
    const pendingContactCapture = addPendingCreateInteraction({ silentIfEmpty: true });
    if (!pendingContactCapture.ok) {
      return;
    }

    const existingCitizen = findCitizenRecord(nik);
    if (existingCitizen && !matchedCitizen) {
      matchedCitizen = existingCitizen;
    }

    // Prevent accidental identity mismatch on an existing NIK
    if (
      existingCitizen &&
      existingCitizen.nama &&
      Data.normalizeName(pelapor) !== Data.normalizeName(existingCitizen.nama) &&
      !confirmNameUpdate
    ) {
      syncPelaporMismatchUI();
      showToast(
        `Nama berbeda dengan pemilik NIK terdaftar (${existingCitizen.nama}). Kembalikan nama atau centang konfirmasi pembaruan.`,
        "error"
      );
      inpPelapor.focus();
      return;
    }

    // Guard against accidental duplicate complaint submission for the same NIK
    const duplicateTicket = findDuplicateComplaint(nik, detail);
    if (duplicateTicket && !bypassDuplicateTicket) {
      if (duplicateTicketWarning) {
        const statusText =
          duplicateTicket.status === "Disanggah"
            ? "sedang Disanggah"
            : duplicateTicket.status === "Proses"
              ? "masih Dalam Proses"
              : "sudah Selesai";
        const canSanggahDup = canCurrentRoleSanggah(duplicateTicket);
        const dupAlreadyFinal =
          duplicateTicket.status === "Selesai" && hasBeenDisputed(duplicateTicket);
        const sanggahShortcutBtn = canSanggahDup
          ? `<button type="button" class="btn-danger-outline btn-sm" data-action="sanggah" data-ticket="${Data.escapeHtml(duplicateTicket.id)}">Ajukan Sanggah ${Data.escapeHtml(duplicateTicket.id)}</button>`
          : "";
        const sanggahHintText = canSanggahDup
          ? " Jika pelapor keberatan dengan jawabannya, ajukan sanggah (1x kesempatan) langsung pada tiket tersebut."
          : dupAlreadyFinal
            ? " Hak sanggah pada tiket ini sudah digunakan dan berstatus final; jika ini keluhan baru, konfirmasi untuk membuat tiket baru."
            : "";

        duplicateTicketWarning.innerHTML = `
          <div class="inline-alert-title">Potensi pengaduan ganda terdeteksi</div>
          <div>
            NIK ini sudah memiliki tiket <strong class="detail-mono">${Data.escapeHtml(duplicateTicket.id)}</strong>
            (${statusText}, ${Data.escapeHtml(duplicateTicket.waktuLapor || duplicateTicket.createdAt)})
            dengan rincian keluhan yang sama.${sanggahHintText}
          </div>
          <div class="inline-alert-actions">
            ${sanggahShortcutBtn}
            <button type="button" class="btn-secondary btn-sm" data-action="detail" data-ticket="${Data.escapeHtml(duplicateTicket.id)}">Lihat Tiket ${Data.escapeHtml(duplicateTicket.id)}</button>
            <button type="button" class="btn-primary btn-sm" data-action="confirm-duplicate-submit">Tetap Buat Tiket Baru</button>
          </div>
        `;
        duplicateTicketWarning.hidden = false;
        duplicateTicketWarning.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      showToast(
        `Keluhan serupa sudah ada pada tiket ${duplicateTicket.id}. Periksa terlebih dahulu atau konfirmasi untuk tetap mengirim.`,
        "info"
      );
      return;
    }

    const submitBtn = formComplaint ? formComplaint.querySelector('button[type="submit"]') : null;
    const origBtnText = submitBtn ? submitBtn.textContent : "";
    isCreatingComplaint = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan ke server lokal...";
    }

    const citizensSnapshot = JSON.parse(JSON.stringify(citizens));
    const uploadedStoragePaths = [];

    try {
      // Upsert citizen registry cleanly in local database without duplicating NIK
      const upsertResult = Data.upsertCitizen(citizens, {
        nik,
        nama: pelapor,
        noHp: kontak,
        updateName: confirmNameUpdate
      });
      if (
        upsertResult.citizen &&
        (upsertResult.created || upsertResult.nameUpdated || upsertResult.phoneUpdated)
      ) {
        const citizenPayload = Object.assign({}, upsertResult.citizen);
        if (
          !upsertResult.phoneUpdated &&
          Data.validatePhoneNumber &&
          !Data.validatePhoneNumber(citizenPayload.noHp).ok
        ) {
          citizenPayload.noHp = "";
        }
        await Data.upsertCitizenRemote(citizenPayload);
        if (citizenPayload.noHp !== upsertResult.citizen.noHp) {
          upsertResult.citizen.noHp = citizenPayload.noHp;
        }
      }
      renderDemoNikList();

      const waktuLaporFormatted = waktuRaw ? waktuRaw.replace("T", " ") : Data.formatDateTime();
      const ticketId =
        typeof Data.generateNextTicketId === "function"
          ? await Data.generateNextTicketId(complaints)
          : generateTicketId();
      const activeUser = getActiveUser();
      const posisi = Data.TARGET_TO_HANDLER[tujuan] || tujuan;

      const noteExtras = [];
      if (upsertResult.nameUpdated) {
        noteExtras.push(`Nama diperbarui dari "${upsertResult.previousName}"`);
      }
      if (upsertResult.phoneUpdated && upsertResult.previousPhone) {
        noteExtras.push(`No. HP diperbarui dari ${upsertResult.previousPhone}`);
      }

      // Upload verified attachment blobs to Local Private Storage (optional)
      const savedAttachments = [];
      if (Attachments && pendingComplaintFiles.length > 0) {
        for (let i = 0; i < pendingComplaintFiles.length; i += 1) {
          const entry = pendingComplaintFiles[i];
          const uploadedMeta = await Attachments.uploadAttachment(entry.meta, entry.blob, {
            ticketId,
            scope: "complaint"
          });
          if (uploadedMeta.storagePath) {
            uploadedStoragePaths.push(uploadedMeta.storagePath);
          }
          savedAttachments.push(uploadedMeta);
        }
        noteExtras.push(`${savedAttachments.length} lampiran foto/dokumen terverifikasi`);
      }

      if (pendingCreateInteractions.length > 0) {
        const contactSummary = pendingCreateInteractions
          .map(formatInteractionSummaryLine)
          .join(", ");
        noteExtras.push(`Pernah berurusan selain Kabid: ${contactSummary}`);
      }

      const extraSuffix = noteExtras.length > 0 ? ` · ${noteExtras.join("; ")}` : "";

      const createdNow = Data.formatDateTime();
      const newComplaint = {
        id: ticketId,
        nik,
        pelapor,
        kontak,
        waktuLapor: waktuLaporFormatted,
        kategori: kategoriMeta.key,
        kategoriLabel: kategoriMeta.label,
        tujuanAwal: tujuan,
        posisiSaatIni: posisi,
        status: "Proses",
        detail,
        createdAt: createdNow,
        attachments: savedAttachments,
        sanggahan: [],
        openedBy: {
          petugas: {
            at: createdNow,
            actor: activeUser.name
          }
        },
        logs: [
          {
            type: "input",
            time: createdNow,
            role: "Petugas Loket",
            actor: activeUser.name,
            action: "Input Keluhan Masyarakat",
            note: `Diterima di loket (NIK: ${nik}, Melapor: ${waktuLaporFormatted}) [Kategori: ${kategoriMeta.shortLabel}] dan diteruskan ke ${tujuan}${extraSuffix}`
          }
        ]
      };

      const createdBundle = await Data.createComplaintRemote(newComplaint, {
        interactions: pendingCreateInteractions,
        returnBundle: true
      });
      const createdRow = createdBundle.complaint;
      const savedInteractions = Array.isArray(createdBundle.interactions)
        ? createdBundle.interactions
        : [];

      if (savedAttachments.length > 0 && Attachments && typeof Attachments.registerAttachments === "function") {
        try {
          await Attachments.registerAttachments(createdRow.id, "complaint", savedAttachments);
        } catch (metaErr) {
          console.error("Failed to insert complaint_attachments index rows:", metaErr);
        }
      }

      complaints.unshift(createdRow);
      if (savedInteractions.length > 0) {
        citizenInteractions = savedInteractions.concat(citizenInteractions);
        refreshInteractionStaffSuggestions();
      }

      formComplaint.reset();
      syncCategoryHintAndRouting(false);
      complaintUploader.clear();
      clearPendingCreateInteractions();
      clearNikLookup();
      clearCitizenSuggestion();
      updateCreateFormCounters();
      setInitialWaktuLapor();

      complaintStatusFilter = "all";
      complaintCategoryFilter = "all";
      complaintSearch = "";
      searchComplaintsInput.value = "";
      navigateTo("complaints");

      const updateNotes = [];
      if (upsertResult.nameUpdated) updateNotes.push("nama penduduk diperbarui");
      if (upsertResult.phoneUpdated) updateNotes.push("nomor HP diperbarui");
      const toastSuffix = updateNotes.length > 0 ? ` (${updateNotes.join(" & ")})` : "";
      showToast(`Tiket ${createdRow.id} berhasil dicatat dan diteruskan ke ${tujuan}${toastSuffix}`, "success");
      triggerUnitTicketEmailNotification({
        ticketId: createdRow.id,
        eventType: "new_ticket"
      });
    } catch (err) {
      citizens = citizensSnapshot;
      if (uploadedStoragePaths.length > 0 && Attachments && typeof Attachments.deleteStoragePaths === "function") {
        await Attachments.deleteStoragePaths(uploadedStoragePaths);
      }
      console.error("Failed to create complaint:", err);
      showToast(
        (err && err.message) || "Gagal menyimpan tiket pengaduan ke server lokal. Silakan coba lagi.",
        "error"
      );
    } finally {
      isCreatingComplaint = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origBtnText;
      }
    }
  }

  // ==========================================================================
  // Right Slide-Over Detail Drawer
  // ==========================================================================
  function getStageIndex(complaint) {
    if (complaint.status === "Selesai") return 4;
    const holder = String(complaint.posisiSaatIni || "");
    if (isKabidHolder(holder)) return 1;
    if (holder === "Sekretaris Dinas") return 2;
    if (holder === "Kepala Dinas") return 3;
    return 0;
  }

  function renderDrawerContent(ticketId) {
    const complaint = complaints.find((c) => c.id === ticketId);
    if (!complaint) return;

    drawerTicketId.textContent = complaint.id;
    drawerStatusBadge.innerHTML = getStatusBadgeHtml(complaint.status);
    drawerPelaporName.textContent = complaint.pelapor;
    if (drawerPelaporNik) {
      if (complaint.nik) {
        drawerPelaporNik.textContent = `NIK: ${complaint.nik}`;
        drawerPelaporNik.hidden = false;
      } else {
        drawerPelaporNik.textContent = "";
        drawerPelaporNik.hidden = true;
      }
    }
    drawerPelaporContact.textContent = complaint.kontak
      ? `HP: ${complaint.kontak}`
      : "No. HP tidak dicantumkan (opsional)";
    const normalizedNik = Data.normalizeNik(complaint.nik);
    if (drawerPelaporRecordBtn) {
      if (normalizedNik.length === 16) {
        const totalNikContacts = getInteractionsByNik(normalizedNik).length;
        drawerPelaporRecordBtn.textContent =
          totalNikContacts > 0
            ? `Rekam Jejak Masyarakat (${totalNikContacts} pihak lain)`
            : "Rekam Jejak Masyarakat";
        drawerPelaporRecordBtn.dataset.action = "citizen-detail";
        drawerPelaporRecordBtn.dataset.nik = normalizedNik;
        drawerPelaporRecordBtn.hidden = false;
      } else {
        drawerPelaporRecordBtn.hidden = true;
      }
    }
    if (drawerPelaporHistoryBtn) {
      const totalByNik =
        normalizedNik.length === 16
          ? complaints.filter((c) => Data.normalizeNik(c.nik) === normalizedNik).length
          : 0;
      if (totalByNik > 1) {
        drawerPelaporHistoryBtn.textContent = `Lihat semua ${totalByNik} pengaduan NIK ini`;
        drawerPelaporHistoryBtn.dataset.action = "filter-nik";
        drawerPelaporHistoryBtn.dataset.nik = normalizedNik;
        drawerPelaporHistoryBtn.hidden = false;
      } else {
        drawerPelaporHistoryBtn.hidden = true;
      }
    }
    drawerWaktuLapor.textContent = complaint.waktuLapor || complaint.createdAt;
    drawerTujuanAwal.textContent = `Tujuan awal: ${complaint.tujuanAwal}`;
    if (drawerKategori) {
      const catMeta = getComplaintCategoryMeta(complaint);
      drawerKategori.innerHTML = `
        ${getCategoryChipHtml(complaint, { useFullLabel: true })}
        <span class="detail-category-group">${Data.escapeHtml(catMeta.group)}</span>
      `;
    }
    drawerCurrentHolder.textContent = complaint.posisiSaatIni;
    drawerDescription.textContent = complaint.detail;

    // Render Ticket Attachments (if any)
    revokeDrawerObjectUrls();
    const ticketAttachments = getComplaintAttachments(complaint);
    if (drawerAttachmentsSection && drawerAttachmentsList) {
      if (ticketAttachments.length > 0) {
        drawerAttachmentsSection.hidden = false;
        if (drawerAttachmentsCount) {
          drawerAttachmentsCount.textContent = `${ticketAttachments.length} file`;
        }
        drawerAttachmentsList.innerHTML = ticketAttachments
          .map((att) => buildAttachmentCardHtml(att, { removable: false, scope: "saved" }))
          .join("");
        hydrateDrawerThumbnails(drawerAttachmentsList, ticketAttachments);
      } else {
        drawerAttachmentsSection.hidden = true;
        drawerAttachmentsList.innerHTML = "";
      }
    }

    // Render Citizen Contact / Interaction Records (Selain Kabid: Kasi, Bawahan Kabid, Staf, dll.)
    if (drawerInteractionsSection && drawerInteractionsList) {
      const ticketInteractions = getInteractionsByTicket(complaint.id);
      const otherInteractions = getOtherInteractionsForTicket(complaint);
      const totalAllNik = ticketInteractions.length + otherInteractions.length;

      if (drawerInteractionsCount) {
        drawerInteractionsCount.textContent =
          ticketInteractions.length > 0
            ? `${ticketInteractions.length} record`
            : "Belum ada";
        drawerInteractionsCount.classList.toggle("has-records", ticketInteractions.length > 0);
      }

      if (ticketInteractions.length > 0) {
        drawerInteractionsList.innerHTML = ticketInteractions
          .map((item) =>
            buildInteractionCardHtml(item, {
              allowDelete: true,
              showTicketLink: false
            })
          )
          .join("");
      } else {
        drawerInteractionsList.innerHTML = `
          <div class="interaction-empty-box">
            Belum ada catatan pihak selain Kabid pada tiket ini. Klik <strong>+ Tambah Record</strong> apabila pelapor pernah berurusan dengan Kepala Seksi, bawahan Kabid/staf, operator, atau pegawai lainnya.
          </div>
        `;
      }

      if (drawerOtherInteractionsWrap) {
        if (otherInteractions.length > 0) {
          drawerOtherInteractionsWrap.hidden = false;
          drawerOtherInteractionsWrap.innerHTML = `
            <div class="interaction-other-head">
              <span>Juga tercatat pada riwayat lain NIK ini (${otherInteractions.length} record dari total ${totalAllNik})</span>
              <button type="button" class="nik-history-link" data-action="citizen-detail" data-nik="${Data.escapeHtml(normalizedNik)}">Lihat lengkap</button>
            </div>
            ${otherInteractions
              .slice(0, 3)
              .map((item) =>
                buildInteractionCardHtml(item, {
                  allowDelete: false,
                  showTicketLink: true,
                  isOtherTicket: true
                })
              )
              .join("")}
          `;
        } else {
          drawerOtherInteractionsWrap.hidden = true;
          drawerOtherInteractionsWrap.innerHTML = "";
        }
      }
    }

    // Render 4-step progress bar
    const stageIdx = getStageIndex(complaint);
    const stages = ["Loket", "Kabid", "Sekdin", "Kadin / Selesai"];
    drawerStepper.innerHTML = stages
      .map((label, idx) => {
        let cls = "";
        if (complaint.status === "Selesai" || idx < stageIdx) {
          cls = "is-done";
        } else if (idx === stageIdx) {
          cls = "is-active";
        }
        return `
          <div class="step-node ${cls}">
            <span class="step-bar"></span>
            <span class="step-name">${label}</span>
          </div>
        `;
      })
      .join("");

    // Render Read-Status Strip
    if (drawerReadStatus) {
      const handlerRole = Data.getHandlerRoleKey
        ? Data.getHandlerRoleKey(complaint.posisiSaatIni)
        : "";
      const openRec = Data.getHandlerOpenRecord ? Data.getHandlerOpenRecord(complaint) : null;
      const unopened = isComplaintUnopened(complaint);

      if (unopened) {
        drawerReadStatus.className = "drawer-read-status is-unread";
        drawerReadStatus.innerHTML = `
          <div class="drawer-read-status-main">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="2" />
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
            </svg>
            <span>Belum pernah dibuka oleh <strong>${Data.escapeHtml(complaint.posisiSaatIni)}</strong>.</span>
          </div>
        `;
      } else if (openRec) {
        const canMarkUnread =
          handlerRole && currentRole === handlerRole && complaint.status !== "Selesai";
        drawerReadStatus.className = "drawer-read-status is-opened";
        drawerReadStatus.innerHTML = `
          <div class="drawer-read-status-main">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <span>Sudah dibuka oleh <strong>${Data.escapeHtml(openRec.actor || complaint.posisiSaatIni)}</strong>${
              openRec.at ? ` · ${Data.escapeHtml(openRec.at)}` : ""
            }</span>
          </div>
          ${
            canMarkUnread
              ? `<button type="button" class="read-status-action" data-action="mark-unread" data-ticket="${Data.escapeHtml(complaint.id)}">Tandai belum dibuka</button>`
              : ""
          }
        `;
      } else {
        drawerReadStatus.className = "drawer-read-status is-opened";
        drawerReadStatus.innerHTML = `
          <div class="drawer-read-status-main">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <span>Tiket telah selesai ditangani oleh <strong>${Data.escapeHtml(complaint.posisiSaatIni)}</strong>.</span>
          </div>
        `;
      }
      drawerReadStatus.hidden = false;
    }

    // Render Sanggah section (if ticket has been disputed)
    const sanggahan = getSanggahanList(complaint);
    if (drawerSanggahSection && drawerSanggahList) {
      if (sanggahan.length > 0) {
        drawerSanggahSection.hidden = false;
        if (drawerSanggahQuota) {
          const isStillOpen = complaint.status === "Disanggah";
          drawerSanggahQuota.textContent = isStillOpen
            ? "1x Kesempatan Terpakai"
            : "Keputusan Akhir (Final)";
          drawerSanggahQuota.classList.toggle("is-resolved", !isStillOpen);
        }
        drawerSanggahList.innerHTML = sanggahan
          .map((item) => {
            const isOpen = item.status !== "Ditanggapi";
            const statusHtml = isOpen
              ? `<span class="status-badge is-disputed">Menunggu Tanggapan</span>`
              : `<span class="status-badge is-done">Ditanggapi · Final</span>`;

            const prevAnswerHtml =
              item.jawabanDisanggah && item.jawabanDisanggah.note
                ? `
                  <div class="sanggah-quote-box">
                    <span class="sanggah-quote-label">Jawaban yang Disanggah (${Data.escapeHtml(item.jawabanDisanggah.role || "Penangan")} · ${Data.escapeHtml(item.jawabanDisanggah.time || "-")})</span>
                    <div class="sanggah-quote-text">${Data.escapeHtml(item.jawabanDisanggah.note)}</div>
                  </div>
                `
                : "";

            const evidenceHtml = item.bukti
              ? `<div class="sanggah-evidence-note"><strong>Bukti Pendukung:</strong> ${Data.escapeHtml(item.bukti)}</div>`
              : "";

            const sanggahFiles = Array.isArray(item.attachments) ? item.attachments : [];
            const sanggahAttachmentsHtml =
              sanggahFiles.length > 0
                ? `
                  <div class="sanggah-attachments-wrap">
                    <span class="sanggah-quote-label">Lampiran Bukti Sanggah (${sanggahFiles.length})</span>
                    ${sanggahFiles
                      .map((att) => buildAttachmentCardHtml(att, { removable: false, scope: "saved" }))
                      .join("")}
                  </div>
                `
                : "";

            const responseHtml =
              item.tanggapan && item.tanggapan.note
                ? `
                  <div class="sanggah-quote-box is-response">
                    <span class="sanggah-quote-label">Tanggapan Resmi Final (${Data.escapeHtml(formatActorRoleLabel(item.tanggapan.actor, item.tanggapan.role))} · ${Data.escapeHtml(item.tanggapan.time)})</span>
                    <div class="sanggah-quote-text">${Data.escapeHtml(item.tanggapan.note)}</div>
                  </div>
                `
                : "";

            return `
              <div class="sanggah-card ${isOpen ? "is-open" : ""}">
                <div class="sanggah-card-top">
                  <span class="sanggah-card-title">
                    <span>Sanggahan Pelapor</span>
                  </span>
                  ${statusHtml}
                </div>
                <div class="sanggah-meta-strip">
                  <span>Waktu: <strong>${Data.escapeHtml(item.waktu)}</strong></span>
                  <span>Kategori: <strong>${Data.escapeHtml(item.kategori)}</strong></span>
                  <span>Tujuan: <strong>${Data.escapeHtml(item.tujuan)}</strong></span>
                  <span>Dicatat: <strong>${Data.escapeHtml(item.petugas)}</strong></span>
                </div>
                ${prevAnswerHtml}
                <div class="sanggah-quote-box is-objection">
                  <span class="sanggah-quote-label">Keberatan Masyarakat</span>
                  <div class="sanggah-quote-text">${Data.escapeHtml(item.alasan)}</div>
                </div>
                ${evidenceHtml}
                ${sanggahAttachmentsHtml}
                ${responseHtml}
              </div>
            `;
          })
          .join("");
        const allSanggahAtts = sanggahan.reduce(
          (acc, s) => (Array.isArray(s.attachments) ? acc.concat(s.attachments) : acc),
          []
        );
        if (allSanggahAtts.length > 0) {
          hydrateDrawerThumbnails(drawerSanggahList, allSanggahAtts);
        }
      } else {
        drawerSanggahSection.hidden = true;
        drawerSanggahList.innerHTML = "";
      }
    }

    if (drawerSanggahLimitNote) {
      if (complaint.status === "Selesai" && hasBeenDisputed(complaint)) {
        drawerSanggahLimitNote.innerHTML = `
          <div class="inline-alert-title">Hak sanggah telah digunakan (Final)</div>
          <div>Pengajuan sanggah hanya berlaku 1 kali per tiket dan telah ditanggapi secara resmi. Untuk keluhan baru, silakan buat tiket pengaduan baru.</div>
        `;
        drawerSanggahLimitNote.hidden = false;
      } else {
        drawerSanggahLimitNote.hidden = true;
        drawerSanggahLimitNote.innerHTML = "";
      }
    }

    // Render timeline
    drawerTimelineList.innerHTML = (complaint.logs || [])
      .map((log) => {
        const typeClass =
          log.type === "sanggah"
            ? "is-sanggah"
            : log.type === "tanggapan_sanggah"
              ? "is-tanggapan"
              : log.type === "selesai"
                ? "is-selesai"
                : log.type === "eskalasi"
                  ? "is-eskalasi"
                  : log.type === "kontak"
                    ? "is-kontak"
                    : "";
        return `
          <div class="timeline-item ${typeClass}">
            <div class="timeline-node" aria-hidden="true"></div>
            <div class="timeline-card">
              <div class="timeline-card-top">
                <span class="timeline-action">${Data.escapeHtml(log.action)}</span>
                <span class="timeline-time">${Data.escapeHtml(log.time)}</span>
              </div>
              <div class="timeline-actor">${Data.escapeHtml(formatActorRoleLabel(log.actor, log.role))}</div>
              <div class="timeline-note">${Data.escapeHtml(log.note)}</div>
            </div>
          </div>
        `;
      })
      .join("");

    // Show quick Process CTA if current role owns this active ticket
    const canProcess = canCurrentRoleProcess(complaint);
    drawerProcessBtn.hidden = !canProcess;
    drawerProcessBtn.dataset.ticket = complaint.id;
    drawerProcessBtn.textContent =
      complaint.status === "Disanggah" ? "Tanggapi Sanggah" : "Proses / Eskalasi";

    // Show Sanggah CTA for Petugas Loket on eligible resolved tickets
    const canSanggah = Boolean(drawerSanggahBtn && canCurrentRoleSanggah(complaint));
    if (drawerSanggahBtn) {
      drawerSanggahBtn.hidden = !canSanggah;
      drawerSanggahBtn.dataset.ticket = complaint.id;
    }

    // Show Delete CTA for Admin only
    const canDelete = Boolean(drawerDeleteBtn && canCurrentRoleDeleteTicket());
    if (drawerDeleteBtn) {
      drawerDeleteBtn.hidden = !canDelete;
      drawerDeleteBtn.dataset.ticket = complaint.id;
    }

    if (drawerFooterActions) {
      drawerFooterActions.hidden = !canProcess && !canSanggah && !canDelete;
    }
  }

  function closeDrawerInteractionForm() {
    if (formDrawerInteraction) {
      formDrawerInteraction.reset();
      formDrawerInteraction.hidden = true;
    }
    if (btnDrawerToggleInteraction) {
      btnDrawerToggleInteraction.textContent = "+ Tambah Record";
    }
  }

  async function handleSubmitDrawerInteraction(event) {
    event.preventDefault();
    if (isSavingDrawerInteraction || !activeDrawerTicketId) return;
    const complaint = complaints.find((c) => c.id === activeDrawerTicketId);
    if (!complaint) return;

    const nik = Data.normalizeNik(complaint.nik);
    if (nik.length !== 16) {
      showToast("NIK pelapor pada tiket ini tidak valid.", "error");
      return;
    }

    const check = Data.validateInteractionEntry({
      staffName: inpDrawerContactName ? inpDrawerContactName.value : "",
      staffRole: inpDrawerContactRole ? inpDrawerContactRole.value : "kasi",
      unitDetail: inpDrawerContactUnit ? inpDrawerContactUnit.value : "",
      interactionDate: inpDrawerContactDate ? inpDrawerContactDate.value : "",
      notes: inpDrawerContactNotes ? inpDrawerContactNotes.value : ""
    });
    if (!check.ok) {
      showToast(check.message, "error");
      if (inpDrawerContactName) inpDrawerContactName.focus();
      return;
    }

    isSavingDrawerInteraction = true;
    const origText = btnDrawerSaveInteraction ? btnDrawerSaveInteraction.textContent : "";
    if (btnDrawerSaveInteraction) {
      btnDrawerSaveInteraction.disabled = true;
      btnDrawerSaveInteraction.textContent = "Menyimpan...";
    }

    try {
      const res = await Data.createInteractionsRemote({
        nik,
        complaintId: complaint.id,
        items: [check.value],
        source: "drawer_add",
        appendTicketLog: true
      });
      if (Array.isArray(res.items) && res.items.length > 0) {
        citizenInteractions = res.items.concat(citizenInteractions);
        refreshInteractionStaffSuggestions();
      }
      if (res.complaint) {
        const idx = complaints.findIndex((c) => c.id === complaint.id);
        if (idx !== -1) complaints[idx] = res.complaint;
      }
      closeDrawerInteractionForm();
      renderAll();
      showToast(
        `Record pihak terkait (${check.value.staffName} — ${check.value.staffRoleShort}) berhasil disimpan.`,
        "success"
      );
    } catch (err) {
      console.error("Failed to save drawer interaction:", err);
      showToast((err && err.message) || "Gagal menyimpan record pihak terkait.", "error");
    } finally {
      isSavingDrawerInteraction = false;
      if (btnDrawerSaveInteraction) {
        btnDrawerSaveInteraction.disabled = false;
        btnDrawerSaveInteraction.textContent = origText;
      }
    }
  }

  async function handleDeleteInteractionRecord(interactionId) {
    const cleanId = String(interactionId || "").trim();
    if (!cleanId || busyDeleteInteractionIds.has(cleanId)) return;
    const target = citizenInteractions.find((it) => it.id === cleanId);
    if (!target || !canDeleteInteractionRecord(target)) {
      showToast("Hanya Administrator atau pencatat asli yang dapat menghapus record ini.", "error");
      return;
    }

    busyDeleteInteractionIds.add(cleanId);
    renderAll();
    try {
      await Data.deleteInteractionRemote(cleanId);
      citizenInteractions = citizenInteractions.filter((it) => it.id !== cleanId);
      refreshInteractionStaffSuggestions();
      showToast(`Record "${target.staffName}" berhasil dihapus.`, "info");
    } catch (err) {
      console.error("Failed to delete interaction:", err);
      showToast((err && err.message) || "Gagal menghapus record pihak terkait.", "error");
    } finally {
      busyDeleteInteractionIds.delete(cleanId);
      renderAll();
    }
  }

  function openDetailDrawer(ticketId) {
    const complaint = complaints.find((c) => c.id === ticketId);
    const didMarkOpened = markComplaintOpened(complaint);
    closeDrawerInteractionForm();
    activeDrawerTicketId = ticketId;
    drawerDetail.hidden = false;
    syncBodyScrollLock();
    if (didMarkOpened) {
      renderAll();
    } else {
      renderDrawerContent(ticketId);
    }
  }

  function closeDetailDrawer() {
    closeDrawerInteractionForm();
    drawerDetail.hidden = true;
    activeDrawerTicketId = null;
    revokeDrawerObjectUrls();
    syncBodyScrollLock();
  }

  // ==========================================================================
  // Modal: Process / Escalation
  // ==========================================================================
  function getSelectedProcessAction() {
    const checked = document.querySelector('input[name="process-action"]:checked');
    return checked ? checked.value : "selesai";
  }

  function syncProcessChoiceUI() {
    const action = getSelectedProcessAction();
    choiceSelesai.classList.toggle("is-selected", action === "selesai");
    choiceEskalasi.classList.toggle("is-selected", action === "eskalasi");

    if (action === "eskalasi" && currentRole !== "kadin") {
      modalProcessTargetWrap.hidden = false;
      if (currentRole === "kabid") {
        modalProcessTarget.innerHTML = `
          <option value="Sekretaris Dinas">Sekretaris Dinas</option>
          <option value="Kepala Dinas">Kepala Dinas</option>
        `;
      } else if (currentRole === "sekretaris") {
        modalProcessTarget.innerHTML = `
          <option value="Kepala Dinas">Kepala Dinas</option>
        `;
      }
    } else {
      modalProcessTargetWrap.hidden = true;
      modalProcessTarget.innerHTML = "";
    }
  }

  function openModalProcess(ticketId) {
    const complaint = complaints.find((c) => c.id === ticketId);
    if (!complaint) return;

    if (markComplaintOpened(complaint)) {
      renderAll();
    }

    const isDisputed = complaint.status === "Disanggah";
    const openSanggah = isDisputed ? getOpenSanggah(complaint) : null;

    modalProcessId.value = complaint.id;
    modalProcessTicketId.textContent = complaint.id;
    if (modalProcessTitleText) {
      modalProcessTitleText.textContent = isDisputed
        ? "Tanggapi Sanggahan Tiket"
        : "Tindak Lanjut Keluhan";
    }

    const disputeCalloutHtml = openSanggah
      ? `
        <div class="process-dispute-callout">
          <strong>Sanggahan Pelapor · ${Data.escapeHtml(openSanggah.kategori)}</strong>
          <span>${Data.escapeHtml(openSanggah.alasan)}</span>
          ${
            openSanggah.bukti
              ? `<span>Bukti pendukung: ${Data.escapeHtml(openSanggah.bukti)}</span>`
              : ""
          }
          <span><em>Catatan: Tanggapan penyelesaian atas sanggahan ini bersifat final (sanggah hanya 1 kali per tiket).</em></span>
        </div>
      `
      : "";

    const allProcessAttachments = getAllTicketAttachments(complaint);
    const processAttachStripHtml =
      allProcessAttachments.length > 0
        ? `
          <div class="process-attachments-strip">
            <span class="process-attachments-label">Lampiran (${allProcessAttachments.length} file)</span>
            <div class="process-attachments-chips">
              ${allProcessAttachments
                .map(
                  (att) => `
                    <button
                      type="button"
                      class="process-attach-chip"
                      data-action="preview-attachment"
                      data-attachment-id="${Data.escapeHtml(att.id)}"
                      data-attachment-scope="saved"
                    >
                      <span>${Data.escapeHtml(String(att.label || att.ext || "FILE").toUpperCase())}</span>
                      <span>·</span>
                      <span>${Data.escapeHtml(att.originalName)}</span>
                    </button>
                  `
                )
                .join("")}
            </div>
          </div>
        `
        : "";

    modalProcessContext.innerHTML = `
      <div class="process-category-row">${getCategoryChipHtml(complaint, { useFullLabel: true })}</div>
      <div><strong>${Data.escapeHtml(complaint.pelapor)}</strong>${
        complaint.nik ? ` <span class="detail-mono">(${Data.escapeHtml(complaint.nik)})</span>` : ""
      } — ${Data.escapeHtml(complaint.detail)}</div>
      ${disputeCalloutHtml}
      ${processAttachStripHtml}
    `;
    modalProcessNote.value = "";
    updateProcessNoteCounter();
    clearPendingProcessInteractions();
    if (inpProcessContactRole) inpProcessContactRole.value = "bawahan_kabid";

    if (choiceSelesaiTitle && choiceSelesaiDesc && choiceEskalasiTitle && choiceEskalasiDesc) {
      if (isDisputed) {
        choiceSelesaiTitle.textContent = "Selesaikan & Jawab Sanggah (Final)";
        choiceSelesaiDesc.textContent = "Berikan tanggapan resmi terakhir dan tutup tiket secara final";
        choiceEskalasiTitle.textContent = "Eskalasi Sanggahan ke Atasan";
        choiceEskalasiDesc.textContent = "Teruskan peninjauan sanggah ke jenjang lebih tinggi";
      } else {
        choiceSelesaiTitle.textContent = "Selesaikan Keluhan";
        choiceSelesaiDesc.textContent = "Tandai tiket selesai ditangani";
        choiceEskalasiTitle.textContent = "Eskalasi ke Atasan";
        choiceEskalasiDesc.textContent = "Teruskan ke jenjang berikutnya";
      }
    }

    if (modalProcessNoteLabel) {
      modalProcessNoteLabel.textContent = isDisputed
        ? "Jawaban Resmi / Tindak Lanjut atas Sanggahan"
        : "Catatan Tindak Lanjut / Hasil Penanganan";
    }
    modalProcessNote.placeholder = isDisputed
      ? "Tuliskan klarifikasi, perbaikan di lapangan, atau alasan eskalasi atas keberatan pelapor..."
      : "Tuliskan tindakan yang telah diambil atau alasan eskalasi...";

    const isKadin = currentRole === "kadin";
    const selesaiRadio = choiceSelesai.querySelector("input");
    const eskalasiRadio = choiceEskalasi.querySelector("input");

    selesaiRadio.checked = true;
    choiceEskalasi.hidden = isKadin;
    eskalasiRadio.disabled = isKadin;

    if (isKadin) {
      modalProcessHint.textContent = isDisputed
        ? "Kepala Dinas adalah jenjang tertinggi; berikan tanggapan akhir untuk menyelesaikan sanggahan ini."
        : "Kepala Dinas adalah jenjang tertinggi; keluhan pada tahap ini diselesaikan langsung.";
      modalProcessHint.hidden = false;
    } else {
      modalProcessHint.hidden = true;
    }

    syncProcessChoiceUI();
    modalProcess.hidden = false;
    syncBodyScrollLock();
    modalProcessNote.focus();
  }

  function closeModalProcess() {
    modalProcess.hidden = true;
    syncBodyScrollLock();
  }

  async function handleProcessComplaint(event) {
    event.preventDefault();
    if (isProcessingComplaint) return;
    const ticketId = modalProcessId.value;
    const action = getSelectedProcessAction();
    const note = modalProcessNote.value.trim();
    const target = modalProcessTarget.value;

    const complaintIdx = complaints.findIndex((c) => c.id === ticketId);
    const complaint = complaintIdx >= 0 ? complaints[complaintIdx] : null;
    if (!complaint) return;

    const noteCheck = Data.validateTextLength
      ? Data.validateTextLength(modalProcessNote ? modalProcessNote.value : "", {
          label: "Catatan tindak lanjut",
          min: INPUT_LIMITS.processNoteMin,
          max: INPUT_LIMITS.processNoteMax
        })
      : { ok: Boolean(note), value: note, message: "Catatan tindak lanjut wajib diisi." };
    if (!noteCheck.ok) {
      showToast(noteCheck.message, "error");
      if (modalProcessNote) modalProcessNote.focus();
      return;
    }
    const cleanNote = noteCheck.value;

    const pendingProcessCapture = addPendingProcessInteraction({ silentIfEmpty: true });
    if (!pendingProcessCapture.ok) {
      return;
    }
    const involvedContacts = pendingProcessInteractions.slice();
    const involvedSuffix =
      involvedContacts.length > 0
        ? ` | Pihak yang dilibatkan: ${involvedContacts.map(formatInteractionSummaryLine).join(", ")}`
        : "";
    const effectiveLogNote = `${cleanNote}${involvedSuffix}`;

    const submitBtn = formProcess ? formProcess.querySelector('button[type="submit"]') : null;
    const origBtnText = submitBtn ? submitBtn.textContent : "";
    isProcessingComplaint = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
    }

    const previousSnapshot = JSON.parse(JSON.stringify(complaint));
    let successMsg = "";
    let successVariant = "success";

    try {
      const activeUser = getActiveUser();
      const roleMeta = Data.ROLE_META[currentRole];
      const roleLabel = roleMeta ? roleMeta.badge : currentRole;
      const isDisputed = complaint.status === "Disanggah";
      const openSanggah = isDisputed ? getOpenSanggah(complaint) : null;
      const nowFormatted = Data.formatDateTime();

      if (!complaint.openedBy || typeof complaint.openedBy !== "object") {
        complaint.openedBy = {};
      }
      if (!complaint.openedBy[currentRole]) {
        complaint.openedBy[currentRole] = { at: nowFormatted, actor: activeUser.name };
      }

      if (action === "selesai") {
        complaint.status = "Selesai";
        if (openSanggah) {
          openSanggah.status = "Ditanggapi";
          openSanggah.tanggapan = {
            time: nowFormatted,
            role: roleLabel,
            actor: activeUser.name,
            note: cleanNote
          };
          complaint.logs.push({
            type: "tanggapan_sanggah",
            time: nowFormatted,
            role: roleLabel,
            actor: activeUser.name,
            action: "Tanggapan Resmi & Penyelesaian Final Sanggah",
            note: `[JAWABAN SANGGAH · FINAL] ${effectiveLogNote}`
          });
          successMsg = `Sanggahan pada tiket ${complaint.id} berhasil ditanggapi secara final dan ditutup`;
          successVariant = "success";
        } else {
          complaint.logs.push({
            type: "selesai",
            time: nowFormatted,
            role: roleLabel,
            actor: activeUser.name,
            action: "Penyelesaian Keluhan",
            note: `[SELESAI] ${effectiveLogNote}`
          });
          successMsg = `Tiket ${complaint.id} berhasil diselesaikan`;
          successVariant = "success";
        }
      } else if (target) {
        complaint.posisiSaatIni = target;
        const nextHandlerRole = Data.getHandlerRoleKey ? Data.getHandlerRoleKey(target) : "";
        if (nextHandlerRole && complaint.openedBy) {
          delete complaint.openedBy[nextHandlerRole];
        }
        if (openSanggah) {
          openSanggah.tujuan = target;
          complaint.logs.push({
            type: "eskalasi",
            time: nowFormatted,
            role: roleLabel,
            actor: activeUser.name,
            action: `Eskalasi Sanggah ke ${target}`,
            note: `[ESKALASI SANGGAH] ${effectiveLogNote}`
          });
          successMsg = `Sanggahan pada tiket ${complaint.id} dieskalasi ke ${target}`;
          successVariant = "info";
        } else {
          complaint.logs.push({
            type: "eskalasi",
            time: nowFormatted,
            role: roleLabel,
            actor: activeUser.name,
            action: `Eskalasi ke ${target}`,
            note: `[ESKALASI] ${effectiveLogNote}`
          });
          successMsg = `Tiket ${complaint.id} berhasil dieskalasi ke ${target}`;
          successVariant = "info";
        }
      }

      const updatedRow = await Data.updateComplaintRemote(complaint);
      complaints[complaintIdx] = updatedRow;

      if (involvedContacts.length > 0 && Data.normalizeNik(updatedRow.nik).length === 16) {
        try {
          const savedRes = await Data.createInteractionsRemote({
            nik: updatedRow.nik,
            complaintId: updatedRow.id,
            items: involvedContacts,
            source: "process_ticket",
            appendTicketLog: false
          });
          if (Array.isArray(savedRes.items) && savedRes.items.length > 0) {
            citizenInteractions = savedRes.items.concat(citizenInteractions);
            refreshInteractionStaffSuggestions();
          }
        } catch (contactErr) {
          console.error("Failed to save process involved contacts:", contactErr);
          showToast(
            "Tindak lanjut tersimpan, namun gagal menyimpan daftar pihak yang dilibatkan.",
            "error"
          );
        }
      }

      clearPendingProcessInteractions();
      closeModalProcess();
      renderAll();
      if (successMsg) showToast(successMsg, successVariant);
      if (action === "eskalasi" && target) {
        triggerUnitTicketEmailNotification({
          ticketId: updatedRow.id,
          eventType: openSanggah ? "sanggah_escalation" : "escalation",
          actionNote: cleanNote
        });
      }
    } catch (err) {
      complaints[complaintIdx] = previousSnapshot;
      console.error("Failed to process complaint:", err);
      showToast("Gagal menyimpan tindak lanjut ke server lokal. Silakan coba lagi.", "error");
    } finally {
      isProcessingComplaint = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origBtnText;
      }
    }
  }

  // ==========================================================================
  // Modal: Ajukan Sanggah Tiket (Petugas Loket)
  // ==========================================================================
  function getSanggahRoutingOptions(complaint) {
    const lastHolder = String(complaint.posisiSaatIni || "");
    if (isKabidHolder(lastHolder)) {
      return {
        hint: "Jawaban sebelumnya diberikan oleh Kabid. Disarankan meneruskan sanggahan ke Sekretaris Dinas agar ditinjau secara objektif di jenjang lebih tinggi.",
        options: [
          { value: "Sekretaris Dinas", label: "Sekretaris Dinas (Disarankan · Naik 1 jenjang)" },
          { value: "Kepala Dinas", label: "Kepala Dinas (Eskalasi langsung pimpinan)" },
          { value: "Kabid", label: "Kabid (Tinjau ulang oleh Kabid)" }
        ]
      };
    }
    if (lastHolder === "Sekretaris Dinas") {
      return {
        hint: "Jawaban sebelumnya diberikan oleh Sekretaris Dinas. Disarankan meneruskan sanggahan ke Kepala Dinas.",
        options: [
          { value: "Kepala Dinas", label: "Kepala Dinas (Disarankan · Jenjang tertinggi)" },
          { value: "Sekretaris Dinas", label: "Sekretaris Dinas (Tinjau ulang)" }
        ]
      };
    }
    if (lastHolder === "Kepala Dinas") {
      return {
        hint: "Jawaban sebelumnya merupakan keputusan Kepala Dinas. Sanggahan diteruskan kembali untuk peninjauan ulang oleh Kepala Dinas.",
        options: [
          { value: "Kepala Dinas", label: "Kepala Dinas (Peninjauan ulang keputusan pimpinan)" }
        ]
      };
    }
    return {
      hint: "Pilih pejabat penangan yang berwenang meninjau ulang keberatan pelapor.",
      options: [
        { value: "Sekretaris Dinas", label: "Sekretaris Dinas (Disarankan)" },
        { value: "Kepala Dinas", label: "Kepala Dinas" },
        { value: "Kabid", label: "Kabid" }
      ]
    };
  }

  function openModalSanggah(ticketId) {
    const complaint = complaints.find((c) => c.id === ticketId);
    if (!complaint || !modalSanggah) return;

    if (currentRole !== "petugas") {
      showToast("Pengajuan sanggah masyarakat dicatat melalui peran Petugas Loket.", "error");
      return;
    }
    if (complaint.status !== "Selesai") {
      showToast("Sanggah hanya dapat diajukan pada tiket yang sudah berstatus Selesai.", "error");
      return;
    }

    if (hasBeenDisputed(complaint)) {
      showToast("Tiket ini sudah pernah disanggah. Pengajuan sanggah hanya diperbolehkan 1 kali per tiket.", "error");
      return;
    }

    const lastRes = getLastResolutionLog(complaint);
    const routing = getSanggahRoutingOptions(complaint);
    const categories = Array.isArray(Data.SANGGAH_CATEGORIES)
      ? Data.SANGGAH_CATEGORIES
      : ["Masalah belum terselesaikan di lapangan", "Jawaban tidak sesuai dengan keluhan", "Lainnya"];

    modalSanggahId.value = complaint.id;
    modalSanggahTicketId.textContent = complaint.id;
    if (modalSanggahRound) {
      modalSanggahRound.textContent = "Kesempatan 1x";
    }

    const prevAnswerBlock = lastRes
      ? `
        <div class="sanggah-prev-answer">
          <span class="sanggah-quote-label">Jawaban Terakhir yang Disanggah</span>
          <span class="sanggah-prev-meta">${Data.escapeHtml(formatActorRoleLabel(lastRes.actor, lastRes.role))} · ${Data.escapeHtml(lastRes.time)}</span>
          <div class="sanggah-quote-text">${Data.escapeHtml(lastRes.note)}</div>
        </div>
      `
      : "";

    modalSanggahContext.innerHTML = `
      <div class="process-category-row">${getCategoryChipHtml(complaint, { useFullLabel: true })}</div>
      <div>
        <strong>${Data.escapeHtml(complaint.pelapor)}</strong>${
          complaint.nik ? ` <span class="detail-mono">(${Data.escapeHtml(complaint.nik)})</span>` : ""
        } — ${Data.escapeHtml(complaint.detail)}
      </div>
      ${prevAnswerBlock}
    `;

    inpSanggahKategori.innerHTML = categories
      .map((cat) => `<option value="${Data.escapeHtml(cat)}">${Data.escapeHtml(cat)}</option>`)
      .join("");
    inpSanggahWaktu.value = getLocalDateTimeInputValue();
    inpSanggahTujuan.innerHTML = routing.options
      .map((opt) => `<option value="${Data.escapeHtml(opt.value)}">${Data.escapeHtml(opt.label)}</option>`)
      .join("");
    if (modalSanggahRoutingHint) {
      modalSanggahRoutingHint.textContent = routing.hint;
    }
    inpSanggahAlasan.value = "";
    inpSanggahBukti.value = "";
    updateSanggahCounters();
    sanggahUploader.clear();
    if (chkConfirmSanggahOnce) {
      chkConfirmSanggahOnce.checked = false;
    }

    modalSanggah.hidden = false;
    syncBodyScrollLock();
    inpSanggahAlasan.focus();
  }

  function closeModalSanggah() {
    if (modalSanggah) modalSanggah.hidden = true;
    sanggahUploader.clear();
    syncBodyScrollLock();
  }

  async function handleSubmitSanggah(event) {
    event.preventDefault();
    if (isSubmittingSanggah) return;
    const ticketId = modalSanggahId.value;
    const kategori = inpSanggahKategori.value;
    const waktuRaw = inpSanggahWaktu.value;
    const tujuan = inpSanggahTujuan.value;
    const alasan = inpSanggahAlasan.value.trim();
    const bukti = inpSanggahBukti.value.trim();

    if (currentRole !== "petugas") {
      showToast("Hanya Petugas Loket yang dapat mencatat sanggah masyarakat.", "error");
      return;
    }

    const complaintIdx = complaints.findIndex((c) => c.id === ticketId);
    const complaint = complaintIdx >= 0 ? complaints[complaintIdx] : null;
    if (!complaint) return;

    if (complaint.status !== "Selesai") {
      showToast("Tiket ini tidak lagi berstatus Selesai.", "error");
      closeModalSanggah();
      return;
    }

    if (hasBeenDisputed(complaint)) {
      showToast("Tiket ini sudah pernah disanggah. Pengajuan sanggah hanya diperbolehkan 1 kali per tiket.", "error");
      closeModalSanggah();
      return;
    }

    const alasanCheck = Data.validateTextLength
      ? Data.validateTextLength(inpSanggahAlasan ? inpSanggahAlasan.value : "", {
          label: "Uraian keberatan",
          min: INPUT_LIMITS.sanggahAlasanMin,
          max: INPUT_LIMITS.sanggahAlasanMax
        })
      : {
          ok: alasan.length >= INPUT_LIMITS.sanggahAlasanMin,
          value: alasan,
          message: "Mohon tuliskan uraian keberatan masyarakat secara jelas (minimal 10 karakter)."
        };
    if (!alasanCheck.ok) {
      showToast(alasanCheck.message, "error");
      inpSanggahAlasan.focus();
      return;
    }

    const buktiCheck = Data.validateTextLength
      ? Data.validateTextLength(inpSanggahBukti ? inpSanggahBukti.value : "", {
          label: "Catatan bukti pendukung",
          min: 0,
          max: INPUT_LIMITS.sanggahBuktiMax,
          optional: true
        })
      : { ok: true, value: bukti };
    if (!buktiCheck.ok) {
      showToast(buktiCheck.message, "error");
      if (inpSanggahBukti) inpSanggahBukti.focus();
      return;
    }
    const cleanAlasan = alasanCheck.value;
    const cleanBukti = buktiCheck.value;

    if (chkConfirmSanggahOnce && !chkConfirmSanggahOnce.checked) {
      showToast("Mohon centang konfirmasi ketentuan sanggah 1 kali terlebih dahulu.", "error");
      chkConfirmSanggahOnce.focus();
      return;
    }

    const submitBtn = formSanggah ? formSanggah.querySelector('button[type="submit"]') : null;
    const origBtnText = submitBtn ? submitBtn.textContent : "";
    isSubmittingSanggah = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Mengirim...";
    }

    const previousSnapshot = JSON.parse(JSON.stringify(complaint));
    const uploadedStoragePaths = [];

    try {
      if (!Array.isArray(complaint.sanggahan)) {
        complaint.sanggahan = [];
      }

      const waktuFormatted = waktuRaw ? waktuRaw.replace("T", " ") : Data.formatDateTime();
      const activeUser = getActiveUser();
      const lastRes = getLastResolutionLog(complaint);

      const savedSanggahAttachments = [];
      if (Attachments && pendingSanggahFiles.length > 0) {
        for (let i = 0; i < pendingSanggahFiles.length; i += 1) {
          const entry = pendingSanggahFiles[i];
          const uploadedMeta = await Attachments.uploadAttachment(entry.meta, entry.blob, {
            ticketId: complaint.id,
            scope: "sanggah"
          });
          if (uploadedMeta.storagePath) {
            uploadedStoragePaths.push(uploadedMeta.storagePath);
          }
          savedSanggahAttachments.push(uploadedMeta);
        }
      }

      const sanggahEntry = {
        ke: 1,
        waktu: waktuFormatted,
        kategori,
        alasan: cleanAlasan,
        bukti: cleanBukti,
        attachments: savedSanggahAttachments,
        jawabanDisanggah: lastRes,
        tujuan,
        petugas: activeUser.name,
        status: "Menunggu Tanggapan",
        tanggapan: null
      };

      complaint.sanggahan.push(sanggahEntry);
      complaint.status = "Disanggah";
      complaint.posisiSaatIni = tujuan;
      if (!complaint.openedBy || typeof complaint.openedBy !== "object") {
        complaint.openedBy = {};
      }
      const sanggahTargetRole = Data.getHandlerRoleKey ? Data.getHandlerRoleKey(tujuan) : "";
      if (sanggahTargetRole) {
        delete complaint.openedBy[sanggahTargetRole];
      }

      const buktiParts = [];
      if (cleanBukti) buktiParts.push(`Bukti: ${cleanBukti}`);
      if (savedSanggahAttachments.length > 0) {
        buktiParts.push(`${savedSanggahAttachments.length} lampiran bukti terverifikasi`);
      }
      const buktiSuffix = buktiParts.length > 0 ? ` · ${buktiParts.join("; ")}` : "";
      complaint.logs.push({
        type: "sanggah",
        time: Data.formatDateTime(),
        role: "Petugas Loket",
        actor: activeUser.name,
        action: `Pengajuan Sanggah ke ${tujuan}`,
        note: `[SANGGAH · ${kategori}] ${cleanAlasan}${buktiSuffix}`
      });

      const updatedRow = await Data.updateComplaintRemote(complaint);
      complaints[complaintIdx] = updatedRow;

      if (savedSanggahAttachments.length > 0 && Attachments && typeof Attachments.registerAttachments === "function") {
        try {
          await Attachments.registerAttachments(updatedRow.id, "sanggah", savedSanggahAttachments);
        } catch (metaErr) {
          console.error("Failed to insert sanggah attachment index rows:", metaErr);
        }
      }

      closeModalSanggah();
      clearDuplicateTicketWarning();
      if (currentPage === "create" && inpNik && Data.normalizeNik(inpNik.value).length === 16) {
        performNikSearch(false, { silent: true });
      }
      renderAll();

      showToast(
        `Sanggahan untuk tiket ${updatedRow.id} berhasil diajukan ke ${tujuan}`,
        "success"
      );
      triggerUnitTicketEmailNotification({
        ticketId: updatedRow.id,
        eventType: "sanggah",
        actionNote: `[${kategori}] ${cleanAlasan}`
      });
    } catch (err) {
      complaints[complaintIdx] = previousSnapshot;
      if (uploadedStoragePaths.length > 0 && Attachments && typeof Attachments.deleteStoragePaths === "function") {
        await Attachments.deleteStoragePaths(uploadedStoragePaths);
      }
      console.error("Failed to submit sanggah:", err);
      showToast(
        (err && err.message) || "Gagal menyimpan sanggahan ke server lokal. Silakan coba lagi.",
        "error"
      );
    } finally {
      isSubmittingSanggah = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origBtnText;
      }
    }
  }

  // ==========================================================================
  // Modal: Admin Role Access Management
  // ==========================================================================
  function openModalUser(roleId = null) {
    if (roleId === null) return;
    const existing = users.find((u) => u.id === roleId);
    if (!existing) return;
    const meta = Data.ROLE_META[existing.role] || Data.ROLE_META.petugas;
    const isAdminEntry = existing.role === "admin";

    modalUserTitle.textContent = "Pengaturan Peran";
    userEditId.value = String(existing.id);
    if (roleEditName) roleEditName.textContent = meta.badge;
    if (roleEditDesc) roleEditDesc.textContent = meta.subtext;
    inpUserActive.value = isAdminEntry || existing.active ? "true" : "false";
    inpUserActive.disabled = isAdminEntry;
    if (roleEditHint) roleEditHint.hidden = !isAdminEntry;
    if (btnSaveRole) btnSaveRole.disabled = isAdminEntry;

    modalUser.hidden = false;
    syncBodyScrollLock();
    if (!isAdminEntry) {
      inpUserActive.focus();
    }
  }

  function closeModalUser() {
    modalUser.hidden = true;
    syncBodyScrollLock();
  }

  async function handleSaveUser(event) {
    event.preventDefault();
    if (isSavingRole) return;
    const editId = userEditId.value ? parseInt(userEditId.value, 10) : null;
    if (editId === null) return;

    const target = users.find((u) => u.id === editId);
    if (!target) return;

    const meta = Data.ROLE_META[target.role];
    const roleLabel = meta ? meta.badge : target.role;

    if (target.role === "admin") {
      target.active = true;
      closeModalUser();
      return;
    }

    const nextActive = inpUserActive.value === "true";
    const prevActive = target.active;
    isSavingRole = true;
    if (btnSaveRole) btnSaveRole.disabled = true;

    try {
      await Data.updateRoleActive(target.role, nextActive);
      target.active = nextActive;
      if (currentRole === "admin" && typeof Data.fetchAccounts === "function") {
        try {
          personnelAccounts = await Data.fetchAccounts();
          accountsLastLoadedAt = Date.now();
        } catch (_) {
          // Ignore transient refresh error; role status already saved
        }
      }
      loadAccountStatus({ silent: true });
      closeModalUser();
      renderAll();
      showToast(
        `Status akses peran ${roleLabel} diperbarui menjadi ${target.active ? "Aktif" : "Nonaktif"}`,
        "success"
      );
    } catch (err) {
      target.active = prevActive;
      console.error("Failed to update role status:", err);
      showToast("Gagal memperbarui status peran di server lokal.", "error");
    } finally {
      isSavingRole = false;
      if (btnSaveRole) btnSaveRole.disabled = false;
    }
  }

  // ==========================================================================
  // Modals: Admin Personnel Account Edit, Force Logout & Delete Confirmation
  // ==========================================================================
  function setEditAccountError(message) {
    if (!editAccountError) return;
    const text = String(message || "").trim();
    if (!text) {
      editAccountError.hidden = true;
      editAccountError.textContent = "";
    } else {
      editAccountError.textContent = text;
      editAccountError.hidden = false;
    }
  }

  function syncEditAccountDivisionWarning() {
    if (!editAccountDivisionWarning || !inpEditAccountRole) return;
    const selectedRole = inpEditAccountRole.value;
    if (!selectedRole || isDivisionActive(selectedRole)) {
      editAccountDivisionWarning.hidden = true;
      editAccountDivisionWarning.innerHTML = "";
      return;
    }
    const roleLabel =
      (Data.ROLE_META[selectedRole] && Data.ROLE_META[selectedRole].badge) || selectedRole;
    editAccountDivisionWarning.innerHTML = `
      <div class="inline-alert-title">Divisi ${Data.escapeHtml(roleLabel)} sedang nonaktif</div>
      <div>Personel di divisi ini belum dapat masuk ke sistem sampai status akses divisinya diaktifkan kembali.</div>
    `;
    editAccountDivisionWarning.hidden = false;
  }

  function renderEditAccountContext(acc) {
    if (!acc) return;
    const roleLabel = (Data.ROLE_META[acc.role] && Data.ROLE_META[acc.role].badge) || acc.role;
    const sessionLine =
      acc.activeSessions > 0
        ? `Sedang login (${acc.activeSessions} sesi aktif${
            acc.lastSeenAt ? ` · terakhir ${formatAccountCreatedAt(acc.lastSeenAt)}` : ""
          })`
        : "Tidak ada sesi aktif saat ini";

    if (editAccountContext) {
      editAccountContext.innerHTML = `
        <div><strong>${Data.escapeHtml(acc.username)}</strong> · ${Data.escapeHtml(roleLabel)}</div>
        <div class="cell-secondary">Terdaftar ${Data.escapeHtml(formatAccountCreatedAt(acc.createdAt))} · ${Data.escapeHtml(sessionLine)}</div>
      `;
    }

    if (btnEditAccountForceLogout) {
      const hasSessions = acc.activeSessions > 0;
      btnEditAccountForceLogout.hidden = !hasSessions;
      btnEditAccountForceLogout.disabled = isForcingAccountLogout || !hasSessions;
      btnEditAccountForceLogout.textContent = hasSessions
        ? `Keluarkan Sesi (${acc.activeSessions})`
        : "Keluarkan Sesi";
    }
  }

  function resetAccountPasswordRevealUI(acc = null) {
    revealedAccountPassword = "";
    isAccountPasswordVisible = false;
    isRevealingAccountPassword = false;

    if (editAccountPasswordDisplay) {
      if (acc && acc.canRevealPassword === false) {
        editAccountPasswordDisplay.textContent = "Belum tersimpan (akun lama)";
        editAccountPasswordDisplay.classList.remove("is-masked");
        editAccountPasswordDisplay.classList.add("is-unavailable");
      } else {
        editAccountPasswordDisplay.textContent = "••••••••";
        editAccountPasswordDisplay.classList.add("is-masked");
        editAccountPasswordDisplay.classList.remove("is-unavailable");
      }
    }

    if (btnRevealAccountPassword) {
      btnRevealAccountPassword.disabled = Boolean(acc && acc.canRevealPassword === false);
      btnRevealAccountPassword.textContent = "Lihat Sandi";
    }

    if (btnCopyAccountPassword) {
      btnCopyAccountPassword.hidden = true;
      btnCopyAccountPassword.textContent = "Salin";
    }

    if (editAccountPasswordNote) {
      editAccountPasswordNote.textContent =
        acc && acc.canRevealPassword === false
          ? "Akun ini dibuat sebelum fitur cek kata sandi aktif. Isi kolom Reset Kata Sandi di bawah agar kata sandinya tersimpan dan dapat dilihat."
          : "Klik Lihat Sandi untuk mengecek kata sandi akun ini.";
    }
  }

  async function handleToggleRevealAccountPassword() {
    if (currentRole !== "admin" || isRevealingAccountPassword || !editAccountId) return;
    const accId = Number(editAccountId.value);
    if (!Number.isFinite(accId) || accId <= 0) return;

    if (isAccountPasswordVisible) {
      isAccountPasswordVisible = false;
      if (editAccountPasswordDisplay) {
        editAccountPasswordDisplay.textContent = "••••••••";
        editAccountPasswordDisplay.classList.add("is-masked");
        editAccountPasswordDisplay.classList.remove("is-unavailable");
      }
      if (btnRevealAccountPassword) btnRevealAccountPassword.textContent = "Lihat Sandi";
      if (btnCopyAccountPassword) btnCopyAccountPassword.hidden = true;
      return;
    }

    if (revealedAccountPassword) {
      isAccountPasswordVisible = true;
      if (editAccountPasswordDisplay) {
        editAccountPasswordDisplay.textContent = revealedAccountPassword;
        editAccountPasswordDisplay.classList.remove("is-masked", "is-unavailable");
      }
      if (btnRevealAccountPassword) btnRevealAccountPassword.textContent = "Sembunyikan";
      if (btnCopyAccountPassword) btnCopyAccountPassword.hidden = false;
      return;
    }

    if (typeof Data.revealAccountPasswordRemote !== "function") return;
    isRevealingAccountPassword = true;
    if (btnRevealAccountPassword) {
      btnRevealAccountPassword.disabled = true;
      btnRevealAccountPassword.textContent = "Memuat...";
    }

    try {
      const res = await Data.revealAccountPasswordRemote(accId);
      // Guard against modal closed or switched while fetching
      if (!modalEditAccount || modalEditAccount.hidden || Number(editAccountId.value) !== accId) {
        return;
      }
      if (res && res.available && res.password) {
        revealedAccountPassword = res.password;
        isAccountPasswordVisible = true;
        if (editAccountPasswordDisplay) {
          editAccountPasswordDisplay.textContent = revealedAccountPassword;
          editAccountPasswordDisplay.classList.remove("is-masked", "is-unavailable");
        }
        if (btnRevealAccountPassword) {
          btnRevealAccountPassword.disabled = false;
          btnRevealAccountPassword.textContent = "Sembunyikan";
        }
        if (btnCopyAccountPassword) btnCopyAccountPassword.hidden = false;
        if (editAccountPasswordNote) {
          editAccountPasswordNote.textContent = "Kata sandi ditampilkan khusus untuk Administrator.";
        }
      } else {
        if (editAccountPasswordDisplay) {
          editAccountPasswordDisplay.textContent = "Belum tersimpan (akun lama)";
          editAccountPasswordDisplay.classList.remove("is-masked");
          editAccountPasswordDisplay.classList.add("is-unavailable");
        }
        if (btnRevealAccountPassword) {
          btnRevealAccountPassword.disabled = true;
          btnRevealAccountPassword.textContent = "Lihat Sandi";
        }
        if (btnCopyAccountPassword) btnCopyAccountPassword.hidden = true;
        if (editAccountPasswordNote) {
          editAccountPasswordNote.textContent =
            (res && res.message) ||
            "Kata sandi akun lama belum tersimpan di brankas. Gunakan Reset Kata Sandi di bawah.";
        }
      }
    } catch (err) {
      if (btnRevealAccountPassword) {
        btnRevealAccountPassword.disabled = false;
        btnRevealAccountPassword.textContent = "Lihat Sandi";
      }
      showToast((err && err.message) || "Gagal mengecek kata sandi akun.", "error");
    } finally {
      isRevealingAccountPassword = false;
    }
  }

  function copyPlainTextReliable(text) {
    const str = String(text ?? "");
    if (!str) return Promise.resolve(false);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(str).then(
        () => true,
        () => fallbackCopyPlainText(str)
      );
    }
    return Promise.resolve(fallbackCopyPlainText(str));
  }

  function fallbackCopyPlainText(str) {
    const temp = document.createElement("textarea");
    temp.value = str;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.top = "-9999px";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();
    temp.setSelectionRange(0, str.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    temp.remove();
    return ok;
  }

  function handleCopyAccountPassword() {
    if (!revealedAccountPassword) return;
    copyPlainTextReliable(revealedAccountPassword).then((ok) => {
      if (ok) {
        showToast("Kata sandi akun disalin ke clipboard.", "success");
        if (btnCopyAccountPassword) {
          btnCopyAccountPassword.textContent = "Tersalin";
          setTimeout(() => {
            if (btnCopyAccountPassword) btnCopyAccountPassword.textContent = "Salin";
          }, 1800);
        }
      } else {
        showToast("Gagal menyalin otomatis. Silakan blok dan salin secara manual.", "info");
      }
    });
  }

  function openModalEditAccount(accountId, { autoRevealPassword = false } = {}) {
    if (currentRole !== "admin" || !modalEditAccount) return;
    const numericId = Number(accountId);
    const acc = personnelAccounts.find((a) => a.id === numericId);
    if (!acc) return;

    if (editAccountId) editAccountId.value = String(acc.id);
    if (inpEditAccountUsername) inpEditAccountUsername.value = acc.username || "";
    syncAdminAccountRoleSelects(acc);
    if (inpEditAccountRole) inpEditAccountRole.value = acc.role || "petugas";
    if (inpEditAccountActive) inpEditAccountActive.value = acc.active ? "true" : "false";
    if (inpEditAccountPassword) inpEditAccountPassword.value = "";
    resetAccountPasswordRevealUI(acc);
    setEditAccountError("");
    renderEditAccountContext(acc);
    syncEditAccountDivisionWarning();

    modalEditAccount.hidden = false;
    syncBodyScrollLock();

    if (autoRevealPassword && acc.canRevealPassword !== false) {
      handleToggleRevealAccountPassword();
      if (btnRevealAccountPassword) btnRevealAccountPassword.focus();
    } else if (inpEditAccountUsername) {
      inpEditAccountUsername.focus();
      inpEditAccountUsername.select();
    }
  }

  function closeModalEditAccount() {
    if (!modalEditAccount) return;
    modalEditAccount.hidden = true;
    if (editAccountId) editAccountId.value = "";
    if (inpEditAccountPassword) inpEditAccountPassword.value = "";
    resetAccountPasswordRevealUI(null);
    setEditAccountError("");
    syncBodyScrollLock();
  }

  async function handleSaveEditAccount(event) {
    event.preventDefault();
    if (currentRole !== "admin" || isSavingAccountEdit || !editAccountId) return;

    const accId = Number(editAccountId.value);
    const existing = personnelAccounts.find((a) => a.id === accId);
    if (!existing) {
      closeModalEditAccount();
      return;
    }

    const rawName = inpEditAccountUsername ? inpEditAccountUsername.value : "";
    const check = Data.validateUsername
      ? Data.validateUsername(rawName)
      : { ok: rawName.trim().length >= 2, value: rawName.trim(), message: "Nama minimal 2 karakter." };
    if (!check.ok) {
      setEditAccountError(check.message);
      if (inpEditAccountUsername) inpEditAccountUsername.focus();
      return;
    }

    const nextRole = inpEditAccountRole ? inpEditAccountRole.value : existing.role;
    const allowedRoles = ["petugas", "kabid", "sekretaris", "kadin"];
    if (!allowedRoles.includes(nextRole)) {
      setEditAccountError("Pilih divisi yang valid (bukan Admin).");
      return;
    }

    if (nextRole !== existing.role) {
      const targetQuota = getDivisionQuotaInfo(nextRole, accId);
      if (targetQuota.isFull) {
        const targetLabel = (Data.ROLE_META[nextRole] && Data.ROLE_META[nextRole].badge) || nextRole;
        setEditAccountError(
          `Kuota akun untuk divisi ${targetLabel} sudah penuh (maksimal ${targetQuota.limit} akun). Hapus atau pindahkan akun lama terlebih dahulu.`
        );
        return;
      }
    }

    const nextActive = inpEditAccountActive ? inpEditAccountActive.value === "true" : existing.active;
    const rawNewPassword = inpEditAccountPassword ? inpEditAccountPassword.value : "";
    const hasNewPassword = rawNewPassword.length > 0;
    if (hasNewPassword && Data.validateAccountPassword) {
      const passCheck = Data.validateAccountPassword(rawNewPassword);
      if (!passCheck.ok) {
        setEditAccountError(passCheck.message);
        if (inpEditAccountPassword) inpEditAccountPassword.focus();
        return;
      }
    }

    const noChanges =
      check.value === existing.username &&
      nextRole === existing.role &&
      nextActive === existing.active &&
      !hasNewPassword;

    if (noChanges) {
      closeModalEditAccount();
      showToast("Tidak ada perubahan pada akun personel.", "info");
      return;
    }

    setEditAccountError("");
    isSavingAccountEdit = true;
    const origText = btnSaveEditAccount ? btnSaveEditAccount.textContent : "";
    if (btnSaveEditAccount) {
      btnSaveEditAccount.disabled = true;
      btnSaveEditAccount.textContent = "Menyimpan...";
    }

    try {
      const updatePayload = {
        username: check.value,
        role: nextRole,
        active: nextActive
      };
      if (hasNewPassword) {
        updatePayload.password = rawNewPassword;
      }
      const result = await Data.updateAccountRemote(accId, updatePayload);
      const updated = result && result.account ? result.account : null;
      const idx = personnelAccounts.findIndex((a) => a.id === accId);
      if (idx !== -1 && updated) {
        personnelAccounts[idx] = updated;
      }

      closeModalEditAccount();
      renderSidebarAndTopbar();
      renderUsersPage();
      loadAccountStatus({ silent: true });

      const roleLabel =
        (Data.ROLE_META[nextRole] && Data.ROLE_META[nextRole].badge) || nextRole;
      const parts = [];
      if (result.roleChanged) {
        parts.push(`dipindahkan ke ${roleLabel}`);
      }
      if (result.passwordChanged) {
        parts.push("kata sandi diperbarui");
      }
      if (nextActive !== existing.active) {
        parts.push(nextActive ? "diaktifkan" : "dinonaktifkan");
      }
      if (result.sessionsRevoked > 0) {
        parts.push(`${result.sessionsRevoked} sesi aktif dikeluarkan`);
      }
      const suffix = parts.length > 0 ? ` (${parts.join(", ")})` : "";
      showToast(`Akun "${updated ? updated.username : check.value}" berhasil diperbarui${suffix}.`, "success");
    } catch (err) {
      const msg = (err && err.message) || "Gagal memperbarui akun personel.";
      setEditAccountError(msg);
      showToast(msg, "error");
    } finally {
      isSavingAccountEdit = false;
      if (btnSaveEditAccount) {
        btnSaveEditAccount.disabled = false;
        btnSaveEditAccount.textContent = origText;
      }
    }
  }

  async function handleForceLogoutAccount() {
    if (currentRole !== "admin" || isForcingAccountLogout || !editAccountId) return;
    const accId = Number(editAccountId.value);
    const existing = personnelAccounts.find((a) => a.id === accId);
    if (!existing) return;

    isForcingAccountLogout = true;
    setEditAccountError("");
    if (btnEditAccountForceLogout) {
      btnEditAccountForceLogout.disabled = true;
      btnEditAccountForceLogout.textContent = "Mengeluarkan...";
    }

    try {
      const result = await Data.forceLogoutAccountRemote(accId);
      const updated = result && result.account ? result.account : null;
      const idx = personnelAccounts.findIndex((a) => a.id === accId);
      if (idx !== -1 && updated) {
        personnelAccounts[idx] = updated;
      }
      renderEditAccountContext(updated || existing);
      renderUsersPage();
      loadAccountStatus({ silent: true });

      if (result.revokedCount > 0) {
        showToast(
          `${result.revokedCount} sesi aktif untuk "${existing.username}" berhasil dikeluarkan.`,
          "success"
        );
      } else {
        showToast(`Tidak ada sesi aktif untuk "${existing.username}".`, "info");
      }
    } catch (err) {
      const msg = (err && err.message) || "Gagal mengeluarkan sesi aktif akun.";
      setEditAccountError(msg);
      showToast(msg, "error");
    } finally {
      isForcingAccountLogout = false;
      const latest = personnelAccounts.find((a) => a.id === accId);
      if (latest) {
        renderEditAccountContext(latest);
      }
    }
  }

  function openModalDeleteAccount(accountId) {
    if (currentRole !== "admin" || !modalDeleteAccount) return;
    const numericId = Number(accountId);
    const acc = personnelAccounts.find((a) => a.id === numericId);
    if (!acc) return;

    const roleLabel = (Data.ROLE_META[acc.role] && Data.ROLE_META[acc.role].badge) || acc.role;
    const statusText = acc.active ? "Aktif" : "Nonaktif";
    const sessionText =
      acc.activeSessions > 0 ? ` · ${acc.activeSessions} sesi sedang login` : "";

    if (deleteAccountTargetId) deleteAccountTargetId.value = String(acc.id);
    if (modalDeleteAccountContext) {
      modalDeleteAccountContext.innerHTML = `
        <div><strong>${Data.escapeHtml(acc.username)}</strong></div>
        <div class="cell-secondary">Divisi ${Data.escapeHtml(roleLabel)} · Status ${Data.escapeHtml(statusText)}${Data.escapeHtml(sessionText)}</div>
      `;
    }

    modalDeleteAccount.hidden = false;
    syncBodyScrollLock();
    const cancelBtn = modalDeleteAccount.querySelector('.btn-secondary[data-action="close-modal"]');
    if (cancelBtn) cancelBtn.focus();
  }

  function closeModalDeleteAccount() {
    if (!modalDeleteAccount) return;
    modalDeleteAccount.hidden = true;
    if (deleteAccountTargetId) deleteAccountTargetId.value = "";
    syncBodyScrollLock();
  }

  async function handleConfirmDeleteAccount() {
    if (currentRole !== "admin" || isDeletingAccount || !deleteAccountTargetId) return;
    const accId = Number(deleteAccountTargetId.value);
    const target = personnelAccounts.find((a) => a.id === accId);
    if (!target) {
      closeModalDeleteAccount();
      return;
    }

    isDeletingAccount = true;
    const origText = btnConfirmDeleteAccount ? btnConfirmDeleteAccount.textContent : "";
    if (btnConfirmDeleteAccount) {
      btnConfirmDeleteAccount.disabled = true;
      btnConfirmDeleteAccount.textContent = "Menghapus...";
    }

    try {
      const result = await Data.deleteAccountRemote(accId);
      personnelAccounts = personnelAccounts.filter((a) => a.id !== accId);
      if (modalEditAccount && !modalEditAccount.hidden && Number(editAccountId.value) === accId) {
        closeModalEditAccount();
      }
      closeModalDeleteAccount();
      renderSidebarAndTopbar();
      renderUsersPage();
      loadAccountStatus({ silent: true });

      const revNote =
        result && result.revokedCount > 0
          ? ` (${result.revokedCount} sesi aktif dikeluarkan)`
          : "";
      showToast(`Akun "${target.username}" berhasil dihapus${revNote}.`, "success");
    } catch (err) {
      showToast((err && err.message) || "Gagal menghapus akun personel.", "error");
    } finally {
      isDeletingAccount = false;
      if (btnConfirmDeleteAccount) {
        btnConfirmDeleteAccount.disabled = false;
        btnConfirmDeleteAccount.textContent = origText;
      }
    }
  }

  // ==========================================================================
  // Modal: Delete Ticket Confirmation (Admin)
  // ==========================================================================
  function openModalDeleteTicket(ticketId) {
    if (!canCurrentRoleDeleteTicket() || !modalDeleteTicket) return;
    const complaint = complaints.find((c) => c.id === ticketId);
    if (!complaint) return;

    if (deleteTicketTargetId) deleteTicketTargetId.value = complaint.id;
    if (modalDeleteTicketId) modalDeleteTicketId.textContent = complaint.id;
    if (modalDeleteTicketContext) {
      modalDeleteTicketContext.innerHTML = `
        <div class="process-category-row">${getCategoryChipHtml(complaint, { useFullLabel: true })}</div>
        <div>
          <strong>${Data.escapeHtml(complaint.pelapor)}</strong>${
            complaint.nik ? ` <span class="detail-mono">(${Data.escapeHtml(complaint.nik)})</span>` : ""
          } — ${Data.escapeHtml(complaint.detail)}
        </div>
      `;
    }

    modalDeleteTicket.hidden = false;
    syncBodyScrollLock();
    const cancelBtn = modalDeleteTicket.querySelector('.btn-secondary[data-action="close-modal"]');
    if (cancelBtn) cancelBtn.focus();
  }

  function closeModalDeleteTicket() {
    if (!modalDeleteTicket) return;
    modalDeleteTicket.hidden = true;
    if (deleteTicketTargetId) deleteTicketTargetId.value = "";
    syncBodyScrollLock();
  }

  async function handleConfirmDeleteTicket() {
    if (!canCurrentRoleDeleteTicket() || !deleteTicketTargetId || isDeletingTicket) return;
    const ticketId = deleteTicketTargetId.value;
    if (!ticketId) return;

    const index = complaints.findIndex((c) => c.id === ticketId);
    if (index === -1) {
      closeModalDeleteTicket();
      return;
    }

    const targetComplaint = complaints[index];
    const storagePaths = [];
    if (targetComplaint) {
      if (Array.isArray(targetComplaint.attachments)) {
        targetComplaint.attachments.forEach((att) => {
          if (att && att.storagePath) storagePaths.push(att.storagePath);
        });
      }
      if (Array.isArray(targetComplaint.sanggahan)) {
        targetComplaint.sanggahan.forEach((s) => {
          if (s && Array.isArray(s.attachments)) {
            s.attachments.forEach((att) => {
              if (att && att.storagePath) storagePaths.push(att.storagePath);
            });
          }
        });
      }
    }

    isDeletingTicket = true;
    const origBtnText = btnConfirmDeleteTicket ? btnConfirmDeleteTicket.textContent : "";
    if (btnConfirmDeleteTicket) {
      btnConfirmDeleteTicket.disabled = true;
      btnConfirmDeleteTicket.textContent = "Menghapus...";
    }

    try {
      await Data.deleteComplaintRemote(ticketId);

      // Clean up binary files in Local Storage linked to the deleted ticket
      if (Attachments && storagePaths.length > 0 && typeof Attachments.deleteStoragePaths === "function") {
        await Attachments.deleteStoragePaths(storagePaths);
      }

      const freshIdx = complaints.findIndex((c) => c.id === ticketId);
      if (freshIdx !== -1) {
        complaints.splice(freshIdx, 1);
      }
      citizenInteractions = citizenInteractions.filter((it) => it.complaintId !== ticketId);
      refreshInteractionStaffSuggestions();

      if (activeDrawerTicketId === ticketId) {
        closeDetailDrawer();
      }

      closeModalDeleteTicket();
      renderAll();
      showToast(`Tiket ${ticketId} berhasil dihapus`, "success");
    } catch (err) {
      console.error("Failed to delete ticket:", err);
      showToast("Gagal menghapus tiket dari server lokal. Silakan coba lagi.", "error");
    } finally {
      isDeletingTicket = false;
      if (btnConfirmDeleteTicket) {
        btnConfirmDeleteTicket.disabled = false;
        btnConfirmDeleteTicket.textContent = origBtnText;
      }
    }
  }

  // ==========================================================================
  // Modals: Citizen Record & Interaction History (All Roles; Delete Admin Only)
  // ==========================================================================
  function renderCitizenDetailModalContent(nik) {
    if (!modalCitizenDetail) return;
    const normalized = Data.normalizeNik(nik);
    if (normalized.length !== 16) return;

    const citizenFromDb = Data.findCitizenByNik(normalized, citizens);
    const related = getComplaintsByNik(normalized);
    const latestTicket = related[0] || null;
    const citizen = citizenFromDb || {
      nik: normalized,
      nama: (latestTicket && latestTicket.pelapor) || "-",
      noHp: (latestTicket && latestTicket.kontak) || ""
    };

    const nikInteractions = getInteractionsByNik(normalized);
    const uniqueContacts = getUniqueInteractionSummary(nikInteractions);
    const structuralHandlers = extractStructuralHandlersForNik(normalized);

    if (modalCitizenDetailNik) modalCitizenDetailNik.textContent = citizen.nik;
    if (btnCitizenDetailDelete) {
      const showDelete = Boolean(canCurrentRoleManageCitizens() && citizenFromDb);
      btnCitizenDetailDelete.hidden = !showDelete;
      btnCitizenDetailDelete.dataset.nik = citizen.nik;
    }

    const uniqueSummaryHtml =
      uniqueContacts.length > 0
        ? `
          <div class="citizen-unique-summary">
            ${uniqueContacts
              .map(
                (u) => `
                  <span class="interaction-role-badge ${getInteractionRoleBadgeClass(u.staffRole)}" title="${Data.escapeHtml(u.staffName)} — ${Data.escapeHtml(u.staffRoleLabel)}${u.unitDetail ? ` (${Data.escapeHtml(u.unitDetail)})` : ""}">
                    ${Data.escapeHtml(u.staffName)} · ${Data.escapeHtml(u.staffRoleShort)}${u.count > 1 ? ` (${u.count}×)` : ""}
                  </span>
                `
              )
              .join("")}
          </div>
        `
        : "";

    const interactionListHtml =
      nikInteractions.length > 0
        ? `
          <div class="interaction-record-list">
            ${nikInteractions
              .map((it) =>
                buildInteractionCardHtml(it, {
                  allowDelete: true,
                  showTicketLink: true
                })
              )
              .join("")}
          </div>
        `
        : `
          <div class="interaction-empty-box">
            Belum ada catatan pihak selain Kabid untuk masyarakat ini. Gunakan tombol <strong>+ Tambah Record</strong> untuk mencatat Kasi, bawahan Kabid/staf, operator, atau pegawai lainnya.
          </div>
        `;

    const structuralHtml =
      structuralHandlers.length > 0
        ? `
          <div class="citizen-section-card">
            <div class="citizen-section-head">
              <span class="detail-label">Penangan Struktural Sistem (Loket / Kabid / Sekdin / Kadin)</span>
              <span class="interaction-count-pill">${structuralHandlers.length} akun</span>
            </div>
            <div class="citizen-unique-summary">
              ${structuralHandlers
                .map(
                  (h) => `
                    <span class="interaction-role-badge is-structural" title="Terakhir: ${Data.escapeHtml(h.lastTime || "-")}">
                      ${Data.escapeHtml(formatActorRoleLabel(h.actor, h.role))} · ${h.ticketCount} tiket
                    </span>
                  `
                )
                .join("")}
            </div>
          </div>
        `
        : "";

    const ticketsHtml =
      related.length > 0
        ? `
          <div class="citizen-tickets-section">
            <span class="detail-label">Riwayat Pengaduan Terkait (${related.length})</span>
            <div class="citizen-ticket-list">
              ${related
                .map((t) => {
                  const cat = Data.getTicketCategory ? Data.getTicketCategory(t.kategori) : null;
                  const catLabel = cat ? cat.shortLabel : t.kategori || "Umum";
                  return `
                    <button type="button" class="citizen-ticket-item" data-action="open-ticket-from-citizen" data-ticket="${Data.escapeHtml(t.id)}">
                      <span class="citizen-ticket-main">
                        <span class="ticket-code">${Data.escapeHtml(t.id)}</span>
                        <span class="citizen-ticket-meta">${Data.escapeHtml(catLabel)} · ${Data.escapeHtml(t.posisiSaatIni)} · ${Data.escapeHtml(t.waktuLapor || t.createdAt)}</span>
                      </span>
                      ${getStatusBadgeHtml(t.status)}
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
        `
        : `
          <div class="citizen-tickets-section">
            <span class="detail-label">Riwayat Pengaduan Terkait</span>
            <div class="cell-secondary cell-muted-note">Belum ada tiket pengaduan untuk NIK ini.</div>
          </div>
        `;

    const ticketOptionsHtml = [
      `<option value="">Catatan Umum (Tidak terkait tiket tertentu)</option>`,
      ...related.map(
        (t) =>
          `<option value="${Data.escapeHtml(t.id)}">${Data.escapeHtml(t.id)} — ${Data.escapeHtml(t.posisiSaatIni)} (${Data.escapeHtml(t.status)})</option>`
      )
    ].join("");

    if (modalCitizenDetailBody) {
      modalCitizenDetailBody.innerHTML = `
        <div class="citizen-detail-grid">
          <div>
            <span class="detail-label">Nama Lengkap</span>
            <div class="detail-value">${Data.escapeHtml(citizen.nama || "-")}</div>
          </div>
          <div>
            <span class="detail-label">NIK (16 Digit)</span>
            <div class="detail-value detail-mono">${Data.escapeHtml(citizen.nik)}</div>
          </div>
          <div>
            <span class="detail-label">Nomor HP / WhatsApp</span>
            <div class="detail-value">${citizen.noHp ? Data.escapeHtml(citizen.noHp) : '<span class="cell-muted-note">Tidak dicantumkan</span>'}</div>
          </div>
          <div>
            <span class="detail-label">Ringkasan Riwayat</span>
            <div class="detail-value">${related.length} tiket · ${uniqueContacts.length} pihak selain Kabid</div>
          </div>
        </div>

        <div class="citizen-section-card">
          <div class="citizen-section-head">
            <div class="drawer-interactions-title-wrap">
              <span class="detail-label">Pihak yang Pernah Berurusan (Selain Kabid)</span>
              <span class="interaction-count-pill ${nikInteractions.length > 0 ? "has-records" : ""}">${nikInteractions.length} record</span>
            </div>
            <button type="button" class="btn-secondary btn-xs" data-action="toggle-citizen-interaction-form">+ Tambah Record</button>
          </div>

          <form id="form-citizen-interaction" class="interaction-inline-form" data-nik="${Data.escapeHtml(citizen.nik)}" hidden novalidate>
            <div class="interaction-composer-grid">
              <input
                type="text"
                name="staffName"
                list="interaction-staff-suggestions"
                maxlength="80"
                required
                autocomplete="off"
                placeholder="Nama pegawai / pihak ditemui"
              />
              <select name="staffRole" required aria-label="Jabatan pihak terkait">
                ${buildInteractionRoleOptionsHtml("kasi")}
              </select>
            </div>
            <div class="interaction-composer-grid">
              <input
                type="text"
                name="unitDetail"
                maxlength="80"
                autocomplete="off"
                placeholder="Bidang / Seksi / Loket (opsional)"
              />
              <input
                type="date"
                name="interactionDate"
                aria-label="Tanggal berurusan (opsional)"
              />
            </div>
            <select name="complaintId" aria-label="Kaitkan dengan tiket (opsional)">
              ${ticketOptionsHtml}
            </select>
            <input
              type="text"
              name="notes"
              maxlength="500"
              autocomplete="off"
              placeholder="Keterangan singkat urusan (opsional)"
            />
            <div class="interaction-inline-form-actions">
              <button type="button" class="btn-secondary btn-xs" data-action="cancel-citizen-interaction-form">Batal</button>
              <button type="submit" class="btn-primary btn-xs">Simpan Record</button>
            </div>
          </form>

          ${uniqueSummaryHtml}
          ${interactionListHtml}
        </div>

        ${structuralHtml}
        ${ticketsHtml}
      `;
    }
  }

  function openModalCitizenDetail(nik) {
    if (!canCurrentRoleViewCitizens() || !modalCitizenDetail) return;
    const normalized = Data.normalizeNik(nik);
    if (normalized.length !== 16) return;

    activeCitizenDetailNik = normalized;
    renderCitizenDetailModalContent(normalized);
    modalCitizenDetail.hidden = false;
    syncBodyScrollLock();
  }

  function closeModalCitizenDetail() {
    if (!modalCitizenDetail) return;
    modalCitizenDetail.hidden = true;
    activeCitizenDetailNik = "";
    syncBodyScrollLock();
  }

  async function handleSubmitCitizenInteraction(formEl) {
    if (!formEl || isSavingCitizenInteraction) return;
    const nik = Data.normalizeNik(formEl.dataset.nik || activeCitizenDetailNik);
    if (nik.length !== 16) return;

    const staffNameInput = formEl.querySelector('[name="staffName"]');
    const staffRoleSelect = formEl.querySelector('[name="staffRole"]');
    const unitInput = formEl.querySelector('[name="unitDetail"]');
    const dateInput = formEl.querySelector('[name="interactionDate"]');
    const ticketSelect = formEl.querySelector('[name="complaintId"]');
    const notesInput = formEl.querySelector('[name="notes"]');
    const submitBtn = formEl.querySelector('button[type="submit"]');

    const check = Data.validateInteractionEntry({
      staffName: staffNameInput ? staffNameInput.value : "",
      staffRole: staffRoleSelect ? staffRoleSelect.value : "kasi",
      unitDetail: unitInput ? unitInput.value : "",
      interactionDate: dateInput ? dateInput.value : "",
      notes: notesInput ? notesInput.value : ""
    });
    if (!check.ok) {
      showToast(check.message, "error");
      if (staffNameInput) staffNameInput.focus();
      return;
    }

    const complaintId = ticketSelect ? String(ticketSelect.value || "").trim() : "";
    isSavingCitizenInteraction = true;
    const origText = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
    }

    try {
      const res = await Data.createInteractionsRemote({
        nik,
        complaintId,
        items: [check.value],
        source: "citizen_profile",
        appendTicketLog: Boolean(complaintId)
      });
      if (Array.isArray(res.items) && res.items.length > 0) {
        citizenInteractions = res.items.concat(citizenInteractions);
        refreshInteractionStaffSuggestions();
      }
      if (res.complaint) {
        const idx = complaints.findIndex((c) => c.id === res.complaint.id);
        if (idx !== -1) complaints[idx] = res.complaint;
      }
      renderAll();
      showToast(
        `Record pihak terkait (${check.value.staffName} — ${check.value.staffRoleShort}) berhasil disimpan.`,
        "success"
      );
    } catch (err) {
      console.error("Failed to save citizen interaction:", err);
      showToast((err && err.message) || "Gagal menyimpan record pihak terkait.", "error");
    } finally {
      isSavingCitizenInteraction = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    }
  }

  function openModalDeleteCitizen(nik) {
    if (!canCurrentRoleManageCitizens() || !modalDeleteCitizen) return;
    const normalized = Data.normalizeNik(nik);
    const citizen = Data.findCitizenByNik(normalized, citizens);
    if (!citizen) return;

    const relatedCount = getComplaintsByNik(citizen.nik).length;
    if (deleteCitizenTargetNik) deleteCitizenTargetNik.value = citizen.nik;
    if (modalDeleteCitizenNik) modalDeleteCitizenNik.textContent = citizen.nik;

    if (modalDeleteCitizenContext) {
      modalDeleteCitizenContext.innerHTML = `
        <div><strong>${Data.escapeHtml(citizen.nama || "-")}</strong></div>
        <div class="cell-secondary">${citizen.noHp ? Data.escapeHtml(citizen.noHp) : "No. HP tidak dicantumkan"}</div>
      `;
    }

    if (modalDeleteCitizenWarning) {
      const ticketNote =
        relatedCount > 0
          ? ` Terdapat <strong>${relatedCount} tiket pengaduan</strong> terkait NIK ini; arsip tiket tetap tersimpan dan dapat dihapus terpisah dari Daftar Pengaduan.`
          : "";
      modalDeleteCitizenWarning.innerHTML = `
        <div class="inline-alert-title">Tindakan permanen</div>
        <div>Data kredensial masyarakat (NIK, nama, dan kontak) akan dihapus dari daftar masyarakat terdaftar.${ticketNote}</div>
      `;
    }

    modalDeleteCitizen.hidden = false;
    syncBodyScrollLock();
    const cancelBtn = modalDeleteCitizen.querySelector('.btn-secondary[data-action="close-modal"]');
    if (cancelBtn) cancelBtn.focus();
  }

  function closeModalDeleteCitizen() {
    if (!modalDeleteCitizen) return;
    modalDeleteCitizen.hidden = true;
    if (deleteCitizenTargetNik) deleteCitizenTargetNik.value = "";
    syncBodyScrollLock();
  }

  async function handleConfirmDeleteCitizen() {
    if (!canCurrentRoleManageCitizens() || !deleteCitizenTargetNik || isDeletingCitizen) return;
    const targetNik = Data.normalizeNik(deleteCitizenTargetNik.value);
    if (targetNik.length !== 16) return;

    const index = citizens.findIndex((c) => Data.normalizeNik(c.nik) === targetNik);
    if (index === -1) {
      closeModalDeleteCitizen();
      return;
    }

    const targetCitizen = citizens[index];
    isDeletingCitizen = true;
    const origBtnText = btnConfirmDeleteCitizen ? btnConfirmDeleteCitizen.textContent : "";
    if (btnConfirmDeleteCitizen) {
      btnConfirmDeleteCitizen.disabled = true;
      btnConfirmDeleteCitizen.textContent = "Menghapus...";
    }

    try {
      await Data.deleteCitizenRemote(targetNik);
      const freshIdx = citizens.findIndex((c) => Data.normalizeNik(c.nik) === targetNik);
      if (freshIdx !== -1) {
        citizens.splice(freshIdx, 1);
      }
      citizenInteractions = citizenInteractions.filter(
        (it) => !(Data.normalizeNik(it.nik) === targetNik && !it.complaintId)
      );
      refreshInteractionStaffSuggestions();
      renderDemoNikList();

      closeModalDeleteCitizen();
      closeModalCitizenDetail();
      renderAll();

      const label = targetCitizen && targetCitizen.nama ? `${targetCitizen.nama} (${targetNik})` : targetNik;
      showToast(`Data masyarakat ${label} berhasil dihapus`, "success");
    } catch (err) {
      console.error("Failed to delete citizen:", err);
      showToast("Gagal menghapus data masyarakat dari server lokal.", "error");
    } finally {
      isDeletingCitizen = false;
      if (btnConfirmDeleteCitizen) {
        btnConfirmDeleteCitizen.disabled = false;
        btnConfirmDeleteCitizen.textContent = origBtnText;
      }
    }
  }

  // ==========================================================================
  // Page 6: Unit Email Notifications (1 Email = Strictly 1 Unit)
  // ==========================================================================
  async function loadEmailServiceStatus({ force = false } = {}) {
    if (!canCurrentRoleManageNotifications() || typeof Data.fetchEmailServiceStatus !== "function") {
      return;
    }
    if (emailServiceStatus && !force) return;
    emailServiceStatus = await Data.fetchEmailServiceStatus();
    if (currentPage === "notifications") {
      renderEmailServiceBanner();
    }
  }

  function renderEmailServiceBanner() {
    if (!notifyServiceBanner) return;
    if (!emailServiceStatus) {
      notifyServiceBanner.hidden = true;
      return;
    }
    notifyServiceBanner.classList.remove("is-info", "is-warning", "is-success", "is-danger");
    if (emailServiceStatus.configured && emailServiceStatus.freeDomainRelayWarning) {
      notifyServiceBanner.classList.add("is-warning");
      notifyServiceBanner.innerHTML = `
        <div class="inline-alert-title">Email Aktif (${Data.escapeHtml(emailServiceStatus.providerLabel || "Relay")}) — Rawan Masuk Spam</div>
        <div>Pengirim <code>${Data.escapeHtml(emailServiceStatus.fromEmail || "@gmail.com")}</code> dikirim lewat ${Data.escapeHtml(emailServiceStatus.providerLabel || "relay pihak ketiga")} sehingga gagal verifikasi DMARC Gmail dan sering masuk folder <strong>Spam</strong>. Solusi terbaik: ganti konfigurasi di <code>.env.local</code> memakai <code>GMAIL_USER</code> + <code>GMAIL_APP_PASSWORD</code> (Gmail SMTP resmi) agar email langsung masuk Kotak Masuk Utama.</div>
      `;
      notifyServiceBanner.hidden = false;
    } else if (emailServiceStatus.configured) {
      notifyServiceBanner.classList.add("is-success");
      notifyServiceBanner.innerHTML = `
        <div class="inline-alert-title">Layanan Pengirim Email Aktif (${Data.escapeHtml(emailServiceStatus.providerLabel || "SMTP")})</div>
        <div>Notifikasi email otomatis akan dikirim saat ada tiket baru, eskalasi, atau sanggahan yang masuk ke unit terdaftar.</div>
      `;
      notifyServiceBanner.hidden = false;
    } else if (emailServiceStatus.localOfflineMode) {
      notifyServiceBanner.classList.add("is-info");
      notifyServiceBanner.innerHTML = `
        <div class="inline-alert-title">Mode Intranet Lokal Aktif (Pengiriman Email Keluar Nonaktif)</div>
        <div>Pendaftaran alamat email per unit tersimpan aman di database lokal kantor. Untuk mengaktifkan pengiriman email (mis. via SMTP internal kantor), atur <code>EMAIL_ENABLED=true</code> beserta konfigurasi SMTP di <code>.env.local</code>.</div>
      `;
      notifyServiceBanner.hidden = false;
    } else {
      notifyServiceBanner.classList.add("is-warning");
      notifyServiceBanner.innerHTML = `
        <div class="inline-alert-title">Konfigurasi Server Pengirim Email Belum Diatur</div>
        <div>Pendaftaran alamat email per unit sudah tersimpan di database lokal, namun agar email benar-benar terkirim ke kotak masuk, atur konfigurasi SMTP (atau <code>GMAIL_USER</code> &amp; <code>GMAIL_APP_PASSWORD</code>) pada <code>.env.local</code> di komputer host.</div>
      `;
      notifyServiceBanner.hidden = false;
    }
  }

  function clearNotifyEmailFeedback() {
    if (!notifyEmailFeedback) return;
    notifyEmailFeedback.hidden = true;
    notifyEmailFeedback.innerHTML = "";
    notifyEmailFeedback.classList.remove("is-danger", "is-warning", "is-info");
    if (inpNotifyEmail) {
      inpNotifyEmail.removeAttribute("aria-invalid");
    }
  }

  function showNotifyEmailFeedback(title, detail, variant = "danger") {
    if (!notifyEmailFeedback) return;
    notifyEmailFeedback.classList.remove("is-danger", "is-warning", "is-info");
    notifyEmailFeedback.classList.add(`is-${variant}`);
    notifyEmailFeedback.innerHTML = `
      <div class="inline-alert-title">${Data.escapeHtml(title)}</div>
      <div>${Data.escapeHtml(detail)}</div>
    `;
    notifyEmailFeedback.hidden = false;
    if (inpNotifyEmail) {
      inpNotifyEmail.setAttribute("aria-invalid", "true");
    }
  }

  function getTargetNotifyUnitKey() {
    if (currentRole === "admin") {
      return inpNotifyUnit ? Data.normalizeRoleKey(inpNotifyUnit.value) : "admin";
    }
    return isOfficerRole(currentRole) ? currentRole : "";
  }

  function syncNotifyUnitHint() {
    if (!notifyUnitHint) return;
    if (currentRole === "admin") {
      const selected = getTargetNotifyUnitKey();
      notifyUnitHint.textContent =
        selected === "admin"
          ? "Email pada unit Admin akan menerima notifikasi permintaan bantuan Lupa Akun dari halaman masuk."
          : "Pilih unit yang akan menerima notifikasi tiket ke email ini.";
    } else {
      notifyUnitHint.textContent = `Terkunci sesuai peran aktif Anda (${getNotificationUnitLabel(currentRole)}).`;
    }
  }

  function syncNotifyEmailInputFeedback() {
    if (!inpNotifyEmail) return null;
    const cleanEmail = Data.normalizeEmail ? Data.normalizeEmail(inpNotifyEmail.value) : inpNotifyEmail.value.trim().toLowerCase();
    if (!cleanEmail) {
      clearNotifyEmailFeedback();
      return null;
    }

    const existing = unitNotificationEmails.find((item) => item.email === cleanEmail);
    if (!existing) {
      clearNotifyEmailFeedback();
      return null;
    }

    const targetUnit = getTargetNotifyUnitKey();
    const ownerLabel = getNotificationUnitLabel(existing.unitRole);
    if (existing.unitRole === targetUnit) {
      showNotifyEmailFeedback(
        "Email sudah terdaftar di unit ini",
        `Alamat email ${cleanEmail} sudah terdaftar pada unit ${ownerLabel}.`,
        "warning"
      );
    } else {
      showNotifyEmailFeedback(
        "Email sudah digunakan oleh unit lain",
        `Alamat email ${cleanEmail} sudah terdaftar di unit ${ownerLabel}. Satu email hanya boleh didaftarkan untuk satu unit saja.`,
        "danger"
      );
    }
    return existing;
  }

  function renderNotificationsPage() {
    if (!pageNotifications || !canCurrentRoleManageNotifications()) return;

    renderEmailServiceBanner();

    // Configure unit select according to active role
    if (inpNotifyUnit) {
      if (currentRole === "admin") {
        inpNotifyUnit.disabled = false;
        if (!inpNotifyUnit.value) inpNotifyUnit.value = "admin";
      } else {
        inpNotifyUnit.value = currentRole;
        inpNotifyUnit.disabled = true;
      }
      syncNotifyUnitHint();
    }

    if (filterNotifyUnitWrap) {
      filterNotifyUnitWrap.hidden = currentRole !== "admin";
    }

    syncNotifyEmailInputFeedback();

    if (!tableNotifyEmailListEl) return;

    const visibleList = getVisibleNotificationEmails();
    const q = notifySearch.trim().toLowerCase();
    const filtered = visibleList.filter((item) => {
      if (currentRole === "admin" && notifyUnitFilter !== "all" && item.unitRole !== notifyUnitFilter) {
        return false;
      }
      if (q) {
        const unitLabel = getNotificationUnitLabel(item.unitRole);
        const text = `${item.email} ${item.recipientName || ""} ${unitLabel}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    if (notifyCountSummary) {
      const activeCount = visibleList.filter((i) => i.active).length;
      notifyCountSummary.textContent =
        filtered.length === visibleList.length
          ? `${visibleList.length} terdaftar (${activeCount} aktif)`
          : `${filtered.length} dari ${visibleList.length} terdaftar`;
    }

    if (filtered.length === 0) {
      const emptyMsg =
        visibleList.length === 0
          ? currentRole === "admin"
            ? "Belum ada email notifikasi yang terdaftar di unit mana pun."
            : `Belum ada email terdaftar untuk unit ${getNotificationUnitLabel(currentRole)}. Daftarkan email Anda pada formulir di atas.`
          : "Tidak ada alamat email yang cocok dengan pencarian atau filter.";
      tableNotifyEmailListEl.innerHTML = `<tr class="is-empty-row"><td colspan="4" class="empty-state">${Data.escapeHtml(emptyMsg)}</td></tr>`;
      return;
    }

    tableNotifyEmailListEl.innerHTML = filtered
      .map((item) => {
        const unitLabel = getNotificationUnitLabel(item.unitRole);
        const statusHtml = item.active
          ? `<span class="status-badge is-done">Aktif</span>`
          : `<span class="status-badge is-inactive">Nonaktif</span>`;
        const isBusy = busyNotifyActionIds.has(item.id);
        const toggleLabel = item.active ? "Nonaktifkan" : "Aktifkan";

        return `
          <tr>
            <td class="col-notify-email">
              <div class="notify-email-address">${Data.escapeHtml(item.email)}</div>
              ${
                item.recipientName
                  ? `<div class="notify-recipient-name">${Data.escapeHtml(item.recipientName)}</div>`
                  : ""
              }
            </td>
            <td class="col-notify-unit" data-label="Unit">
              <span class="notify-unit-pill">${Data.escapeHtml(unitLabel)}</span>
            </td>
            <td class="col-notify-status">${statusHtml}</td>
            <td class="cell-right col-actions">
              <div class="action-group">
                <button type="button" class="btn-secondary btn-sm" data-action="test-notify-email" data-id="${item.id}" ${isBusy ? "disabled" : ""}>Tes Email</button>
                <button type="button" class="btn-secondary btn-sm" data-action="toggle-notify-email" data-id="${item.id}" ${isBusy ? "disabled" : ""}>${toggleLabel}</button>
                <button type="button" class="btn-danger-outline btn-sm" data-action="delete-notify-email" data-id="${item.id}" ${isBusy ? "disabled" : ""}>Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  async function handleRegisterNotifyEmail(event) {
    event.preventDefault();
    if (isRegisteringNotifyEmail || !canCurrentRoleManageNotifications()) return;

    const unitRole = getTargetNotifyUnitKey();
    const rawEmail = inpNotifyEmail ? inpNotifyEmail.value : "";
    const cleanEmail = Data.normalizeEmail ? Data.normalizeEmail(rawEmail) : rawEmail.trim().toLowerCase();
    const recipientName = inpNotifyName ? inpNotifyName.value.trim().replace(/\s+/g, " ") : "";

    if (!Data.getNotificationUnitMeta || !Data.getNotificationUnitMeta(unitRole)) {
      showToast("Pilih unit tujuan notifikasi yang valid.", "error");
      return;
    }

    if (!cleanEmail || !(Data.isValidEmail && Data.isValidEmail(cleanEmail))) {
      showNotifyEmailFeedback(
        "Format alamat email tidak valid",
        "Masukkan alamat email yang benar, misalnya nama@gmail.com.",
        "danger"
      );
      showToast("Format alamat email tidak valid.", "error");
      if (inpNotifyEmail) inpNotifyEmail.focus();
      return;
    }

    // Immediate client check against known registered emails across all units
    const localConflict = syncNotifyEmailInputFeedback();
    if (localConflict) {
      const ownerLabel = getNotificationUnitLabel(localConflict.unitRole);
      const conflictMsg =
        localConflict.unitRole === unitRole
          ? `Email ${cleanEmail} sudah terdaftar di unit ${ownerLabel}.`
          : `Email ${cleanEmail} sudah terdaftar di unit ${ownerLabel}. Satu email hanya boleh didaftarkan untuk satu unit saja.`;
      showToast(conflictMsg, "error");
      if (inpNotifyEmail) inpNotifyEmail.focus();
      return;
    }

    isRegisteringNotifyEmail = true;
    const origText = btnRegisterNotifyEmail ? btnRegisterNotifyEmail.textContent : "";
    if (btnRegisterNotifyEmail) {
      btnRegisterNotifyEmail.disabled = true;
      btnRegisterNotifyEmail.textContent = "Mendaftarkan...";
    }

    try {
      const created = await Data.registerUnitNotificationEmailRemote({
        unitRole,
        email: cleanEmail,
        recipientName
      });
      unitNotificationEmails.unshift(created);
      if (inpNotifyEmail) inpNotifyEmail.value = "";
      if (inpNotifyName) inpNotifyName.value = "";
      clearNotifyEmailFeedback();
      renderAll();
      showToast(
        `Email ${created.email} berhasil didaftarkan untuk unit ${getNotificationUnitLabel(created.unitRole)}`,
        "success"
      );
    } catch (err) {
      console.error("Failed to register notification email:", err);
      const errMsg = (err && err.message) || "Gagal mendaftarkan email notifikasi ke server lokal.";
      if (err && err.code === "EMAIL_ALREADY_REGISTERED") {
        showNotifyEmailFeedback(
          err.isSameUnit ? "Email sudah terdaftar di unit ini" : "Email sudah digunakan oleh unit lain",
          errMsg,
          err.isSameUnit ? "warning" : "danger"
        );
        // Refresh remote list in background so local conflict cache is up to date
        if (typeof Data.fetchUnitNotificationEmails === "function") {
          Data.fetchUnitNotificationEmails()
            .then((fresh) => {
              if (Array.isArray(fresh)) {
                unitNotificationEmails = fresh;
                renderAll();
              }
            })
            .catch(() => {});
        }
      }
      showToast(errMsg, "error");
      if (inpNotifyEmail) inpNotifyEmail.focus();
    } finally {
      isRegisteringNotifyEmail = false;
      if (btnRegisterNotifyEmail) {
        btnRegisterNotifyEmail.disabled = false;
        btnRegisterNotifyEmail.textContent = origText || "Daftarkan Email";
      }
    }
  }

  async function handleToggleNotifyEmail(emailId) {
    const numericId = Number(emailId);
    const target = unitNotificationEmails.find((item) => item.id === numericId);
    if (!target || busyNotifyActionIds.has(numericId)) return;
    if (currentRole !== "admin" && target.unitRole !== currentRole) return;

    busyNotifyActionIds.add(numericId);
    renderNotificationsPage();
    try {
      const updated = await Data.toggleUnitNotificationEmailRemote(numericId, !target.active);
      const idx = unitNotificationEmails.findIndex((item) => item.id === numericId);
      if (idx !== -1) unitNotificationEmails[idx] = updated;
      renderAll();
      showToast(
        updated.active
          ? `Notifikasi untuk ${updated.email} diaktifkan`
          : `Notifikasi untuk ${updated.email} dinonaktifkan`,
        "success"
      );
    } catch (err) {
      console.error("Failed toggling notification email:", err);
      showToast("Gagal memperbarui status email notifikasi.", "error");
    } finally {
      busyNotifyActionIds.delete(numericId);
      renderAll();
    }
  }

  async function handleTestNotifyEmail(emailId) {
    const numericId = Number(emailId);
    const target = unitNotificationEmails.find((item) => item.id === numericId);
    if (!target || busyNotifyActionIds.has(numericId)) return;
    if (currentRole !== "admin" && target.unitRole !== currentRole) return;

    busyNotifyActionIds.add(numericId);
    renderNotificationsPage();
    try {
      const result = await Data.sendTestNotificationEmail(numericId);
      showToast(
        `Email uji coba berhasil dikirim ke ${result.recipient || target.email}`,
        "success"
      );
    } catch (err) {
      console.error("Failed sending test notification email:", err);
      showToast((err && err.message) || "Gagal mengirim email uji coba.", "error");
    } finally {
      busyNotifyActionIds.delete(numericId);
      renderNotificationsPage();
    }
  }

  function openModalDeleteNotifyEmail(emailId) {
    const numericId = Number(emailId);
    const target = unitNotificationEmails.find((item) => item.id === numericId);
    if (!target || !modalDeleteNotifyEmail) return;
    if (currentRole !== "admin" && target.unitRole !== currentRole) return;

    deleteNotifyTargetId.value = String(target.id);
    const unitLabel = getNotificationUnitLabel(target.unitRole);
    modalDeleteNotifyContext.innerHTML = `
      <div><strong>${Data.escapeHtml(target.email)}</strong></div>
      <div class="cell-secondary">Unit: ${Data.escapeHtml(unitLabel)}${
        target.recipientName ? ` · Penerima: ${Data.escapeHtml(target.recipientName)}` : ""
      }</div>
    `;
    modalDeleteNotifyEmail.hidden = false;
    syncBodyScrollLock();
  }

  function closeModalDeleteNotifyEmail() {
    if (modalDeleteNotifyEmail) modalDeleteNotifyEmail.hidden = true;
    syncBodyScrollLock();
  }

  async function handleConfirmDeleteNotifyEmail() {
    if (isDeletingNotifyEmail) return;
    const numericId = Number(deleteNotifyTargetId ? deleteNotifyTargetId.value : 0);
    const target = unitNotificationEmails.find((item) => item.id === numericId);
    if (!target) {
      closeModalDeleteNotifyEmail();
      return;
    }

    isDeletingNotifyEmail = true;
    const origText = btnConfirmDeleteNotify ? btnConfirmDeleteNotify.textContent : "";
    if (btnConfirmDeleteNotify) {
      btnConfirmDeleteNotify.disabled = true;
      btnConfirmDeleteNotify.textContent = "Menghapus...";
    }

    try {
      await Data.deleteUnitNotificationEmailRemote(numericId);
      const freshIdx = unitNotificationEmails.findIndex((item) => item.id === numericId);
      if (freshIdx !== -1) {
        unitNotificationEmails.splice(freshIdx, 1);
      }
      closeModalDeleteNotifyEmail();
      renderAll();
      showToast(
        `Email ${target.email} berhasil dihapus dari unit ${getNotificationUnitLabel(target.unitRole)}`,
        "success"
      );
    } catch (err) {
      console.error("Failed deleting notification email:", err);
      showToast("Gagal menghapus email notifikasi dari server lokal.", "error");
    } finally {
      isDeletingNotifyEmail = false;
      if (btnConfirmDeleteNotify) {
        btnConfirmDeleteNotify.disabled = false;
        btnConfirmDeleteNotify.textContent = origText || "Hapus Email";
      }
    }
  }

  // ==========================================================================
  // Page 7: Admin Device Activity Monitor
  // ==========================================================================
  const ID_MONTHS_SHORT = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
  ];
  const ID_DAYS_SHORT = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

  function isDeviceOnline(device, nowMs = Date.now()) {
    if (typeof Data.isDeviceCurrentlyOnline === "function") {
      return Data.isDeviceCurrentlyOnline(device, nowMs);
    }
    if (!device || !device.isOnlineFlag || !device.lastSeenAt) return false;
    const seenMs = Date.parse(device.lastSeenAt);
    return Number.isFinite(seenMs) && nowMs - seenMs <= 2 * 60 * 1000;
  }

  function isSameLocalDay(dateA, dateB) {
    return (
      dateA.getFullYear() === dateB.getFullYear() &&
      dateA.getMonth() === dateB.getMonth() &&
      dateA.getDate() === dateB.getDate()
    );
  }

  function formatDeviceClock(dateObj, withSeconds = false) {
    const hh = String(dateObj.getHours()).padStart(2, "0");
    const mm = String(dateObj.getMinutes()).padStart(2, "0");
    if (!withSeconds) return `${hh}:${mm}`;
    const ss = String(dateObj.getSeconds()).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }

  function formatDeviceSmartDate(dateObj, nowDate) {
    if (isSameLocalDay(dateObj, nowDate)) return "Hari ini";
    const yesterday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 1);
    if (isSameLocalDay(dateObj, yesterday)) return "Kemarin";
    const day = dateObj.getDate();
    const month = ID_MONTHS_SHORT[dateObj.getMonth()] || "";
    const year = dateObj.getFullYear();
    return `${day} ${month} ${year}`;
  }

  function formatDeviceSmartWhen(isoStr, nowMs = Date.now()) {
    const ms = Date.parse(isoStr || "");
    if (!Number.isFinite(ms)) return "-";
    const d = new Date(ms);
    const nowDate = new Date(nowMs);
    return `${formatDeviceSmartDate(d, nowDate)}, ${formatDeviceClock(d)}`;
  }

  function formatDeviceFullDateTime(isoStr, { withSeconds = false } = {}) {
    const ms = Date.parse(isoStr || "");
    if (!Number.isFinite(ms)) return "-";
    const d = new Date(ms);
    const dayName = ID_DAYS_SHORT[d.getDay()] || "";
    const day = d.getDate();
    const month = ID_MONTHS_SHORT[d.getMonth()] || "";
    const year = d.getFullYear();
    return `${dayName}, ${day} ${month} ${year} · ${formatDeviceClock(d, withSeconds)}`;
  }

  function formatRelativeTimeId(isoStr, nowMs = Date.now()) {
    const ms = Date.parse(isoStr || "");
    if (!Number.isFinite(ms)) return "-";
    const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
    if (diffSec < 45) return "Baru saja";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} menit lalu`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours} jam lalu`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return "Kemarin";
    if (diffDays < 30) return `${diffDays} hari lalu`;
    const diffMonths = Math.floor(diffDays / 30);
    return `${diffMonths} bulan lalu`;
  }

  function formatSessionDuration(startIso, endIso) {
    const s = Date.parse(startIso || "");
    const e = Date.parse(endIso || "");
    if (!Number.isFinite(s) || !Number.isFinite(e)) return "";
    const diffMin = Math.max(0, Math.round((e - s) / 60000));
    if (diffMin < 1) return "< 1 mnt";
    if (diffMin < 60) return `${diffMin} mnt`;
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return m > 0 ? `${h} jam ${m} mnt` : `${h} jam`;
  }

  function getDeviceTypeLabel(type) {
    if (type === "mobile") return "Mobile";
    if (type === "tablet") return "Tablet";
    if (type === "desktop") return "Desktop";
    return "Lainnya";
  }

  function getDeviceTypeIconSvg(type) {
    if (type === "mobile") {
      return `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="6" y="2" width="12" height="20" rx="2" />
          <line x1="12" y1="18" x2="12.01" y2="18" />
        </svg>
      `;
    }
    if (type === "tablet") {
      return `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <line x1="12" y1="18" x2="12.01" y2="18" />
        </svg>
      `;
    }
    return `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <line x1="8" y1="21" x2="16" y2="21" />
        <line x1="12" y1="17" x2="12" y2="21" />
      </svg>
    `;
  }

  function getDevicePrimaryTitle(item) {
    const devLabel = item.deviceName || item.osName || "Perangkat";
    const browser = item.browserName || "";
    if (browser && !devLabel.toLowerCase().includes(browser.toLowerCase())) {
      return `${devLabel} · ${browser}`;
    }
    return devLabel;
  }

  function getDeviceRoleInfo(roleKey) {
    const key = String(roleKey || "guest").toLowerCase();
    if (key === "guest" || !Data.ROLE_META[key]) {
      return { key: "guest", label: "Pengunjung", pillClass: "is-guest" };
    }
    return {
      key,
      label: Data.ROLE_META[key].badge || key,
      pillClass: key === "admin" ? "is-admin" : ""
    };
  }

  function getDevicePageLabel(pageKey) {
    const labels = Data.DEVICE_PAGE_LABELS || {};
    return labels[String(pageKey || "login").toLowerCase()] || "Portal Pengaduan";
  }

  function getCurrentClientDeviceId() {
    if (
      window.PortalDeviceTracker &&
      typeof window.PortalDeviceTracker.getDeviceId === "function"
    ) {
      return window.PortalDeviceTracker.getDeviceId();
    }
    return "";
  }

  function isDeviceSeenToday(device, nowDate) {
    const ms = Date.parse(device.lastSeenAt || "");
    if (!Number.isFinite(ms)) return false;
    return isSameLocalDay(new Date(ms), nowDate);
  }

  function isDeviceSeenWithinDays(device, days, nowMs) {
    const ms = Date.parse(device.lastSeenAt || "");
    if (!Number.isFinite(ms)) return false;
    return nowMs - ms <= days * 24 * 60 * 60 * 1000;
  }

  async function loadDeviceActivities({ silent = false } = {}) {
    if (currentRole !== "admin" || isLoadingDevices) return false;
    if (typeof Data.fetchDeviceActivities !== "function") return false;

    isLoadingDevices = true;
    if (btnRefreshDevices && !silent) {
      btnRefreshDevices.disabled = true;
    }

    try {
      const list = await Data.fetchDeviceActivities({ limit: 200 });
      deviceActivities = Array.isArray(list) ? list : [];
      devicesLastLoadedAt = Date.now();
      renderSidebarAndTopbar();
      if (currentPage === "devices") {
        renderDevicesPage();
      }
      if (activeDeviceDetailId && modalDeviceDetail && !modalDeviceDetail.hidden) {
        renderDeviceDetailModalContent(activeDeviceDetailId);
      }
      return true;
    } catch (err) {
      console.error("Failed loading device activities:", err);
      if (!silent) {
        showToast("Gagal memuat daftar aktivitas perangkat.", "error");
      }
      return false;
    } finally {
      isLoadingDevices = false;
      if (btnRefreshDevices) {
        btnRefreshDevices.disabled = false;
      }
    }
  }

  function renderDevicesPage() {
    if (!tableDeviceListEl || currentRole !== "admin") return;

    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const selfDeviceId = getCurrentClientDeviceId();

    const onlineList = deviceActivities.filter((d) => isDeviceOnline(d, nowMs));
    const todayList = deviceActivities.filter((d) => isDeviceSeenToday(d, nowDate));
    const weekList = deviceActivities.filter((d) => isDeviceSeenWithinDays(d, 7, nowMs));
    const olderThan30Count = deviceActivities.filter(
      (d) => !isDeviceOnline(d, nowMs) && !isDeviceSeenWithinDays(d, 30, nowMs)
    ).length;

    const desktopCount = deviceActivities.filter((d) => d.deviceType === "desktop").length;
    const mobileCount = deviceActivities.filter((d) => d.deviceType === "mobile").length;
    const tabletCount = deviceActivities.filter((d) => d.deviceType === "tablet").length;
    const breakdownParts = [];
    if (desktopCount > 0) breakdownParts.push(`${desktopCount} Desktop`);
    if (mobileCount > 0) breakdownParts.push(`${mobileCount} Mobile`);
    if (tabletCount > 0) breakdownParts.push(`${tabletCount} Tablet`);

    if (statDevicesOnlineEl) statDevicesOnlineEl.textContent = String(onlineList.length);
    if (statDevicesTodayEl) statDevicesTodayEl.textContent = String(todayList.length);
    if (statDevices7dEl) statDevices7dEl.textContent = String(weekList.length);
    if (statDevicesTotalEl) statDevicesTotalEl.textContent = String(deviceActivities.length);
    if (statDevicesBreakdownEl) {
      statDevicesBreakdownEl.textContent = breakdownParts.join(" · ");
    }

    const liveKpiCard = document.querySelector('[data-device-kpi="online"]');
    if (liveKpiCard) {
      liveKpiCard.classList.toggle("has-online", onlineList.length > 0);
    }

    if (countDeviceAllEl) countDeviceAllEl.textContent = String(deviceActivities.length);
    if (countDeviceOnlineEl) countDeviceOnlineEl.textContent = String(onlineList.length);
    if (countDeviceTodayEl) countDeviceTodayEl.textContent = String(todayList.length);
    if (countDevice7dEl) countDevice7dEl.textContent = String(weekList.length);

    document.querySelectorAll("[data-device-status]").forEach((btn) => {
      const active = btn.dataset.deviceStatus === deviceStatusFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    if (filterDeviceRoleSelect) filterDeviceRoleSelect.value = deviceRoleFilter;
    if (filterDeviceTypeSelect) filterDeviceTypeSelect.value = deviceTypeFilter;

    if (devicesLastUpdatedEl) {
      devicesLastUpdatedEl.textContent = devicesLastLoadedAt
        ? `Diperbarui ${formatDeviceClock(new Date(devicesLastLoadedAt))}`
        : "";
    }
    if (btnPruneOldDevices) {
      btnPruneOldDevices.hidden = olderThan30Count === 0;
      if (olderThan30Count > 0) {
        btnPruneOldDevices.textContent = `Bersihkan >30 hari (${olderThan30Count})`;
      }
    }

    const q = deviceSearch.trim().toLowerCase();
    const filtered = deviceActivities
      .filter((item) => {
        const online = isDeviceOnline(item, nowMs);
        if (deviceStatusFilter === "online" && !online) return false;
        if (deviceStatusFilter === "today" && !isDeviceSeenToday(item, nowDate)) return false;
        if (deviceStatusFilter === "7d" && !isDeviceSeenWithinDays(item, 7, nowMs)) return false;

        if (deviceRoleFilter !== "all" && item.lastRole !== deviceRoleFilter) return false;
        if (deviceTypeFilter !== "all" && item.deviceType !== deviceTypeFilter) return false;

        if (q) {
          const roleInfo = getDeviceRoleInfo(item.lastRole);
          const pageLabel = getDevicePageLabel(item.currentPage);
          const haystack = [
            item.deviceName,
            item.osName,
            item.browserName,
            item.browserVersion,
            getDeviceTypeLabel(item.deviceType),
            item.locationLabel,
            item.ipAddress,
            item.lastActor,
            roleInfo.label,
            item.lastRole,
            pageLabel,
            online ? "aktif online" : "tidak aktif offline"
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const onlineA = isDeviceOnline(a, nowMs) ? 1 : 0;
        const onlineB = isDeviceOnline(b, nowMs) ? 1 : 0;
        if (onlineA !== onlineB) return onlineB - onlineA;
        return (Date.parse(b.lastSeenAt || "") || 0) - (Date.parse(a.lastSeenAt || "") || 0);
      });

    const totalFiltered = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / DEVICES_PAGE_SIZE));
    if (deviceCurrentPage > totalPages) deviceCurrentPage = totalPages;
    if (deviceCurrentPage < 1) deviceCurrentPage = 1;

    const startIdx = (deviceCurrentPage - 1) * DEVICES_PAGE_SIZE;
    const pageSlice = filtered.slice(startIdx, startIdx + DEVICES_PAGE_SIZE);

    if (devicesCountSummary) {
      if (totalFiltered === 0) {
        devicesCountSummary.textContent = "0 perangkat";
      } else if (totalFiltered <= DEVICES_PAGE_SIZE) {
        devicesCountSummary.textContent =
          totalFiltered === deviceActivities.length
            ? `${totalFiltered} perangkat`
            : `${totalFiltered} dari ${deviceActivities.length} perangkat`;
      } else {
        devicesCountSummary.textContent = `Menampilkan ${startIdx + 1}–${startIdx + pageSlice.length} dari ${totalFiltered} perangkat`;
      }
    }

    if (devicesPaginationEl) {
      devicesPaginationEl.hidden = totalFiltered <= DEVICES_PAGE_SIZE;
      if (devicesPaginationInfoEl) {
        devicesPaginationInfoEl.textContent = `Halaman ${deviceCurrentPage} dari ${totalPages}`;
      }
      if (btnDevicesPrev) btnDevicesPrev.disabled = deviceCurrentPage <= 1;
      if (btnDevicesNext) btnDevicesNext.disabled = deviceCurrentPage >= totalPages;
    }

    if (pageSlice.length === 0) {
      const emptyMsg =
        deviceActivities.length === 0
          ? "Belum ada catatan kunjungan perangkat."
          : deviceStatusFilter === "online"
            ? "Tidak ada perangkat lain yang sesuai dengan filter sedang aktif saat ini."
            : "Tidak ada perangkat yang sesuai dengan filter atau pencarian saat ini.";
      tableDeviceListEl.innerHTML = `<tr class="is-empty-row"><td colspan="5" class="empty-state">${Data.escapeHtml(emptyMsg)}</td></tr>`;
      return;
    }

    tableDeviceListEl.innerHTML = pageSlice
      .map((item) => {
        const online = isDeviceOnline(item, nowMs);
        const isSelf = Boolean(selfDeviceId && item.deviceId === selfDeviceId);
        const title = getDevicePrimaryTitle(item);
        const roleInfo = getDeviceRoleInfo(item.lastRole);
        const pageLabel = getDevicePageLabel(item.currentPage);

        const subParts = [getDeviceTypeLabel(item.deviceType)];
        if (item.osName && !title.toLowerCase().includes(item.osName.toLowerCase())) {
          subParts.push(item.osName);
        }
        if (item.locationLabel) {
          subParts.push(item.locationLabel);
        } else if (item.screenInfo) {
          subParts.push(item.screenInfo);
        }

        const statusHtml = online
          ? `<span class="device-status-pill is-online"><span class="live-dot-sm" aria-hidden="true"></span>Aktif</span>`
          : `<span class="device-status-pill is-offline">Tidak aktif</span>`;

        const sessionStartDate = new Date(Date.parse(item.sessionStartedAt || item.lastSeenAt || ""));
        const validStart = Number.isFinite(sessionStartDate.getTime());
        const primaryTimeText = online
          ? validStart && isSameLocalDay(sessionStartDate, nowDate)
            ? `Aktif sejak ${formatDeviceClock(sessionStartDate)}`
            : `Aktif sekarang · ${formatDeviceClock(new Date(Date.parse(item.lastSeenAt)))}`
          : formatDeviceSmartWhen(item.lastSeenAt, nowMs);

        const secondaryTimeParts = [
          online ? `Terlihat ${formatRelativeTimeId(item.lastSeenAt, nowMs).toLowerCase()}` : formatRelativeTimeId(item.lastSeenAt, nowMs),
          `${item.visitCount} kunjungan`
        ];

        return `
          <tr class="is-clickable" data-row-device="${Data.escapeHtml(item.deviceId)}">
            <td class="col-device-info">
              <div class="device-cell">
                <span class="device-icon-box ${online ? "is-online" : ""}">${getDeviceTypeIconSvg(item.deviceType)}</span>
                <div class="device-cell-text">
                  <div class="device-title-row">
                    <span class="cell-primary">${Data.escapeHtml(title)}</span>
                    ${isSelf ? `<span class="device-self-pill">Perangkat ini</span>` : ""}
                  </div>
                  <div class="cell-secondary">${Data.escapeHtml(subParts.join(" · "))}</div>
                </div>
              </div>
            </td>
            <td class="col-device-status">${statusHtml}</td>
            <td class="col-device-role" data-label="Peran">
              ${item.lastActor ? `<div class="device-actor-name">${Data.escapeHtml(item.lastActor)}</div>` : ""}
              <div><span class="device-role-pill ${roleInfo.pillClass}">${Data.escapeHtml(roleInfo.label)}</span></div>
              <div class="cell-secondary">${Data.escapeHtml(pageLabel)}</div>
            </td>
            <td class="col-device-time" data-label="Waktu">
              <div class="device-time-primary">${Data.escapeHtml(primaryTimeText)}</div>
              <div class="device-time-secondary">${Data.escapeHtml(secondaryTimeParts.join(" · "))}</div>
            </td>
            <td class="cell-right col-actions">
              <div class="action-group">
                <button type="button" class="btn-secondary btn-sm" data-action="device-detail" data-device-id="${Data.escapeHtml(item.deviceId)}">Detail</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderDeviceDetailModalContent(deviceId) {
    const item = deviceActivities.find((d) => d.deviceId === deviceId);
    if (!item || !modalDeviceDetailBody) {
      closeModalDeviceDetail();
      return;
    }

    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const online = isDeviceOnline(item, nowMs);
    const isSelf = Boolean(getCurrentClientDeviceId() && item.deviceId === getCurrentClientDeviceId());
    const roleInfo = getDeviceRoleInfo(item.lastRole);
    const browserDisplay = item.browserVersion
      ? `${item.browserName || "Browser"} ${item.browserVersion}`
      : item.browserName || "-";
    const networkParts = [];
    if (item.ipAddress) networkParts.push(item.ipAddress);
    if (item.locationLabel) networkParts.push(item.locationLabel);
    const screenTzParts = [];
    if (item.screenInfo) screenTzParts.push(item.screenInfo);
    if (item.timezone) screenTzParts.push(item.timezone);

    if (modalDeviceDetailTitle) {
      modalDeviceDetailTitle.textContent = getDevicePrimaryTitle(item) + (isSelf ? " (Perangkat ini)" : "");
    }
    if (modalDeviceDetailStatus) {
      modalDeviceDetailStatus.innerHTML = online
        ? `<span class="device-status-pill is-online"><span class="live-dot-sm" aria-hidden="true"></span>Sedang Aktif</span>`
        : `<span class="device-status-pill is-offline">Tidak Aktif</span>`;
    }

    const sessions = Array.isArray(item.recentSessions) ? item.recentSessions : [];
    const sessionsHtml =
      sessions.length === 0
        ? `<div class="empty-card"><div class="empty-card-desc">Belum ada ringkasan sesi kunjungan.</div></div>`
        : sessions
            .map((sess, idx) => {
              const sMs = Date.parse(sess.startedAt || "");
              const eMs = Date.parse(sess.endedAt || sess.startedAt || "");
              const isLiveSess = idx === 0 && online;
              let whenText = "-";
              if (Number.isFinite(sMs)) {
                const startDate = new Date(sMs);
                const dateLabel = formatDeviceSmartDate(startDate, nowDate);
                const startClock = formatDeviceClock(startDate);
                if (isLiveSess) {
                  whenText = `${dateLabel} · ${startClock} – sekarang`;
                } else if (Number.isFinite(eMs) && Math.abs(eMs - sMs) >= 60 * 1000) {
                  const endDate = new Date(eMs);
                  const endClock = formatDeviceClock(endDate);
                  whenText = isSameLocalDay(startDate, endDate)
                    ? `${dateLabel} · ${startClock} – ${endClock}`
                    : `${dateLabel} ${startClock} – ${formatDeviceSmartDate(endDate, nowDate)} ${endClock}`;
                } else {
                  whenText = `${dateLabel} · ${startClock}`;
                }
              }
              const duration = isLiveSess
                ? `Berlangsung (${formatSessionDuration(sess.startedAt, new Date(nowMs).toISOString())})`
                : formatSessionDuration(sess.startedAt, sess.endedAt);
              const sessRole = getDeviceRoleInfo(sess.role);
              const sessPage = getDevicePageLabel(sess.page);

              return `
                <div class="device-session-row">
                  <div class="device-session-main">
                    <div class="device-session-when">${Data.escapeHtml(whenText)}</div>
                    <div class="device-session-sub">${Data.escapeHtml(sessPage)}${duration ? ` · ${Data.escapeHtml(duration)}` : ""}</div>
                  </div>
                  <div class="device-session-meta">
                    <span class="device-role-pill ${sessRole.pillClass}">${Data.escapeHtml(sessRole.label)}</span>
                  </div>
                </div>
              `;
            })
            .join("");

    modalDeviceDetailBody.innerHTML = `
      <div class="citizen-detail-grid">
        <div>
          <span class="detail-label">Perangkat &amp; Sistem</span>
          <div class="detail-value">${Data.escapeHtml(`${getDeviceTypeLabel(item.deviceType)} · ${item.osName || "-"}`)}</div>
        </div>
        <div>
          <span class="detail-label">Browser</span>
          <div class="detail-value">${Data.escapeHtml(browserDisplay)}</div>
        </div>
        <div>
          <span class="detail-label">Peran Terakhir</span>
          <div class="detail-value">${Data.escapeHtml(roleInfo.label)}</div>
        </div>
        <div>
          <span class="detail-label">Halaman Terakhir</span>
          <div class="detail-value">${Data.escapeHtml(getDevicePageLabel(item.currentPage))}</div>
        </div>
        <div>
          <span class="detail-label">Aktif Terakhir</span>
          <div class="detail-value">${Data.escapeHtml(formatDeviceFullDateTime(item.lastSeenAt, { withSeconds: true }))}</div>
          <div class="detail-subvalue">${Data.escapeHtml(online ? "Aktif sekarang" : formatRelativeTimeId(item.lastSeenAt, nowMs))}</div>
        </div>
        <div>
          <span class="detail-label">Sesi Terakhir Dimulai</span>
          <div class="detail-value">${Data.escapeHtml(formatDeviceFullDateTime(item.sessionStartedAt))}</div>
          <div class="detail-subvalue">${Data.escapeHtml(`Total ${item.visitCount} sesi kunjungan`)}</div>
        </div>
        <div>
          <span class="detail-label">Pertama Mengunjungi</span>
          <div class="detail-value">${Data.escapeHtml(formatDeviceFullDateTime(item.firstSeenAt))}</div>
        </div>
        <div>
          <span class="detail-label">Jaringan / Lokasi</span>
          <div class="detail-value">${Data.escapeHtml(networkParts.join(" · ") || "-")}</div>
        </div>
        <div class="citizen-detail-full">
          <span class="detail-label">Layar &amp; Zona Waktu</span>
          <div class="detail-value">${Data.escapeHtml(screenTzParts.join(" · ") || "-")}</div>
        </div>
      </div>

      <div class="device-sessions-section">
        <div class="device-sessions-head">
          <h4 class="timeline-heading">Riwayat Sesi Terbaru</h4>
          <span class="citizens-summary-count">Maks. 10 sesi terakhir</span>
        </div>
        <div class="device-sessions-list">${sessionsHtml}</div>
      </div>
    `;

    if (btnDeviceDetailDelete) {
      btnDeviceDetailDelete.dataset.deviceId = item.deviceId;
    }
  }

  function openModalDeviceDetail(deviceId) {
    if (currentRole !== "admin" || !modalDeviceDetail) return;
    const item = deviceActivities.find((d) => d.deviceId === deviceId);
    if (!item) return;
    activeDeviceDetailId = item.deviceId;
    renderDeviceDetailModalContent(item.deviceId);
    modalDeviceDetail.hidden = false;
    syncBodyScrollLock();
  }

  function closeModalDeviceDetail() {
    if (modalDeviceDetail) modalDeviceDetail.hidden = true;
    activeDeviceDetailId = "";
    syncBodyScrollLock();
  }

  function openModalDeleteDevice(deviceId) {
    if (currentRole !== "admin" || !modalDeleteDevice) return;
    const item = deviceActivities.find((d) => d.deviceId === deviceId);
    if (!item) return;

    if (deleteDeviceTargetId) deleteDeviceTargetId.value = item.deviceId;
    if (modalDeleteDeviceContext) {
      const roleInfo = getDeviceRoleInfo(item.lastRole);
      modalDeleteDeviceContext.innerHTML = `
        <strong>${Data.escapeHtml(getDevicePrimaryTitle(item))}</strong>
        <span>${Data.escapeHtml(`${getDeviceTypeLabel(item.deviceType)} · ${roleInfo.label} · Terakhir ${formatDeviceSmartWhen(item.lastSeenAt)}`)}</span>
      `;
    }
    modalDeleteDevice.hidden = false;
    syncBodyScrollLock();
  }

  function closeModalDeleteDevice() {
    if (modalDeleteDevice) modalDeleteDevice.hidden = true;
    syncBodyScrollLock();
  }

  async function handleConfirmDeleteDevice() {
    if (currentRole !== "admin" || isDeletingDevice) return;
    const targetId = String(deleteDeviceTargetId ? deleteDeviceTargetId.value : "").trim();
    if (!targetId) {
      closeModalDeleteDevice();
      return;
    }

    isDeletingDevice = true;
    const origText = btnConfirmDeleteDevice ? btnConfirmDeleteDevice.textContent : "";
    if (btnConfirmDeleteDevice) {
      btnConfirmDeleteDevice.disabled = true;
      btnConfirmDeleteDevice.textContent = "Menghapus...";
    }

    try {
      await Data.deleteDeviceActivityRemote(targetId);
      const idx = deviceActivities.findIndex((d) => d.deviceId === targetId);
      if (idx !== -1) deviceActivities.splice(idx, 1);
      closeModalDeleteDevice();
      if (activeDeviceDetailId === targetId) {
        closeModalDeviceDetail();
      }
      renderAll();
      showToast("Catatan aktivitas perangkat berhasil dihapus.", "success");
    } catch (err) {
      console.error("Failed deleting device activity:", err);
      showToast("Gagal menghapus riwayat perangkat.", "error");
    } finally {
      isDeletingDevice = false;
      if (btnConfirmDeleteDevice) {
        btnConfirmDeleteDevice.disabled = false;
        btnConfirmDeleteDevice.textContent = origText || "Hapus Riwayat";
      }
    }
  }

  async function handlePruneOldDevices() {
    if (currentRole !== "admin" || isPruningDevices) return;
    if (typeof Data.pruneOldDeviceActivitiesRemote !== "function") return;

    isPruningDevices = true;
    if (btnPruneOldDevices) btnPruneOldDevices.disabled = true;
    try {
      const removed = await Data.pruneOldDeviceActivitiesRemote(30);
      await loadDeviceActivities({ silent: true });
      if (removed > 0) {
        showToast(`${removed} catatan perangkat lama (>30 hari) dibersihkan.`, "success");
      } else {
        showToast("Tidak ada catatan perangkat yang lebih lama dari 30 hari.", "info");
      }
    } catch (err) {
      console.error("Failed pruning old device activities:", err);
      showToast("Gagal membersihkan catatan perangkat lama.", "error");
    } finally {
      isPruningDevices = false;
      if (btnPruneOldDevices) btnPruneOldDevices.disabled = false;
    }
  }

  // ==========================================================================
  // Event Wiring
  // ==========================================================================
  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", (event) => {
      event.preventDefault();
      if (el.dataset.nav === "complaints" && complaintStatusFilter === "unread") {
        complaintStatusFilter = "all";
      }
      navigateTo(el.dataset.nav);
    });
  });

  document.querySelectorAll('[data-shortcut="unread"]').forEach((el) => {
    el.addEventListener("click", (event) => {
      event.preventDefault();
      openUnreadShortcut();
    });
  });

  if (btnMobileMenu) btnMobileMenu.addEventListener("click", openMobileSidebar);
  if (btnSidebarClose) btnSidebarClose.addEventListener("click", closeMobileSidebar);
  if (sidebarBackdrop) sidebarBackdrop.addEventListener("click", closeMobileSidebar);

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      logoutBtn.disabled = true;
      try {
        if (typeof Data.logout === "function") {
          await Data.logout();
        } else {
          Data.clearSession();
        }
      } finally {
        window.location.href = "index.html?logout=1";
      }
    });
  }

  if (topbarCtaBtn) {
    topbarCtaBtn.addEventListener("click", () => {
      if (currentRole === "petugas") {
        navigateTo("create");
      } else if (currentRole === "admin") {
        navigateTo("citizens");
      } else if (isOfficerRole(currentRole)) {
        complaintScope = "assigned";
        const assigned = getAssignedComplaints();
        const hasDisputed = assigned.some((c) => c.status === "Disanggah");
        const hasRegularProcess = assigned.some((c) => c.status === "Proses");
        if (hasDisputed && !hasRegularProcess) {
          complaintStatusFilter = "Disanggah";
        } else if (hasDisputed) {
          complaintStatusFilter = "all";
        } else {
          complaintStatusFilter = "Proses";
        }
        navigateTo("complaints");
      }
    });
  }

  if (btnSeeAllComplaints) {
    btnSeeAllComplaints.addEventListener("click", () => {
      complaintStatusFilter = "all";
      complaintCategoryFilter = "all";
      navigateTo("complaints");
    });
  }

  if (btnOverviewOpenStats) {
    btnOverviewOpenStats.addEventListener("click", () => {
      navigateTo("statistics");
    });
  }

  if (overviewTopTrends) {
    overviewTopTrends.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-open-stats-period]");
      if (!btn) return;
      statsPeriod = btn.dataset.openStatsPeriod || "month";
      navigateTo("statistics");
    });
  }

  if (statsPeriodControl) {
    statsPeriodControl.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-stats-period]");
      if (!btn) return;
      statsPeriod = btn.dataset.statsPeriod || "month";
      renderStatisticsPage();
    });
  }

  if (statsMonthPicker) {
    statsMonthPicker.addEventListener("change", () => {
      const val = String(statsMonthPicker.value || "").trim();
      if (/^\d{4}-\d{2}$/.test(val)) {
        statsCustomMonth = val;
        statsPeriod = "custom_month";
        renderStatisticsPage();
      }
    });
  }

  if (btnExportStatsCsv) {
    btnExportStatsCsv.addEventListener("click", exportCurrentStatisticsCsv);
  }

  if (statsCategoryTbody) {
    statsCategoryTbody.addEventListener("click", (event) => {
      const row = event.target.closest("[data-stats-category]");
      if (!row) return;
      const catKey = row.dataset.statsCategory || "all";
      complaintScope = "all";
      complaintStatusFilter = "all";
      complaintCategoryFilter = catKey;
      navigateTo("complaints");
    });
  }

  // Admin Personnel Accounts Events
  if (searchAccountsInput) {
    searchAccountsInput.addEventListener("input", () => {
      accountSearch = searchAccountsInput.value;
      renderPersonnelAccountsTable();
    });
  }

  if (filterAccountRoleSelect) {
    filterAccountRoleSelect.addEventListener("change", () => {
      accountRoleFilter = filterAccountRoleSelect.value;
      renderPersonnelAccountsTable();
    });
  }

  if (filterAccountStatusSelect) {
    filterAccountStatusSelect.addEventListener("change", () => {
      accountStatusFilter = filterAccountStatusSelect.value || "all";
      renderPersonnelAccountsTable();
    });
  }

  if (btnRefreshAccounts) {
    btnRefreshAccounts.addEventListener("click", async () => {
      const ok = await loadPersonnelAccounts({ silent: false });
      if (ok) {
        showToast("Daftar akun personel dan status sesi diperbarui.", "info");
      }
    });
  }

  if (formEditAccount) {
    formEditAccount.addEventListener("submit", handleSaveEditAccount);
  }

  if (inpEditAccountRole) {
    inpEditAccountRole.addEventListener("change", () => {
      setEditAccountError("");
      syncEditAccountDivisionWarning();
    });
  }

  if (inpEditAccountUsername) {
    inpEditAccountUsername.addEventListener("input", () => {
      setEditAccountError("");
    });
  }

  if (inpEditAccountPassword) {
    inpEditAccountPassword.addEventListener("input", () => {
      setEditAccountError("");
    });
  }

  if (btnEditAccountForceLogout) {
    btnEditAccountForceLogout.addEventListener("click", handleForceLogoutAccount);
  }

  if (btnRevealAccountPassword) {
    btnRevealAccountPassword.addEventListener("click", handleToggleRevealAccountPassword);
  }

  if (btnCopyAccountPassword) {
    btnCopyAccountPassword.addEventListener("click", handleCopyAccountPassword);
  }

  if (btnConfirmDeleteAccount) {
    btnConfirmDeleteAccount.addEventListener("click", handleConfirmDeleteAccount);
  }

  if (formAddAccount) {
    formAddAccount.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (currentRole !== "admin" || isAddingAccount) return;
      const roleVal = inpAccountRole ? inpAccountRole.value : "petugas";
      const nameVal = inpAccountUsername ? inpAccountUsername.value.trim() : "";
      const passVal = inpAccountPassword ? inpAccountPassword.value : "";

      if (Data.validateUsername) {
        const check = Data.validateUsername(nameVal);
        if (!check.ok) {
          showToast(check.message, "error");
          if (inpAccountUsername) inpAccountUsername.focus();
          return;
        }
      }

      if (Data.validateAccountPassword) {
        const passCheck = Data.validateAccountPassword(passVal);
        if (!passCheck.ok) {
          showToast(passCheck.message, "error");
          if (inpAccountPassword) inpAccountPassword.focus();
          return;
        }
      }

      const roleQuota = getDivisionQuotaInfo(roleVal);
      if (roleQuota.isFull) {
        const roleLabel = (Data.ROLE_META[roleVal] && Data.ROLE_META[roleVal].badge) || roleVal;
        showToast(
          `Kuota akun divisi ${roleLabel} sudah penuh (maksimal ${roleQuota.limit} akun). Hapus atau pindahkan akun yang ada terlebih dahulu.`,
          "error"
        );
        return;
      }

      isAddingAccount = true;
      if (btnAddAccount) btnAddAccount.disabled = true;
      try {
        const created = await Data.createAccountRemote({
          role: roleVal,
          username: nameVal,
          password: passVal
        });
        if (created) {
          personnelAccounts.unshift(created);
        }
        if (inpAccountUsername) inpAccountUsername.value = "";
        if (inpAccountPassword) inpAccountPassword.value = "";
        renderSidebarAndTopbar();
        renderUsersPage();
        loadAccountStatus({ silent: true });
        const roleBadge = (Data.ROLE_META[roleVal] && Data.ROLE_META[roleVal].badge) || roleVal;
        const divNote = !isDivisionActive(roleVal)
          ? " Catatan: divisi ini sedang nonaktif."
          : "";
        showToast(`Akun "${created.username}" (${roleBadge}) berhasil ditambahkan.${divNote}`, "success");
      } catch (err) {
        showToast((err && err.message) || "Gagal menambahkan akun personel.", "error");
      } finally {
        isAddingAccount = false;
        if (btnAddAccount) btnAddAccount.disabled = false;
      }
    });
  }

  if (tableAccountListEl) {
    tableAccountListEl.addEventListener("click", async (event) => {
      if (currentRole !== "admin") return;
      const btn = event.target.closest("[data-action]");
      if (btn) {
        const action = btn.dataset.action;
        const accId = Number(btn.dataset.accountId);
        const target = personnelAccounts.find((a) => a.id === accId);
        if (!target || busyAccountActionIds.has(accId)) return;

        if (action === "reveal-account-password") {
          openModalEditAccount(accId, { autoRevealPassword: true });
        } else if (action === "edit-account") {
          openModalEditAccount(accId);
        } else if (action === "toggle-account") {
          busyAccountActionIds.add(accId);
          renderPersonnelAccountsTable();
          try {
            const result = await Data.updateAccountRemote(accId, { active: !target.active });
            const updated = result && result.account ? result.account : null;
            const idx = personnelAccounts.findIndex((a) => a.id === accId);
            if (idx !== -1 && updated) personnelAccounts[idx] = updated;
            renderUsersPage();
            loadAccountStatus({ silent: true });
            const revNote =
              result && result.sessionsRevoked > 0
                ? ` (${result.sessionsRevoked} sesi aktif dikeluarkan)`
                : "";
            showToast(
              `Akun "${target.username}" sekarang ${updated && updated.active ? "Aktif" : "Nonaktif"}${revNote}.`,
              "success"
            );
          } catch (err) {
            showToast((err && err.message) || "Gagal mengubah status akun.", "error");
          } finally {
            busyAccountActionIds.delete(accId);
            renderPersonnelAccountsTable();
          }
        } else if (action === "delete-account") {
          openModalDeleteAccount(accId);
        }
        return;
      }

      const accRow = event.target.closest("tr[data-row-account]");
      if (accRow && !event.target.closest("button")) {
        openModalEditAccount(Number(accRow.dataset.rowAccount));
      }
    });
  }

  // Clickable KPI metric cards -> jump to filtered Complaints page
  document.querySelectorAll("[data-metric-filter]").forEach((card) => {
    card.addEventListener("click", () => {
      if (card.dataset.metricFilter === "unread") {
        openUnreadShortcut({ preferGlobalIfEmpty: true });
        return;
      }
      complaintScope = "all";
      complaintStatusFilter = card.dataset.metricFilter;
      complaintCategoryFilter = "all";
      navigateTo("complaints");
    });
  });

  // Complaints Page Scope, Status, Category & Search
  document.querySelectorAll("[data-scope]").forEach((btn) => {
    btn.addEventListener("click", () => {
      complaintScope = btn.dataset.scope;
      renderSidebarAndTopbar();
      renderComplaintsPage();
    });
  });

  document.querySelectorAll("[data-status-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      complaintStatusFilter = btn.dataset.statusFilter;
      renderSidebarAndTopbar();
      renderComplaintsPage();
    });
  });

  if (filterComplaintCategory) {
    filterComplaintCategory.addEventListener("change", () => {
      complaintCategoryFilter = filterComplaintCategory.value || "all";
      renderComplaintsPage();
    });
  }

  if (inpKategori) {
    inpKategori.addEventListener("change", () => {
      syncCategoryHintAndRouting(true);
    });
  }

  if (searchComplaintsInput) {
    searchComplaintsInput.addEventListener("input", () => {
      complaintSearch = searchComplaintsInput.value;
      renderComplaintsPage();
    });
  }

  // Create Form & NIK Lookup
  if (inpNik) {
    inpNik.addEventListener("paste", (event) => {
      const pasted = event.clipboardData ? event.clipboardData.getData("text") : "";
      if (!pasted) return;
      event.preventDefault();
      const normalized = Data.normalizeNik(pasted);
      inpNik.value = normalized;
      updateNikCounter();
      if (normalized.length === 16) {
        performNikSearch(true);
      } else {
        clearNikLookup();
        updateCitizenSuggestion();
      }
    });

    inpNik.addEventListener("input", () => {
      const normalized = Data.normalizeNik(inpNik.value);
      if (inpNik.value !== normalized) {
        inpNik.value = normalized;
      }
      updateNikCounter();

      if (normalized.length === 16) {
        performNikSearch(true);
      } else {
        clearNikLookup();
        updateCitizenSuggestion();
      }
    });

    inpNik.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        performNikSearch(true, { focusIfNotFound: true });
      }
    });
  }

  if (inpPelapor) {
    inpPelapor.addEventListener("input", () => {
      if (Data.sanitizePelaporInput) {
        const sanitized = Data.sanitizePelaporInput(inpPelapor.value);
        if (inpPelapor.value !== sanitized) {
          inpPelapor.value = sanitized;
        }
      }
      updatePelaporCounter();
      syncPelaporMismatchUI();
      updateCitizenSuggestion();
    });
  }

  if (inpKontak) {
    inpKontak.addEventListener("paste", (event) => {
      const pasted = event.clipboardData ? event.clipboardData.getData("text") : "";
      if (!pasted || !Data.sanitizePhoneInput) return;
      event.preventDefault();
      const start = inpKontak.selectionStart ?? inpKontak.value.length;
      const end = inpKontak.selectionEnd ?? inpKontak.value.length;
      const merged = inpKontak.value.slice(0, start) + pasted + inpKontak.value.slice(end);
      inpKontak.value = Data.sanitizePhoneInput(merged);
      updateKontakCounter();
      syncKontakHintUI();
      updateCitizenSuggestion();
    });

    inpKontak.addEventListener("input", () => {
      if (Data.sanitizePhoneInput) {
        const sanitized = Data.sanitizePhoneInput(inpKontak.value);
        if (inpKontak.value !== sanitized) {
          inpKontak.value = sanitized;
        }
      }
      updateKontakCounter();
      syncKontakHintUI();
      updateCitizenSuggestion();
    });
  }

  if (inpDetail) {
    inpDetail.addEventListener("input", () => {
      if (Data.sanitizeMultilineText) {
        const sanitized = Data.sanitizeMultilineText(inpDetail.value, INPUT_LIMITS.detailMax);
        if (inpDetail.value !== sanitized) {
          inpDetail.value = sanitized;
        }
      }
      updateDetailCounter();
      clearDuplicateTicketWarning();
    });
  }

  if (modalProcessNote) {
    modalProcessNote.addEventListener("input", () => {
      if (Data.sanitizeMultilineText) {
        const sanitized = Data.sanitizeMultilineText(
          modalProcessNote.value,
          INPUT_LIMITS.processNoteMax
        );
        if (modalProcessNote.value !== sanitized) {
          modalProcessNote.value = sanitized;
        }
      }
      updateProcessNoteCounter();
    });
  }

  if (inpSanggahAlasan) {
    inpSanggahAlasan.addEventListener("input", () => {
      if (Data.sanitizeMultilineText) {
        const sanitized = Data.sanitizeMultilineText(
          inpSanggahAlasan.value,
          INPUT_LIMITS.sanggahAlasanMax
        );
        if (inpSanggahAlasan.value !== sanitized) {
          inpSanggahAlasan.value = sanitized;
        }
      }
      updateSanggahCounters();
    });
  }

  if (inpSanggahBukti) {
    inpSanggahBukti.addEventListener("input", () => {
      const sanitized = String(inpSanggahBukti.value || "")
        .replace(/[\u0000-\u001F\u007F]/g, " ")
        .slice(0, INPUT_LIMITS.sanggahBuktiMax);
      if (inpSanggahBukti.value !== sanitized) {
        inpSanggahBukti.value = sanitized;
      }
      updateSanggahCounters();
    });
  }

  if (pelaporMismatchBox) {
    pelaporMismatchBox.addEventListener("change", (event) => {
      if (event.target && event.target.id === "chk-confirm-name-update") {
        confirmNameUpdate = Boolean(event.target.checked);
      }
    });
  }

  if (btnSearchNik) {
    btnSearchNik.addEventListener("click", () => {
      performNikSearch(true, { focusIfNotFound: true });
    });
  }

  if (demoNikList) {
    demoNikList.addEventListener("click", (event) => {
      const item = event.target.closest("[data-demo-nik]");
      if (!item || !inpNik) return;
      inpNik.value = item.dataset.demoNik;
      performNikSearch(true);
    });
  }

  if (formComplaint) {
    formComplaint.addEventListener("submit", handleCreateComplaint);
  }

  if (btnResetComplaint) {
    btnResetComplaint.addEventListener("click", () => {
      formComplaint.reset();
      syncCategoryHintAndRouting(false);
      complaintUploader.clear();
      clearPendingCreateInteractions();
      clearNikLookup();
      clearCitizenSuggestion();
      updateCreateFormCounters();
      setInitialWaktuLapor();
      showToast("Formulir telah dibersihkan", "info");
    });
  }

  if (btnAddCreateContact) {
    btnAddCreateContact.addEventListener("click", () => {
      const res = addPendingCreateInteraction({ silentIfEmpty: false });
      if (res.ok && res.added && inpCreateContactName) {
        inpCreateContactName.focus();
      }
    });
  }

  if (btnAddProcessContact) {
    btnAddProcessContact.addEventListener("click", () => {
      const res = addPendingProcessInteraction({ silentIfEmpty: false });
      if (res.ok && res.added && inpProcessContactName) {
        inpProcessContactName.focus();
      }
    });
  }

  if (btnDrawerToggleInteraction) {
    btnDrawerToggleInteraction.addEventListener("click", () => {
      if (!formDrawerInteraction) return;
      const willShow = formDrawerInteraction.hidden;
      formDrawerInteraction.hidden = !willShow;
      btnDrawerToggleInteraction.textContent = willShow ? "Tutup Form" : "+ Tambah Record";
      if (willShow && inpDrawerContactName) {
        inpDrawerContactName.focus();
      }
    });
  }

  if (btnDrawerCancelInteraction) {
    btnDrawerCancelInteraction.addEventListener("click", closeDrawerInteractionForm);
  }

  if (formDrawerInteraction) {
    formDrawerInteraction.addEventListener("submit", handleSubmitDrawerInteraction);
  }

  if (modalCitizenDetailBody) {
    modalCitizenDetailBody.addEventListener("submit", (event) => {
      const formEl = event.target.closest("#form-citizen-interaction");
      if (!formEl) return;
      event.preventDefault();
      handleSubmitCitizenInteraction(formEl);
    });
  }

  // Admin Users Search, Filter & Modal
  if (searchUsersInput) {
    searchUsersInput.addEventListener("input", () => {
      userSearch = searchUsersInput.value;
      renderUsersPage();
    });
  }

  if (filterUserRoleSelect) {
    filterUserRoleSelect.addEventListener("change", () => {
      userRoleFilter = filterUserRoleSelect.value;
      renderUsersPage();
    });
  }

  if (formUser) {
    formUser.addEventListener("submit", handleSaveUser);
  }

  // Process Modal Radios & Submit
  processActionRadios.forEach((radio) => {
    radio.addEventListener("change", syncProcessChoiceUI);
  });

  if (formProcess) {
    formProcess.addEventListener("submit", handleProcessComplaint);
  }

  if (drawerProcessBtn) {
    drawerProcessBtn.addEventListener("click", () => {
      const ticketId = drawerProcessBtn.dataset.ticket;
      if (ticketId) openModalProcess(ticketId);
    });
  }

  if (drawerSanggahBtn) {
    drawerSanggahBtn.addEventListener("click", () => {
      const ticketId = drawerSanggahBtn.dataset.ticket;
      if (ticketId) openModalSanggah(ticketId);
    });
  }

  if (drawerDeleteBtn) {
    drawerDeleteBtn.addEventListener("click", () => {
      const ticketId = drawerDeleteBtn.dataset.ticket;
      if (ticketId) openModalDeleteTicket(ticketId);
    });
  }

  if (btnConfirmDeleteTicket) {
    btnConfirmDeleteTicket.addEventListener("click", handleConfirmDeleteTicket);
  }

  if (searchCitizensInput) {
    searchCitizensInput.addEventListener("input", () => {
      citizenSearch = searchCitizensInput.value;
      renderCitizensPage();
    });
  }

  if (filterCitizenStatusSelect) {
    filterCitizenStatusSelect.addEventListener("change", () => {
      citizenStatusFilter = filterCitizenStatusSelect.value;
      renderCitizensPage();
    });
  }

  if (btnCitizenDetailDelete) {
    btnCitizenDetailDelete.addEventListener("click", () => {
      const nik = btnCitizenDetailDelete.dataset.nik;
      if (nik) openModalDeleteCitizen(nik);
    });
  }

  if (btnConfirmDeleteCitizen) {
    btnConfirmDeleteCitizen.addEventListener("click", handleConfirmDeleteCitizen);
  }

  if (formNotifyEmail) {
    formNotifyEmail.addEventListener("submit", handleRegisterNotifyEmail);
  }

  if (inpNotifyEmail) {
    inpNotifyEmail.addEventListener("input", () => {
      syncNotifyEmailInputFeedback();
    });
  }

  if (inpNotifyUnit) {
    inpNotifyUnit.addEventListener("change", () => {
      syncNotifyUnitHint();
      syncNotifyEmailInputFeedback();
    });
  }

  if (searchNotifyEmailsInput) {
    searchNotifyEmailsInput.addEventListener("input", () => {
      notifySearch = searchNotifyEmailsInput.value;
      renderNotificationsPage();
    });
  }

  if (filterNotifyUnitSelect) {
    filterNotifyUnitSelect.addEventListener("change", () => {
      notifyUnitFilter = filterNotifyUnitSelect.value || "all";
      renderNotificationsPage();
    });
  }

  if (btnConfirmDeleteNotify) {
    btnConfirmDeleteNotify.addEventListener("click", handleConfirmDeleteNotifyEmail);
  }

  if (formSanggah) {
    formSanggah.addEventListener("submit", handleSubmitSanggah);
  }

  if (btnPreviewDownload) {
    btnPreviewDownload.addEventListener("click", async () => {
      if (!activePreviewContext || !Attachments) return;
      const ok = await Attachments.downloadAttachment(
        activePreviewContext.meta,
        activePreviewContext.blob
      );
      if (ok) {
        showToast(`Mengunduh "${activePreviewContext.meta.originalName}"`, "info");
      } else {
        showToast("Gagal mengunduh file lampiran.", "error");
      }
    });
  }

  // Global Delegated Clicks (Rows, Actions, Backdrops)
  document.addEventListener("click", (event) => {
    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === "detail") {
        openDetailDrawer(actionEl.dataset.ticket);
      } else if (action === "process") {
        openModalProcess(actionEl.dataset.ticket);
      } else if (action === "sanggah") {
        openModalSanggah(actionEl.dataset.ticket);
      } else if (action === "delete-ticket") {
        openModalDeleteTicket(actionEl.dataset.ticket);
      } else if (action === "citizen-detail") {
        openModalCitizenDetail(actionEl.dataset.nik);
      } else if (action === "delete-citizen") {
        openModalDeleteCitizen(actionEl.dataset.nik);
      } else if (action === "open-ticket-from-citizen") {
        const ticketId = actionEl.dataset.ticket;
        closeModalCitizenDetail();
        if (ticketId) openDetailDrawer(ticketId);
      } else if (action === "remove-pending-interaction") {
        const scope = actionEl.dataset.interactionScope || "";
        const idx = Number.parseInt(actionEl.dataset.index || "-1", 10);
        if (Number.isFinite(idx) && idx >= 0) {
          if (scope === "create" && idx < pendingCreateInteractions.length) {
            pendingCreateInteractions.splice(idx, 1);
            renderPendingCreateInteractions();
          } else if (scope === "process" && idx < pendingProcessInteractions.length) {
            pendingProcessInteractions.splice(idx, 1);
            renderPendingProcessInteractions();
          }
        }
      } else if (action === "delete-interaction") {
        handleDeleteInteractionRecord(actionEl.dataset.interactionId || "");
      } else if (action === "toggle-citizen-interaction-form") {
        const formEl = modalCitizenDetailBody && modalCitizenDetailBody.querySelector("#form-citizen-interaction");
        if (formEl) {
          const willShow = formEl.hidden;
          formEl.hidden = !willShow;
          actionEl.textContent = willShow ? "Tutup Form" : "+ Tambah Record";
          if (willShow) {
            const nameInput = formEl.querySelector('[name="staffName"]');
            if (nameInput) nameInput.focus();
          }
        }
      } else if (action === "cancel-citizen-interaction-form") {
        const formEl = modalCitizenDetailBody && modalCitizenDetailBody.querySelector("#form-citizen-interaction");
        const toggleBtn = modalCitizenDetailBody && modalCitizenDetailBody.querySelector('[data-action="toggle-citizen-interaction-form"]');
        if (formEl) {
          formEl.reset();
          formEl.hidden = true;
        }
        if (toggleBtn) toggleBtn.textContent = "+ Tambah Record";
      } else if (action === "mark-unread") {
        markComplaintUnreadForCurrentRole(actionEl.dataset.ticket);
      } else if (action === "show-all-unread") {
        complaintScope = "all";
        complaintStatusFilter = "unread";
        renderSidebarAndTopbar();
        renderComplaintsPage();
      } else if (action === "filter-nik") {
        const nik = actionEl.dataset.nik || "";
        closeModalCitizenDetail();
        closeDetailDrawer();
        complaintScope = "all";
        complaintStatusFilter = "all";
        complaintCategoryFilter = "all";
        complaintSearch = nik;
        if (searchComplaintsInput) searchComplaintsInput.value = nik;
        navigateTo("complaints");
      } else if (action === "filter-category") {
        const catKey = actionEl.dataset.categoryKey || "all";
        complaintScope = "all";
        complaintStatusFilter = "all";
        complaintCategoryFilter = catKey;
        complaintSearch = "";
        if (searchComplaintsInput) searchComplaintsInput.value = "";
        navigateTo("complaints");
      } else if (action === "restore-registered-name") {
        if (matchedCitizen && inpPelapor) {
          inpPelapor.value = matchedCitizen.nama;
          updatePelaporCounter();
          clearPelaporMismatch();
          updateCitizenSuggestion();
          showToast(`Nama dikembalikan ke "${matchedCitizen.nama}"`, "info");
        }
      } else if (action === "use-citizen-suggestion") {
        const nik = actionEl.dataset.nik || "";
        if (nik && inpNik) {
          inpNik.value = nik;
          performNikSearch(true);
          clearCitizenSuggestion();
          if (inpDetail) inpDetail.focus();
        }
      } else if (action === "confirm-duplicate-submit") {
        bypassDuplicateTicket = true;
        if (formComplaint) {
          formComplaint.requestSubmit();
        }
      } else if (action === "edit-user") {
        openModalUser(parseInt(actionEl.dataset.id, 10));
      } else if (action === "filter-accounts-by-role") {
        const targetRole = actionEl.dataset.role || "all";
        accountRoleFilter = targetRole;
        accountStatusFilter = "all";
        if (filterAccountRoleSelect) filterAccountRoleSelect.value = accountRoleFilter;
        if (filterAccountStatusSelect) filterAccountStatusSelect.value = "all";
        renderPersonnelAccountsTable();
        if (accountsPanel && typeof accountsPanel.scrollIntoView === "function") {
          accountsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      } else if (action === "toggle-notify-email") {
        handleToggleNotifyEmail(actionEl.dataset.id);
      } else if (action === "test-notify-email") {
        handleTestNotifyEmail(actionEl.dataset.id);
      } else if (action === "delete-notify-email") {
        openModalDeleteNotifyEmail(actionEl.dataset.id);
      } else if (action === "device-detail") {
        openModalDeviceDetail(actionEl.dataset.deviceId);
      } else if (action === "delete-device") {
        openModalDeleteDevice(actionEl.dataset.deviceId);
      } else if (action === "preview-attachment") {
        openAttachmentPreview(
          actionEl.dataset.attachmentId || "",
          actionEl.dataset.attachmentScope || ""
        );
      } else if (action === "download-attachment") {
        const found = findAttachmentEntry(actionEl.dataset.attachmentId || "", "");
        if (found && Attachments) {
          Attachments.downloadAttachment(found.meta, found.blob).then((ok) => {
            if (ok) {
              showToast(`Mengunduh "${found.meta.originalName}"`, "info");
            } else {
              showToast("Data file tidak ditemukan di penyimpanan server lokal.", "error");
            }
          });
        }
      } else if (action === "remove-pending-attachment") {
        const attId = actionEl.dataset.attachmentId || "";
        const attScope = actionEl.dataset.attachmentScope || "";
        if (attScope === "pending-sanggah") {
          sanggahUploader.removeById(attId);
        } else {
          complaintUploader.removeById(attId);
        }
      } else if (action === "dismiss-upload-alerts") {
        if (actionEl.dataset.attachmentScope === "pending-sanggah") {
          sanggahUploader.clearAlerts();
        } else {
          complaintUploader.clearAlerts();
        }
      } else if (action === "close-preview") {
        closeAttachmentPreview();
      } else if (action === "close-drawer") {
        closeDetailDrawer();
      } else if (action === "close-modal") {
        if (modalDeleteAccount && !modalDeleteAccount.hidden) {
          closeModalDeleteAccount();
          return;
        }
        if (modalEditAccount && !modalEditAccount.hidden) {
          closeModalEditAccount();
          return;
        }
        if (modalDeleteNotifyEmail && !modalDeleteNotifyEmail.hidden) {
          closeModalDeleteNotifyEmail();
          return;
        }
        if (modalDeleteDevice && !modalDeleteDevice.hidden) {
          closeModalDeleteDevice();
          return;
        }
        if (modalDeviceDetail && !modalDeviceDetail.hidden) {
          closeModalDeviceDetail();
          return;
        }
        if (modalDeleteCitizen && !modalDeleteCitizen.hidden) {
          closeModalDeleteCitizen();
          return;
        }
        if (modalDeleteTicket && !modalDeleteTicket.hidden) {
          closeModalDeleteTicket();
          return;
        }
        closeModalProcess();
        closeModalSanggah();
        closeModalUser();
        closeModalCitizenDetail();
        closeModalDeleteNotifyEmail();
        closeModalEditAccount();
        closeModalDeleteAccount();
      }
      return;
    }

    const rowEl = event.target.closest("tr[data-row-ticket]");
    if (rowEl && !event.target.closest("button")) {
      openDetailDrawer(rowEl.dataset.rowTicket);
      return;
    }

    const citizenRowEl = event.target.closest("tr[data-row-citizen]");
    if (citizenRowEl && !event.target.closest("button")) {
      openModalCitizenDetail(citizenRowEl.dataset.rowCitizen);
      return;
    }

    const deviceRowEl = event.target.closest("tr[data-row-device]");
    if (deviceRowEl && !event.target.closest("button")) {
      openModalDeviceDetail(deviceRowEl.dataset.rowDevice);
      return;
    }

    if (event.target === modalAttachmentPreview) {
      closeAttachmentPreview();
    } else if (event.target === drawerDetail) {
      closeDetailDrawer();
    } else if (event.target === modalProcess) {
      closeModalProcess();
    } else if (event.target === modalSanggah) {
      closeModalSanggah();
    } else if (event.target === modalUser) {
      closeModalUser();
    } else if (event.target === modalDeleteTicket) {
      closeModalDeleteTicket();
    } else if (event.target === modalDeleteCitizen) {
      closeModalDeleteCitizen();
    } else if (event.target === modalCitizenDetail) {
      closeModalCitizenDetail();
    } else if (event.target === modalDeleteNotifyEmail) {
      closeModalDeleteNotifyEmail();
    } else if (event.target === modalDeleteDevice) {
      closeModalDeleteDevice();
    } else if (event.target === modalDeviceDetail) {
      closeModalDeviceDetail();
    } else if (event.target === modalDeleteAccount) {
      closeModalDeleteAccount();
    } else if (event.target === modalEditAccount) {
      closeModalEditAccount();
    }
  });

  // Account Presence Page Event Listeners (All Roles)
  document.querySelectorAll("[data-presence-kpi]").forEach((card) => {
    card.addEventListener("click", () => {
      presenceStatusFilter = card.dataset.presenceKpi || "all";
      renderPresencePage();
    });
  });

  document.querySelectorAll("[data-presence-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      presenceStatusFilter = btn.dataset.presenceStatus || "all";
      renderPresencePage();
    });
  });

  if (presenceDivisionGridEl) {
    presenceDivisionGridEl.addEventListener("click", (event) => {
      const card = event.target.closest("[data-presence-division]");
      if (!card) return;
      const roleKey = card.dataset.presenceDivision || "all";
      presenceRoleFilter = presenceRoleFilter === roleKey ? "all" : roleKey;
      renderPresencePage();
    });
  }

  if (filterPresenceRoleSelect) {
    filterPresenceRoleSelect.addEventListener("change", () => {
      presenceRoleFilter = filterPresenceRoleSelect.value || "all";
      renderPresencePage();
    });
  }

  if (searchPresenceInput) {
    searchPresenceInput.addEventListener("input", () => {
      presenceSearch = searchPresenceInput.value;
      renderPresencePage();
    });
  }

  if (btnRefreshPresence) {
    btnRefreshPresence.addEventListener("click", async () => {
      const ok = await loadAccountStatus({ silent: false });
      if (ok) {
        showToast("Status akun berhasil diperbarui.", "info");
      }
    });
  }

  // Device Activity Page Event Listeners (Admin)
  document.querySelectorAll("[data-device-kpi]").forEach((card) => {
    card.addEventListener("click", () => {
      deviceStatusFilter = card.dataset.deviceKpi || "all";
      deviceCurrentPage = 1;
      renderDevicesPage();
    });
  });

  document.querySelectorAll("[data-device-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      deviceStatusFilter = btn.dataset.deviceStatus || "all";
      deviceCurrentPage = 1;
      renderDevicesPage();
    });
  });

  if (filterDeviceRoleSelect) {
    filterDeviceRoleSelect.addEventListener("change", () => {
      deviceRoleFilter = filterDeviceRoleSelect.value || "all";
      deviceCurrentPage = 1;
      renderDevicesPage();
    });
  }

  if (filterDeviceTypeSelect) {
    filterDeviceTypeSelect.addEventListener("change", () => {
      deviceTypeFilter = filterDeviceTypeSelect.value || "all";
      deviceCurrentPage = 1;
      renderDevicesPage();
    });
  }

  if (searchDevicesInput) {
    searchDevicesInput.addEventListener("input", () => {
      deviceSearch = searchDevicesInput.value;
      deviceCurrentPage = 1;
      renderDevicesPage();
    });
  }

  if (btnRefreshDevices) {
    btnRefreshDevices.addEventListener("click", async () => {
      const ok = await loadDeviceActivities({ silent: false });
      if (ok) {
        showToast("Daftar aktivitas perangkat diperbarui.", "info");
      }
    });
  }

  if (btnPruneOldDevices) {
    btnPruneOldDevices.addEventListener("click", handlePruneOldDevices);
  }

  if (btnDevicesPrev) {
    btnDevicesPrev.addEventListener("click", () => {
      if (deviceCurrentPage > 1) {
        deviceCurrentPage -= 1;
        renderDevicesPage();
      }
    });
  }

  if (btnDevicesNext) {
    btnDevicesNext.addEventListener("click", () => {
      deviceCurrentPage += 1;
      renderDevicesPage();
    });
  }

  if (btnDeviceDetailDelete) {
    btnDeviceDetailDelete.addEventListener("click", () => {
      const targetId = btnDeviceDetailDelete.dataset.deviceId || activeDeviceDetailId;
      if (targetId) openModalDeleteDevice(targetId);
    });
  }

  if (btnConfirmDeleteDevice) {
    btnConfirmDeleteDevice.addEventListener("click", handleConfirmDeleteDevice);
  }

  document.addEventListener("keydown", (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "u") {
      event.preventDefault();
      closeModalProcess();
      closeModalSanggah();
      closeModalUser();
      closeModalDeleteTicket();
      closeModalDeleteCitizen();
      closeModalCitizenDetail();
      closeModalDeleteNotifyEmail();
      closeModalDeleteDevice();
      closeModalDeviceDetail();
      closeModalDeleteAccount();
      closeModalEditAccount();
      closeAttachmentPreview();
      closeDetailDrawer();
      openUnreadShortcut({ preferGlobalIfEmpty: true });
      return;
    }
    if (event.key === "Escape") {
      if (modalAttachmentPreview && !modalAttachmentPreview.hidden) {
        closeAttachmentPreview();
      } else if (modalDeleteAccount && !modalDeleteAccount.hidden) {
        closeModalDeleteAccount();
      } else if (modalEditAccount && !modalEditAccount.hidden) {
        closeModalEditAccount();
      } else if (modalDeleteDevice && !modalDeleteDevice.hidden) {
        closeModalDeleteDevice();
      } else if (modalDeviceDetail && !modalDeviceDetail.hidden) {
        closeModalDeviceDetail();
      } else if (modalDeleteNotifyEmail && !modalDeleteNotifyEmail.hidden) {
        closeModalDeleteNotifyEmail();
      } else if (modalDeleteCitizen && !modalDeleteCitizen.hidden) {
        closeModalDeleteCitizen();
      } else if (modalCitizenDetail && !modalCitizenDetail.hidden) {
        closeModalCitizenDetail();
      } else if (modalDeleteTicket && !modalDeleteTicket.hidden) {
        closeModalDeleteTicket();
      } else if (modalSanggah && !modalSanggah.hidden) {
        closeModalSanggah();
      } else if (!modalProcess.hidden) {
        closeModalProcess();
      } else if (!modalUser.hidden) {
        closeModalUser();
      } else if (!drawerDetail.hidden) {
        closeDetailDrawer();
      } else if (sidebar.classList.contains("is-open")) {
        closeMobileSidebar();
      }
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key === "portal_pengaduan_logout_signal") {
      Data.clearSession();
      window.location.replace("index.html?logout=1");
      return;
    }
    if (
      event.key === "portal_pengaduan_session" ||
      event.key === null
    ) {
      const latestSession = Data.getSession();
      if (!latestSession || !latestSession.role) {
        window.location.replace("index.html?logout=1");
      }
    }
  });

  async function refreshAllFromServer({ silent = false } = {}) {
    if (isSyncingData) return false;
    isSyncingData = true;
    try {
      const [
        remoteRoles,
        remoteComplaints,
        remoteCitizens,
        remoteInteractions,
        remoteNotifyEmails,
        remoteDevices,
        remoteAccounts,
        remoteAccountStatus
      ] = await Promise.all([
        Data.fetchRoles(),
        Data.fetchComplaints(),
        Data.fetchCitizens(),
        typeof Data.fetchInteractions === "function"
          ? Data.fetchInteractions().catch(() => citizenInteractions)
          : Promise.resolve([]),
        typeof Data.fetchUnitNotificationEmails === "function"
          ? Data.fetchUnitNotificationEmails()
          : Promise.resolve([]),
        currentRole === "admin" && typeof Data.fetchDeviceActivities === "function"
          ? Data.fetchDeviceActivities({ limit: 200 }).catch(() => deviceActivities)
          : Promise.resolve(deviceActivities),
        currentRole === "admin" && typeof Data.fetchAccounts === "function"
          ? Data.fetchAccounts().catch(() => personnelAccounts)
          : Promise.resolve(personnelAccounts),
        typeof Data.fetchAccountStatus === "function"
          ? Data.fetchAccountStatus().catch(() => null)
          : Promise.resolve(null)
      ]);

      users = Array.isArray(remoteRoles) ? remoteRoles : users;
      complaints = Array.isArray(remoteComplaints) ? remoteComplaints : [];
      citizens = Array.isArray(remoteCitizens) ? remoteCitizens : [];
      citizenInteractions = Array.isArray(remoteInteractions) ? remoteInteractions : [];
      refreshInteractionStaffSuggestions();
      unitNotificationEmails = Array.isArray(remoteNotifyEmails) ? remoteNotifyEmails : [];
      if (currentRole === "admin" && Array.isArray(remoteDevices)) {
        deviceActivities = remoteDevices;
        devicesLastLoadedAt = Date.now();
      }
      if (currentRole === "admin" && Array.isArray(remoteAccounts)) {
        personnelAccounts = remoteAccounts;
        accountsLastLoadedAt = Date.now();
      }
      if (remoteAccountStatus && Array.isArray(remoteAccountStatus.items)) {
        accountStatusList = remoteAccountStatus.items;
        accountStatusSummary = remoteAccountStatus.summary || accountStatusSummary;
        accountStatusLastLoadedAt = Date.now();
      }
      lastSyncedAt = Date.now();

      // If current non-admin role was deactivated remotely by Admin, sign out immediately
      const currentRoleRow = users.find((r) => r.role === currentRole);
      if (currentRole !== "admin" && currentRoleRow && !currentRoleRow.active) {
        await Data.logout();
        window.location.replace("index.html?auth=inactive");
        return false;
      }

      renderDemoNikList();
      renderAll();
      return true;
    } catch (err) {
      if (
        err &&
        (err.reason === "account_inactive" ||
          err.reason === "role_inactive" ||
          err.status === 401)
      ) {
        Data.clearSession();
        window.location.replace(
          err.status === 401 ? "index.html?auth=required" : "index.html?auth=inactive"
        );
        return false;
      }
      console.error("Failed to sync from local server:", err);
      if (!silent) {
        showToast("Gagal memuat data dari server lokal. Periksa koneksi jaringan LAN kantor.", "error");
      }
      return false;
    } finally {
      isSyncingData = false;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastSyncedAt > 15000) {
      refreshAllFromServer({ silent: true });
    }
  });

  // Initialize UI & Load Live Data from Local Server
  populateCategorySelects();
  populateInteractionRoleSelects();
  syncCategoryHintAndRouting(false);
  updateCreateFormCounters();
  updateProcessNoteCounter();
  updateSanggahCounters();
  setInitialWaktuLapor();
  renderAll();

  // Start non-spammy device presence heartbeat for current portal session
  if (
    window.PortalDeviceTracker &&
    typeof window.PortalDeviceTracker.start === "function"
  ) {
    window.PortalDeviceTracker.start({ page: currentPage }).then(() => {
      if (currentRole === "admin") {
        loadDeviceActivities({ silent: true });
      }
    });
  }

  // Quiet background refresh for Account Login Presence (ALL roles)
  setInterval(() => {
    if (document.hidden) return;
    const elapsed = Date.now() - accountStatusLastLoadedAt;
    if (currentPage === "presence" && elapsed >= 14000) {
      loadAccountStatus({ silent: true });
    } else if (currentPage !== "presence" && elapsed >= 45000) {
      loadAccountStatus({ silent: true });
    }
  }, 15000);

  // Quiet background refresh for Admin device monitor & personnel accounts (no toasts/flicker)
  if (currentRole === "admin") {
    setInterval(() => {
      if (document.hidden) return;
      const elapsed = Date.now() - devicesLastLoadedAt;
      if (currentPage === "devices" && elapsed >= 18000) {
        loadDeviceActivities({ silent: true });
      } else if (currentPage !== "devices" && elapsed >= 60000) {
        loadDeviceActivities({ silent: true });
      }
      if (currentPage === "users" && Date.now() - accountsLastLoadedAt >= 18000) {
        loadPersonnelAccounts({ silent: true });
      }
    }, 20000);
  }

  await refreshAllFromServer({ silent: false });
})();
