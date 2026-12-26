(function () {
  const form = document.getElementById("login-form");
  const signupForm = document.getElementById("signup-form");
  if (!form) return;

  const loginTitle = document.getElementById("login-title");
  const authModeTabs = document.getElementById("auth-mode-tabs");
  const tabModeLogin = document.getElementById("tab-mode-login");
  const tabModeSignup = document.getElementById("tab-mode-signup");
  const btnGoSignup = document.getElementById("btn-go-signup");
  const btnGoLogin = document.getElementById("btn-go-login");

  // Login form elements
  const roleGrid = document.getElementById("role-grid");
  const roleError = document.getElementById("role-error");
  const roleRadios = Array.from(form.querySelectorAll('input[name="role"]'));
  const roleCards = Array.from(form.querySelectorAll(".role-card"));
  const loginUsernameField = document.getElementById("login-username-field");
  const loginUsernameInput = document.getElementById("login-username");
  const loginUsernameError = document.getElementById("login-username-error");
  const passwordInput = document.getElementById("password");
  const rememberInput = document.getElementById("remember");
  const passwordError = document.getElementById("password-error");
  const statusBanner = document.getElementById("status-banner");
  const submitBtn = document.getElementById("submit-btn");
  const btnText = submitBtn.querySelector(".btn-text");
  const btnSpinner = submitBtn.querySelector(".btn-spinner");
  const togglePasswordBtn = document.getElementById("toggle-password");

  // Signup form elements
  const signupRoleGrid = document.getElementById("signup-role-grid");
  const signupRoleError = document.getElementById("signup-role-error");
  const signupRoleRadios = signupForm
    ? Array.from(signupForm.querySelectorAll('input[name="signup_role"]'))
    : [];
  const signupRoleCards = signupForm
    ? Array.from(signupForm.querySelectorAll(".role-card"))
    : [];
  const signupUsernameInput = document.getElementById("signup-username");
  const signupUsernameError = document.getElementById("signup-username-error");
  const signupPasswordInput = document.getElementById("signup-password");
  const signupPasswordError = document.getElementById("signup-password-error");
  const toggleSignupPasswordBtn = document.getElementById("toggle-signup-password");
  const signupPasswordConfirmInput = document.getElementById("signup-password-confirm");
  const signupPasswordConfirmError = document.getElementById("signup-password-confirm-error");
  const toggleSignupPasswordConfirmBtn = document.getElementById("toggle-signup-password-confirm");
  const signupSubmitBtn = document.getElementById("signup-submit-btn");
  const signupBtnText = signupSubmitBtn ? signupSubmitBtn.querySelector(".btn-text") : null;
  const signupBtnSpinner = signupSubmitBtn ? signupSubmitBtn.querySelector(".btn-spinner") : null;

  // Active session panel
  const activeSessionPanel = document.getElementById("active-session-panel");
  const activeSessionCaptionEl = activeSessionPanel
    ? activeSessionPanel.querySelector(".active-session-caption")
    : null;
  const activeSessionRoleEl = document.getElementById("active-session-role");
  const btnSessionLogout = document.getElementById("btn-session-logout");

  // Shared Local Offline SVG CAPTCHA elements
  const captchaField = document.getElementById("captcha-field");
  const captchaShell = document.getElementById("captcha-shell");
  const captchaStatus = document.getElementById("captcha-status");
  const captchaStatusText = document.getElementById("captcha-status-text");
  const captchaRetryBtn = document.getElementById("btn-captcha-retry");
  const captchaRefreshBtn = document.getElementById("btn-captcha-refresh");
  const captchaImage = document.getElementById("captcha-image");
  const captchaInput = document.getElementById("captcha-input");
  const captchaError = document.getElementById("captcha-error");

  const LOGIN_GUARD_STORAGE_KEY = "portal_pengaduan_login_guard";
  const SESSION_STORAGE_KEY = "portal_pengaduan_session";
  const LOGOUT_SIGNAL_STORAGE_KEY = "portal_pengaduan_logout_signal";

  let authMode = "login"; // 'login' | 'signup'
  let isSubmitting = false;
  let isSigningUp = false;
  let isSubmittingForgotAccount = false;
  let isLockedOut = false;
  let lockoutTimerId = null;

  let captchaEnabled = true;
  let captchaId = "";
  let isLoadingCaptcha = false;
  const signupQuotasMap = new Map();

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showBanner(message, variant = "info", htmlContent = null) {
    if (htmlContent !== null) {
      statusBanner.innerHTML = htmlContent;
    } else {
      statusBanner.textContent = message;
    }
    statusBanner.classList.toggle("is-success", variant === "success");
    statusBanner.classList.toggle("is-error", variant === "error");
    statusBanner.hidden = false;
  }

  function hideBanner({ force = false } = {}) {
    if (isLockedOut && authMode === "login" && !force) return;
    statusBanner.hidden = true;
    statusBanner.textContent = "";
    statusBanner.classList.remove("is-success", "is-error");
  }

  function setPasswordInputVisibility(inputEl, toggleBtnEl, visible, labelShow = "Tampilkan kata sandi", labelHide = "Sembunyikan kata sandi") {
    if (!inputEl || !toggleBtnEl) return;
    inputEl.type = visible ? "text" : "password";
    toggleBtnEl.classList.toggle("is-visible", visible);
    toggleBtnEl.setAttribute("aria-pressed", String(visible));
    toggleBtnEl.setAttribute("aria-label", visible ? labelHide : labelShow);
  }

  function setPasswordVisibility(visible) {
    setPasswordInputVisibility(passwordInput, togglePasswordBtn, visible);
  }

  function formatCountdown(ms) {
    const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function setFieldError(input, errorEl, message) {
    if (errorEl) errorEl.textContent = message;
    if (!input) return;
    if (message) {
      input.setAttribute("aria-invalid", "true");
    } else {
      input.removeAttribute("aria-invalid");
    }
  }

  function setRoleError(message, gridEl = roleGrid, errEl = roleError) {
    if (errEl) errEl.textContent = message;
    if (!gridEl) return;
    if (message) {
      gridEl.setAttribute("aria-invalid", "true");
    } else {
      gridEl.removeAttribute("aria-invalid");
    }
  }

  function setCaptchaError(message) {
    if (captchaError) {
      captchaError.textContent = message;
    }
    if (!captchaShell) return;
    if (message) {
      captchaShell.setAttribute("aria-invalid", "true");
    } else {
      captchaShell.removeAttribute("aria-invalid");
    }
  }

  function setCaptchaDisabled(disabled) {
    if (captchaShell) {
      captchaShell.classList.toggle("is-disabled", Boolean(disabled));
    }
    if (captchaInput) {
      captchaInput.disabled = Boolean(disabled);
    }
    if (captchaRefreshBtn) {
      captchaRefreshBtn.disabled = Boolean(disabled);
    }
  }

  function setCaptchaStatusUI({ visible = true, message = "", isError = false, showRetry = false }) {
    if (!captchaStatus) return;
    captchaStatus.hidden = !visible;
    captchaStatus.classList.toggle("is-error", Boolean(isError));
    if (captchaStatusText && message) {
      captchaStatusText.textContent = message;
    }
    if (captchaRetryBtn) {
      captchaRetryBtn.hidden = !showRetry;
    }
  }

  async function loadLocalCaptcha({ clearInput = true } = {}) {
    if (!captchaField || !captchaImage) return;
    if (isLoadingCaptcha) return;
    isLoadingCaptcha = true;

    captchaId = "";
    if (clearInput && captchaInput) {
      captchaInput.value = "";
    }
    captchaImage.hidden = true;
    setCaptchaStatusUI({
      visible: true,
      message: "Memuat kode verifikasi...",
      isError: false,
      showRetry: false
    });

    try {
      const res = await fetch("/api/captcha", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });
      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || !contentType.includes("application/json")) {
        throw new Error("Server lokal tidak merespons CAPTCHA.");
      }
      const data = await res.json();
      if (!data.ok) {
        throw new Error(data.message || "Gagal memuat kode verifikasi.");
      }

      if (data.enabled === false) {
        captchaEnabled = false;
        captchaField.hidden = true;
        setCaptchaError("");
        return;
      }

      captchaEnabled = true;
      captchaField.hidden = false;
      captchaId = String(data.captchaId || "");
      captchaImage.src = String(data.svgDataUrl || "");
      captchaImage.hidden = false;
      setCaptchaStatusUI({ visible: false });
    } catch (err) {
      captchaImage.hidden = true;
      setCaptchaStatusUI({
        visible: true,
        message:
          (err && err.message) ||
          "Gagal memuat kode verifikasi lokal. Pastikan server berjalan via 'npm start'.",
        isError: true,
        showRetry: true
      });
    } finally {
      isLoadingCaptcha = false;
    }
  }

  function mountCaptchaIntoActiveForm() {
    if (!captchaField) return;
    if (authMode === "signup" && signupForm && signupSubmitBtn) {
      signupForm.insertBefore(captchaField, signupSubmitBtn);
    } else if (form && submitBtn) {
      form.insertBefore(captchaField, submitBtn);
    }
  }

  function getSelectedRole() {
    const checked = roleRadios.find((radio) => radio.checked);
    return checked ? checked.value : "";
  }

  function getSelectedSignupRole() {
    const checked = signupRoleRadios.find((radio) => radio.checked);
    return checked ? checked.value : "";
  }

  function getRoleBadge(roleKey) {
    if (!roleKey) return "";
    return (
      (window.PortalData &&
        window.PortalData.ROLE_META &&
        window.PortalData.ROLE_META[roleKey] &&
        window.PortalData.ROLE_META[roleKey].badge) ||
      roleKey
    );
  }

  function getIdleSubmitLabel() {
    const selected = getSelectedRole();
    if (!selected) return "Masuk";
    return `Masuk sebagai ${getRoleBadge(selected)}`;
  }

  function getIdleSignupSubmitLabel() {
    const selected = getSelectedSignupRole();
    if (!selected) return "Daftar Akun";
    return `Daftar di ${getRoleBadge(selected)}`;
  }

  function syncLoginUsernameVisibility() {
    if (!loginUsernameField) return;
    const selected = getSelectedRole();
    // Admin stays exactly like before (password only, no username field)
    const isAdmin = selected === "admin";
    loginUsernameField.hidden = isAdmin;
    if (isAdmin) {
      setFieldError(loginUsernameInput, loginUsernameError, "");
    }
  }

  function syncRoleSelection() {
    roleCards.forEach((card) => {
      const radio = card.querySelector('input[name="role"]');
      card.classList.toggle("is-selected", Boolean(radio && radio.checked));
    });
    syncLoginUsernameVisibility();
    if (!isSubmitting && !isLockedOut) {
      btnText.textContent = getIdleSubmitLabel();
    }
  }

  function applySignupQuotasUI() {
    if (!signupForm) return;
    signupRoleCards.forEach((card) => {
      const radio = card.querySelector('input[name="signup_role"]');
      const quotaEl = card.querySelector("[data-signup-quota]");
      if (!radio) return;
      const roleKey = radio.value;
      const info = signupQuotasMap.get(roleKey);
      if (!info) return;

      const unavailable = info.isFull || !info.roleActive;
      radio.disabled = unavailable;
      card.classList.toggle("is-quota-full", unavailable);

      if (unavailable && radio.checked) {
        radio.checked = false;
      }

      if (quotaEl) {
        if (!info.roleActive) {
          quotaEl.textContent = "Divisi nonaktif";
        } else if (info.limit !== null) {
          quotaEl.textContent = info.isFull
            ? `Penuh (${info.count}/${info.limit})`
            : `${info.count}/${info.limit} akun`;
        } else {
          quotaEl.textContent = `${info.count} akun terdaftar`;
        }
      }
    });
    syncSignupRoleSelection();
  }

  async function loadSignupQuotas() {
    if (!window.PortalData || typeof window.PortalData.fetchSignupQuotas !== "function") {
      return;
    }
    const list = await window.PortalData.fetchSignupQuotas();
    if (!Array.isArray(list) || list.length === 0) return;
    signupQuotasMap.clear();
    list.forEach((item) => {
      signupQuotasMap.set(item.role, item);
    });
    applySignupQuotasUI();
  }

  function syncSignupRoleSelection() {
    signupRoleCards.forEach((card) => {
      const radio = card.querySelector('input[name="signup_role"]');
      card.classList.toggle("is-selected", Boolean(radio && radio.checked));
    });
    if (!isSigningUp && signupBtnText) {
      signupBtnText.textContent = getIdleSignupSubmitLabel();
    }
  }

  function setAuthMode(mode, { keepBanner = false, prefillRole = "", prefillUsername = "" } = {}) {
    const nextMode = mode === "signup" && signupForm ? "signup" : "login";
    authMode = nextMode;

    if (tabModeLogin) {
      tabModeLogin.classList.toggle("is-active", authMode === "login");
      tabModeLogin.setAttribute("aria-selected", authMode === "login" ? "true" : "false");
    }
    if (tabModeSignup) {
      tabModeSignup.classList.toggle("is-active", authMode === "signup");
      tabModeSignup.setAttribute("aria-selected", authMode === "signup" ? "true" : "false");
    }
    if (loginTitle) {
      loginTitle.textContent = authMode === "signup" ? "Daftar Akun" : "Masuk";
    }

    const hasSession = Boolean(getActiveSession());
    form.hidden = hasSession || authMode !== "login";
    if (signupForm) {
      signupForm.hidden = hasSession || authMode !== "signup";
    }

    mountCaptchaIntoActiveForm();
    setCaptchaError("");
    setRoleError("", roleGrid, roleError);
    setRoleError("", signupRoleGrid, signupRoleError);
    setFieldError(loginUsernameInput, loginUsernameError, "");
    setFieldError(passwordInput, passwordError, "");
    setFieldError(signupUsernameInput, signupUsernameError, "");
    setFieldError(signupPasswordInput, signupPasswordError, "");
    setFieldError(signupPasswordConfirmInput, signupPasswordConfirmError, "");
    setPasswordInputVisibility(signupPasswordInput, toggleSignupPasswordBtn, false);
    setPasswordInputVisibility(
      signupPasswordConfirmInput,
      toggleSignupPasswordConfirmBtn,
      false,
      "Tampilkan konfirmasi kata sandi",
      "Sembunyikan konfirmasi kata sandi"
    );

    if (!keepBanner) {
      hideBanner({ force: true });
    }

    if (authMode === "signup") {
      setCaptchaDisabled(false);
      if (prefillRole && prefillRole !== "admin") {
        signupRoleRadios.forEach((r) => {
          r.checked = !r.disabled && r.value === prefillRole;
        });
      }
      if (prefillUsername && signupUsernameInput) {
        signupUsernameInput.value = prefillUsername;
      }
      syncSignupRoleSelection();
      loadSignupQuotas();
      if (captchaEnabled && !hasSession) {
        loadLocalCaptcha({ clearInput: true });
      }
      if (signupUsernameInput && !hasSession) {
        requestAnimationFrame(() => signupUsernameInput.focus({ preventScroll: true }));
      }
    } else {
      if (prefillRole) {
        roleRadios.forEach((r) => {
          r.checked = r.value === prefillRole;
        });
      }
      if (prefillUsername && loginUsernameInput && prefillRole !== "admin") {
        loginUsernameInput.value = prefillUsername;
      }
      syncRoleSelection();
      const guard = syncLoginGuardUI();
      if (!guard || !guard.isLocked) {
        setCaptchaDisabled(false);
      }
      if (captchaEnabled && !hasSession) {
        loadLocalCaptcha({ clearInput: true });
      }
    }
  }

  function validateRole(value) {
    if (!value) return "Silakan pilih peran terlebih dahulu.";
    return "";
  }

  function validateUsername(value) {
    if (window.PortalData && typeof window.PortalData.validateUsername === "function") {
      const check = window.PortalData.validateUsername(value);
      return check.ok ? "" : check.message;
    }
    const clean = String(value || "").trim();
    if (!clean) return "Nama (username) wajib diisi.";
    if (clean.length < 2) return "Nama (username) minimal 2 karakter.";
    return "";
  }

  function validatePassword(value) {
    if (!value) return "Kata sandi wajib diisi.";
    return "";
  }

  function validateSignupPassword(value) {
    if (window.PortalData && typeof window.PortalData.validateAccountPassword === "function") {
      const check = window.PortalData.validateAccountPassword(value);
      return check.ok ? "" : check.message;
    }
    if (!value || !String(value).trim()) return "Kata sandi wajib diisi.";
    if (String(value).length < 4) return "Kata sandi minimal 4 karakter.";
    if (String(value).length > 64) return "Kata sandi maksimal 64 karakter.";
    return "";
  }

  function validateSignupPasswordConfirm(passwordVal, confirmVal) {
    if (!confirmVal) return "Ulangi kata sandi untuk konfirmasi.";
    if (passwordVal !== confirmVal) return "Konfirmasi kata sandi tidak cocok.";
    return "";
  }

  function stopLockoutTicker() {
    if (lockoutTimerId) {
      clearInterval(lockoutTimerId);
      lockoutTimerId = null;
    }
  }

  function renderLockoutCountdown(guardStatus) {
    const countdown = formatCountdown(guardStatus.remainingMs);
    btnText.textContent = `Terkunci (${countdown})`;
    if (authMode === "login") {
      showBanner(
        "",
        "error",
        `Terlalu banyak percobaan gagal. Input kata sandi dikunci sementara selama <span class="lockout-timer">${countdown}</span>.`
      );
    }
  }

  function applyLockoutUI(guardStatus) {
    const wasLocked = isLockedOut;
    isLockedOut = true;

    if (!wasLocked) {
      passwordInput.value = "";
      if (captchaInput && authMode === "login") captchaInput.value = "";
      setPasswordVisibility(false);
      setFieldError(passwordInput, passwordError, "");
      setCaptchaError("");
    }

    passwordInput.disabled = true;
    togglePasswordBtn.disabled = true;
    submitBtn.disabled = true;
    if (authMode === "login") {
      setCaptchaDisabled(true);
    }
    submitBtn.classList.add("is-locked");
    btnSpinner.hidden = true;

    renderLockoutCountdown(guardStatus);

    if (!lockoutTimerId) {
      lockoutTimerId = setInterval(() => {
        syncLoginGuardUI({ notifyOnUnlock: true });
      }, 250);
    }
  }

  function releaseLockoutUI({ notifyUnlocked = false } = {}) {
    stopLockoutTicker();
    isLockedOut = false;

    if (!isSubmitting) {
      passwordInput.disabled = false;
      togglePasswordBtn.disabled = false;
      submitBtn.disabled = false;
      setCaptchaDisabled(false);
      submitBtn.classList.remove("is-locked");
      btnText.textContent = getIdleSubmitLabel();
    }

    if (notifyUnlocked && authMode === "login") {
      showBanner("Kunci sementara berakhir. Silakan masukkan kata sandi kembali.", "info");
      if (captchaEnabled) {
        loadLocalCaptcha({ clearInput: true });
      }
      if (forgotModal && forgotModal.hidden) {
        passwordInput.focus();
      }
    } else if (authMode === "login") {
      hideBanner({ force: true });
    }
  }

  function syncLoginGuardUI({ notifyOnUnlock = false } = {}) {
    if (!window.PortalData || typeof window.PortalData.getLoginGuardStatus !== "function") {
      return null;
    }
    const guard = window.PortalData.getLoginGuardStatus();
    if (guard.isLocked) {
      applyLockoutUI(guard);
    } else if (isLockedOut) {
      releaseLockoutUI({ notifyUnlocked: notifyOnUnlock });
    }
    return guard;
  }

  function getActiveSession() {
    if (!window.PortalData || typeof window.PortalData.getSession !== "function") {
      return null;
    }
    const existing = window.PortalData.getSession();
    return existing && existing.role ? existing : null;
  }

  function syncActiveSessionUI() {
    const existing = getActiveSession();
    if (existing) {
      const normalizedRole = window.PortalData.normalizeRoleKey
        ? window.PortalData.normalizeRoleKey(existing.role)
        : existing.role;
      const roleLabel = getRoleBadge(normalizedRole) || existing.name || normalizedRole;
      const displayLabel =
        normalizedRole !== "admin" && existing.username
          ? `${existing.username} (${roleLabel})`
          : roleLabel;

      if (activeSessionCaptionEl) {
        activeSessionCaptionEl.textContent = existing.remember
          ? "Sesi aktif · Tetap masuk di perangkat ini"
          : "Sesi aktif";
      }
      if (activeSessionRoleEl) {
        activeSessionRoleEl.textContent = displayLabel;
      }
      if (activeSessionPanel) {
        activeSessionPanel.hidden = false;
      }
      if (authModeTabs) {
        authModeTabs.hidden = true;
      }
      if (loginTitle) {
        loginTitle.textContent = "Masuk";
      }
      form.hidden = true;
      if (signupForm) signupForm.hidden = true;
      hideBanner({ force: true });
      return true;
    }

    if (activeSessionPanel) {
      activeSessionPanel.hidden = true;
    }
    if (authModeTabs) {
      authModeTabs.hidden = false;
    }
    form.hidden = authMode !== "login";
    if (signupForm) {
      signupForm.hidden = authMode !== "signup";
    }
    mountCaptchaIntoActiveForm();
    if (captchaEnabled && !captchaId && !isLoadingCaptcha) {
      loadLocalCaptcha({ clearInput: false });
    }
    return false;
  }

  function initNoticeFromQuery() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("logout") === "1") {
      showBanner("Anda telah keluar dari sistem.");
      return;
    }
    if (params.get("auth") === "inactive") {
      showBanner("Akses untuk akun atau peran ini telah dinonaktifkan oleh Administrator.", "error");
      return;
    }
    if (params.get("auth") === "required") {
      showBanner("Silakan masuk terlebih dahulu untuk mengakses halaman pengaduan.");
    }
  }

  // Mode switch events
  if (tabModeLogin) {
    tabModeLogin.addEventListener("click", () => {
      if (authMode !== "login") setAuthMode("login");
    });
  }
  if (tabModeSignup) {
    tabModeSignup.addEventListener("click", () => {
      if (authMode !== "signup") {
        const curRole = getSelectedRole();
        setAuthMode("signup", {
          prefillRole: curRole && curRole !== "admin" ? curRole : "",
          prefillUsername: loginUsernameInput ? loginUsernameInput.value.trim() : ""
        });
      }
    });
  }
  if (btnGoSignup) {
    btnGoSignup.addEventListener("click", () => {
      const curRole = getSelectedRole();
      setAuthMode("signup", {
        prefillRole: curRole && curRole !== "admin" ? curRole : "",
        prefillUsername: loginUsernameInput ? loginUsernameInput.value.trim() : ""
      });
    });
  }
  if (btnGoLogin) {
    btnGoLogin.addEventListener("click", () => {
      setAuthMode("login");
    });
  }

  // Inline banner button delegation (e.g. "Daftar sekarang" when user not found)
  if (statusBanner) {
    statusBanner.addEventListener("click", (event) => {
      const actionBtn = event.target.closest("[data-banner-action]");
      if (!actionBtn) return;
      const action = actionBtn.dataset.bannerAction;
      if (action === "go-signup") {
        setAuthMode("signup", {
          prefillRole: actionBtn.dataset.role || "",
          prefillUsername: actionBtn.dataset.username || ""
        });
      } else if (action === "go-login") {
        setAuthMode("login", {
          prefillRole: actionBtn.dataset.role || "",
          prefillUsername: actionBtn.dataset.username || ""
        });
      }
    });
  }

  togglePasswordBtn.addEventListener("click", () => {
    if (passwordInput.disabled) return;
    setPasswordVisibility(passwordInput.type === "password");
  });

  if (toggleSignupPasswordBtn && signupPasswordInput) {
    toggleSignupPasswordBtn.addEventListener("click", () => {
      if (signupPasswordInput.disabled) return;
      setPasswordInputVisibility(
        signupPasswordInput,
        toggleSignupPasswordBtn,
        signupPasswordInput.type === "password"
      );
    });
  }

  if (toggleSignupPasswordConfirmBtn && signupPasswordConfirmInput) {
    toggleSignupPasswordConfirmBtn.addEventListener("click", () => {
      if (signupPasswordConfirmInput.disabled) return;
      setPasswordInputVisibility(
        signupPasswordConfirmInput,
        toggleSignupPasswordConfirmBtn,
        signupPasswordConfirmInput.type === "password",
        "Tampilkan konfirmasi kata sandi",
        "Sembunyikan konfirmasi kata sandi"
      );
    });
  }

  roleRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      syncRoleSelection();
      if (roleError.textContent) {
        setRoleError(validateRole(getSelectedRole()), roleGrid, roleError);
      }
      hideBanner();
    });
  });

  roleCards.forEach((card) => {
    card.addEventListener("click", (event) => {
      if (event.target.tagName === "INPUT" || event.detail === 0) return;
      requestAnimationFrame(() => {
        const selected = getSelectedRole();
        if (selected === "admin") {
          if (!passwordInput.disabled && !passwordInput.value) {
            passwordInput.focus({ preventScroll: true });
          }
        } else if (loginUsernameInput && !loginUsernameInput.value) {
          loginUsernameInput.focus({ preventScroll: true });
        } else if (!passwordInput.disabled && !passwordInput.value) {
          passwordInput.focus({ preventScroll: true });
        }
      });
    });
  });

  if (loginUsernameInput) {
    loginUsernameInput.addEventListener("input", () => {
      if (loginUsernameError && loginUsernameError.textContent) {
        setFieldError(loginUsernameInput, loginUsernameError, validateUsername(loginUsernameInput.value));
      }
      hideBanner();
    });
  }

  passwordInput.addEventListener("input", () => {
    if (passwordError.textContent) {
      setFieldError(passwordInput, passwordError, validatePassword(passwordInput.value));
    }
    hideBanner();
  });

  signupRoleRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      syncSignupRoleSelection();
      if (signupRoleError && signupRoleError.textContent) {
        setRoleError("", signupRoleGrid, signupRoleError);
      }
      hideBanner();
    });
  });

  signupRoleCards.forEach((card) => {
    card.addEventListener("click", (event) => {
      const radio = card.querySelector('input[name="signup_role"]');
      if (radio && radio.disabled) {
        const info = signupQuotasMap.get(radio.value);
        if (info && !info.roleActive) {
          setRoleError(
            `Pendaftaran untuk divisi ${getRoleBadge(radio.value)} sedang dinonaktifkan oleh Administrator.`,
            signupRoleGrid,
            signupRoleError
          );
        } else if (info && info.isFull) {
          setRoleError(
            `Kuota akun untuk divisi ${getRoleBadge(radio.value)} sudah penuh (maksimal ${info.limit} akun).`,
            signupRoleGrid,
            signupRoleError
          );
        }
        return;
      }
      if (event.target.tagName === "INPUT" || event.detail === 0) return;
      if (signupUsernameInput && !signupUsernameInput.value) {
        requestAnimationFrame(() => signupUsernameInput.focus({ preventScroll: true }));
      }
    });
  });

  if (signupUsernameInput) {
    signupUsernameInput.addEventListener("input", () => {
      if (signupUsernameError && signupUsernameError.textContent) {
        setFieldError(signupUsernameInput, signupUsernameError, validateUsername(signupUsernameInput.value));
      }
      hideBanner();
    });
  }

  if (signupPasswordInput) {
    signupPasswordInput.addEventListener("input", () => {
      if (signupPasswordError && signupPasswordError.textContent) {
        setFieldError(
          signupPasswordInput,
          signupPasswordError,
          validateSignupPassword(signupPasswordInput.value)
        );
      }
      if (
        signupPasswordConfirmInput &&
        signupPasswordConfirmError &&
        signupPasswordConfirmError.textContent
      ) {
        setFieldError(
          signupPasswordConfirmInput,
          signupPasswordConfirmError,
          validateSignupPasswordConfirm(
            signupPasswordInput.value,
            signupPasswordConfirmInput.value
          )
        );
      }
      hideBanner();
    });
  }

  if (signupPasswordConfirmInput) {
    signupPasswordConfirmInput.addEventListener("input", () => {
      if (signupPasswordConfirmError && signupPasswordConfirmError.textContent) {
        setFieldError(
          signupPasswordConfirmInput,
          signupPasswordConfirmError,
          validateSignupPasswordConfirm(
            signupPasswordInput ? signupPasswordInput.value : "",
            signupPasswordConfirmInput.value
          )
        );
      }
      hideBanner();
    });
  }

  if (captchaInput) {
    captchaInput.addEventListener("input", () => {
      const cleaned = captchaInput.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6);
      if (captchaInput.value !== cleaned) {
        captchaInput.value = cleaned;
      }
      if (captchaError && captchaError.textContent) {
        setCaptchaError("");
      }
      hideBanner();
    });
  }

  if (captchaRefreshBtn) {
    captchaRefreshBtn.addEventListener("click", () => {
      if ((authMode === "login" && isLockedOut) || isSubmitting || isSigningUp) return;
      setCaptchaError("");
      loadLocalCaptcha({ clearInput: true }).then(() => {
        if (captchaInput && !captchaInput.disabled) captchaInput.focus();
      });
    });
  }

  if (captchaRetryBtn) {
    captchaRetryBtn.addEventListener("click", () => {
      setCaptchaError("");
      loadLocalCaptcha({ clearInput: true });
    });
  }

  // ==========================================================================
  // Login Submit Handler
  // ==========================================================================
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (syncActiveSessionUI()) return;

    const guardBefore = syncLoginGuardUI();
    if (guardBefore && guardBefore.isLocked) {
      return;
    }

    hideBanner();

    const selectedRole = getSelectedRole();
    const isAdmin = selectedRole === "admin";
    const usernameValue = isAdmin || !loginUsernameInput ? "" : loginUsernameInput.value.trim();
    const passwordValue = passwordInput.value;
    const captchaAnswer = captchaInput ? captchaInput.value.trim().toUpperCase() : "";

    const rMsg = validateRole(selectedRole);
    const uMsg = isAdmin ? "" : validateUsername(usernameValue);
    const pMsg = validatePassword(passwordValue);
    let cMsg = "";
    if (captchaEnabled) {
      if (!captchaId) {
        cMsg = "Kode verifikasi belum siap. Klik Ganti kode untuk memuat ulang.";
      } else if (!captchaAnswer) {
        cMsg = "Masukkan kode verifikasi keamanan terlebih dahulu.";
      }
    }

    setRoleError(rMsg, roleGrid, roleError);
    setFieldError(loginUsernameInput, loginUsernameError, uMsg);
    setFieldError(passwordInput, passwordError, pMsg);
    setCaptchaError(cMsg);

    if (rMsg) {
      if (roleRadios[0]) roleRadios[0].focus();
      return;
    }
    if (uMsg) {
      if (loginUsernameInput) loginUsernameInput.focus();
      return;
    }
    if (pMsg) {
      passwordInput.focus();
      return;
    }
    if (cMsg) {
      if (captchaInput && !captchaInput.disabled) captchaInput.focus();
      return;
    }

    const remember = Boolean(rememberInput && rememberInput.checked);
    const verifyDelayMs = guardBefore ? Math.min(guardBefore.nextDelayMs, 450) : 160;

    isSubmitting = true;
    if (loginUsernameInput) loginUsernameInput.disabled = true;
    passwordInput.disabled = true;
    togglePasswordBtn.disabled = true;
    submitBtn.disabled = true;
    setCaptchaDisabled(true);
    btnText.textContent = "Memverifikasi...";
    btnSpinner.hidden = false;

    try {
      const startedAt = Date.now();
      const result =
        window.PortalData && typeof window.PortalData.attemptLogin === "function"
          ? await window.PortalData.attemptLogin(selectedRole, passwordValue, {
              remember,
              username: usernameValue,
              captchaId,
              captchaAnswer
            })
          : {
              ok: false,
              reason: "network_error",
              message: "Layanan autentikasi belum siap.",
              account: null,
              guard: null
            };

      const elapsed = Date.now() - startedAt;
      if (elapsed < verifyDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, verifyDelayMs - elapsed));
      }

      if (!result.ok) {
        isSubmitting = false;
        btnSpinner.hidden = true;

        if (result.reason === "locked" && result.guard) {
          if (loginUsernameInput) loginUsernameInput.disabled = false;
          applyLockoutUI(result.guard);
          return;
        }

        if (loginUsernameInput) loginUsernameInput.disabled = false;
        passwordInput.disabled = false;
        togglePasswordBtn.disabled = false;
        submitBtn.disabled = false;
        setCaptchaDisabled(false);
        btnText.textContent = getIdleSubmitLabel();

        if (captchaEnabled) {
          await loadLocalCaptcha({ clearInput: true });
        }

        if (
          result.reason === "captcha_required" ||
          result.reason === "captcha_failed" ||
          result.reason === "captcha_expired"
        ) {
          setCaptchaError(result.message || "Kode verifikasi tidak sesuai. Silakan coba lagi.");
          if (captchaInput) captchaInput.focus();
          return;
        }

        if (result.reason === "username_required") {
          setFieldError(loginUsernameInput, loginUsernameError, result.message || "Nama wajib diisi.");
          if (loginUsernameInput) loginUsernameInput.focus();
          return;
        }

        if (result.reason === "wrong_division") {
          const msg =
            result.message || `Akun "${usernameValue}" terdaftar pada divisi lain.`;
          const regRole = result.registeredRole || "";
          const regLabel = result.registeredRoleLabel || getRoleBadge(regRole);
          if (regRole) {
            showBanner(
              "",
              "error",
              `${escapeHtml(msg)} <button type="button" class="link-inline-btn" data-banner-action="go-login" data-role="${escapeHtml(regRole)}" data-username="${escapeHtml(usernameValue)}">Pilih ${escapeHtml(regLabel)}</button>`
            );
          } else {
            showBanner(msg, "error");
          }
          return;
        }

        if (result.reason === "user_not_found") {
          const msg = result.message || `Nama "${usernameValue}" belum terdaftar pada divisi ini.`;
          showBanner(
            "",
            "error",
            `${escapeHtml(msg)} <button type="button" class="link-inline-btn" data-banner-action="go-signup" data-role="${escapeHtml(selectedRole)}" data-username="${escapeHtml(usernameValue)}">Daftar sekarang</button>`
          );
          if (loginUsernameInput) loginUsernameInput.focus();
          return;
        }

        if (result.reason === "account_inactive") {
          showBanner(
            result.message || "Akun Anda sedang dinonaktifkan oleh Administrator.",
            "error"
          );
          return;
        }

        if (result.reason === "role_inactive") {
          showBanner("Akses untuk peran ini sedang dinonaktifkan oleh Administrator.", "error");
          return;
        }

        if (
          result.reason === "network_error" ||
          result.reason === "rate_limited" ||
          result.reason === "server_config_error" ||
          result.reason === "api_unavailable"
        ) {
          showBanner(
            result.message || "Gagal terhubung ke server autentikasi lokal. Silakan coba lagi.",
            "error"
          );
          return;
        }

        const remaining = result.guard ? result.guard.remainingAttempts : null;
        if (typeof remaining === "number" && remaining > 0) {
          const suffix =
            remaining <= 2
              ? `Sisa ${remaining} percobaan sebelum akses dikunci sementara.`
              : `Sisa ${remaining} percobaan.`;
          showBanner(`Kata sandi tidak sesuai. ${suffix}`, "error");
        } else {
          showBanner("Kata sandi tidak sesuai.", "error");
        }

        passwordInput.focus();
        passwordInput.select();
        return;
      }

      const account = result.account;
      const roleBadge = getRoleBadge(account.role);
      const welcomeLabel =
        account.role !== "admin" && account.username
          ? `${account.username} (${roleBadge})`
          : roleBadge;
      showBanner(`Berhasil masuk sebagai ${welcomeLabel}. Mengalihkan...`, "success");
      if (
        window.PortalDeviceTracker &&
        typeof window.PortalDeviceTracker.markNavigatingInternal === "function"
      ) {
        window.PortalDeviceTracker.markNavigatingInternal();
      }

      setTimeout(() => {
        window.location.href = "pengaduan.html";
      }, 220);
    } catch (_) {
      isSubmitting = false;
      btnSpinner.hidden = true;
      if (loginUsernameInput) loginUsernameInput.disabled = false;
      passwordInput.disabled = false;
      togglePasswordBtn.disabled = false;
      submitBtn.disabled = false;
      setCaptchaDisabled(false);
      btnText.textContent = getIdleSubmitLabel();
      if (captchaEnabled) {
        loadLocalCaptcha({ clearInput: true });
      }
      showBanner("Terjadi kendala koneksi ke server autentikasi lokal. Silakan coba lagi.", "error");
    }
  });

  // ==========================================================================
  // Sign Up Submit Handler (Division + Name + Personal Password)
  // ==========================================================================
  if (signupForm) {
    signupForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (isSigningUp) return;
      if (syncActiveSessionUI()) return;

      hideBanner({ force: true });

      const selectedRole = getSelectedSignupRole();
      const quotaInfo = selectedRole ? signupQuotasMap.get(selectedRole) : null;
      const usernameValue = signupUsernameInput ? signupUsernameInput.value.trim() : "";
      const signupPassVal = signupPasswordInput ? signupPasswordInput.value : "";
      const signupPassConfirmVal = signupPasswordConfirmInput
        ? signupPasswordConfirmInput.value
        : "";
      const captchaAnswer = captchaInput ? captchaInput.value.trim().toUpperCase() : "";

      let rMsg = selectedRole ? "" : "Silakan pilih divisi/peran terlebih dahulu.";
      if (!rMsg && quotaInfo && quotaInfo.isFull) {
        rMsg = `Kuota akun untuk divisi ${getRoleBadge(selectedRole)} sudah penuh (maksimal ${quotaInfo.limit} akun).`;
      }
      const uMsg = validateUsername(usernameValue);
      const pMsg = validateSignupPassword(signupPassVal);
      const pcMsg = pMsg ? "" : validateSignupPasswordConfirm(signupPassVal, signupPassConfirmVal);
      let cMsg = "";
      if (captchaEnabled) {
        if (!captchaId) {
          cMsg = "Kode verifikasi belum siap. Klik Ganti kode untuk memuat ulang.";
        } else if (!captchaAnswer) {
          cMsg = "Masukkan kode verifikasi keamanan terlebih dahulu.";
        }
      }

      setRoleError(rMsg, signupRoleGrid, signupRoleError);
      setFieldError(signupUsernameInput, signupUsernameError, uMsg);
      setFieldError(signupPasswordInput, signupPasswordError, pMsg);
      setFieldError(signupPasswordConfirmInput, signupPasswordConfirmError, pcMsg);
      setCaptchaError(cMsg);

      if (rMsg) {
        if (signupRoleRadios[0]) signupRoleRadios[0].focus();
        return;
      }
      if (uMsg) {
        if (signupUsernameInput) signupUsernameInput.focus();
        return;
      }
      if (pMsg) {
        if (signupPasswordInput) signupPasswordInput.focus();
        return;
      }
      if (pcMsg) {
        if (signupPasswordConfirmInput) signupPasswordConfirmInput.focus();
        return;
      }
      if (cMsg) {
        if (captchaInput && !captchaInput.disabled) captchaInput.focus();
        return;
      }

      isSigningUp = true;
      if (signupUsernameInput) signupUsernameInput.disabled = true;
      if (signupPasswordInput) signupPasswordInput.disabled = true;
      if (signupPasswordConfirmInput) signupPasswordConfirmInput.disabled = true;
      if (toggleSignupPasswordBtn) toggleSignupPasswordBtn.disabled = true;
      if (toggleSignupPasswordConfirmBtn) toggleSignupPasswordConfirmBtn.disabled = true;
      if (signupSubmitBtn) signupSubmitBtn.disabled = true;
      setCaptchaDisabled(true);
      if (signupBtnText) signupBtnText.textContent = "Mendaftarkan...";
      if (signupBtnSpinner) signupBtnSpinner.hidden = false;

      try {
        const result =
          window.PortalData && typeof window.PortalData.attemptSignup === "function"
            ? await window.PortalData.attemptSignup(selectedRole, usernameValue, {
                password: signupPassVal,
                captchaId,
                captchaAnswer
              })
            : { ok: false, reason: "network_error", message: "Layanan pendaftaran belum siap." };

        isSigningUp = false;
        if (signupUsernameInput) signupUsernameInput.disabled = false;
        if (signupPasswordInput) signupPasswordInput.disabled = false;
        if (signupPasswordConfirmInput) signupPasswordConfirmInput.disabled = false;
        if (toggleSignupPasswordBtn) toggleSignupPasswordBtn.disabled = false;
        if (toggleSignupPasswordConfirmBtn) toggleSignupPasswordConfirmBtn.disabled = false;
        if (signupSubmitBtn) signupSubmitBtn.disabled = false;
        setCaptchaDisabled(false);
        if (signupBtnSpinner) signupBtnSpinner.hidden = true;
        if (signupBtnText) signupBtnText.textContent = getIdleSignupSubmitLabel();

        if (!result.ok) {
          if (captchaEnabled) {
            await loadLocalCaptcha({ clearInput: true });
          }

          if (
            result.reason === "captcha_required" ||
            result.reason === "captcha_failed" ||
            result.reason === "captcha_expired"
          ) {
            setCaptchaError(result.message || "Kode verifikasi tidak sesuai. Silakan coba lagi.");
            if (captchaInput) captchaInput.focus();
            return;
          }

          if (result.reason === "invalid_username") {
            setFieldError(signupUsernameInput, signupUsernameError, result.message || "Nama tidak valid.");
            if (signupUsernameInput) signupUsernameInput.focus();
            return;
          }

          if (result.reason === "invalid_password") {
            setFieldError(
              signupPasswordInput,
              signupPasswordError,
              result.message || "Kata sandi tidak valid."
            );
            if (signupPasswordInput) signupPasswordInput.focus();
            return;
          }

          if (result.reason === "username_exists") {
            const msg = result.message || `Nama "${usernameValue}" sudah terdaftar.`;
            const targetLoginRole = result.existingRole || selectedRole;
            const isSameDiv = targetLoginRole === selectedRole;
            const btnLabel = isSameDiv
              ? "Masuk sekarang"
              : `Masuk di ${result.existingRoleLabel || getRoleBadge(targetLoginRole)}`;
            showBanner(
              "",
              "error",
              `${escapeHtml(msg)} <button type="button" class="link-inline-btn" data-banner-action="go-login" data-role="${escapeHtml(targetLoginRole)}" data-username="${escapeHtml(usernameValue)}">${escapeHtml(btnLabel)}</button>`
            );
            return;
          }

          if (result.reason === "role_limit_reached") {
            loadSignupQuotas();
            showBanner(
              result.message || `Kuota akun untuk divisi ${getRoleBadge(selectedRole)} sudah penuh.`,
              "error"
            );
            return;
          }

          showBanner(result.message || "Gagal mendaftarkan akun. Silakan coba lagi.", "error");
          return;
        }

        const registeredName = (result.user && result.user.username) || usernameValue;
        const roleLabel = result.roleLabel || getRoleBadge(selectedRole);
        loadSignupQuotas();

        if (signupUsernameInput) signupUsernameInput.value = "";
        if (signupPasswordInput) signupPasswordInput.value = "";
        if (signupPasswordConfirmInput) signupPasswordConfirmInput.value = "";
        setAuthMode("login", {
          keepBanner: true,
          prefillRole: selectedRole,
          prefillUsername: registeredName
        });
        showBanner(
          `Akun "${registeredName}" pada divisi ${roleLabel} berhasil didaftarkan. Masuk menggunakan kata sandi yang baru saja Anda buat.`,
          "success"
        );
        if (!passwordInput.disabled) {
          requestAnimationFrame(() => passwordInput.focus({ preventScroll: true }));
        }
      } catch (_) {
        isSigningUp = false;
        if (signupUsernameInput) signupUsernameInput.disabled = false;
        if (signupPasswordInput) signupPasswordInput.disabled = false;
        if (signupPasswordConfirmInput) signupPasswordConfirmInput.disabled = false;
        if (toggleSignupPasswordBtn) toggleSignupPasswordBtn.disabled = false;
        if (toggleSignupPasswordConfirmBtn) toggleSignupPasswordConfirmBtn.disabled = false;
        if (signupSubmitBtn) signupSubmitBtn.disabled = false;
        setCaptchaDisabled(false);
        if (signupBtnSpinner) signupBtnSpinner.hidden = true;
        if (signupBtnText) signupBtnText.textContent = getIdleSignupSubmitLabel();
        if (captchaEnabled) {
          loadLocalCaptcha({ clearInput: true });
        }
        showBanner("Terjadi kendala koneksi ke server lokal. Silakan coba lagi.", "error");
      }
    });
  }

  // Forgot account modal (merged Lupa Username + Lupa Kata Sandi -> email Admin)
  const forgotLink = document.getElementById("forgot-link");
  const forgotModal = document.getElementById("forgot-modal");
  const forgotModalClose = document.getElementById("forgot-modal-close");
  const forgotModalDismiss = document.getElementById("forgot-modal-dismiss");
  const forgotAccountForm = document.getElementById("forgot-account-form");
  const inpForgotName = document.getElementById("inp-forgot-name");
  const forgotNameError = document.getElementById("forgot-name-error");
  const forgotModalStatus = document.getElementById("forgot-modal-status");
  const btnSubmitForgotAccount = document.getElementById("btn-submit-forgot-account");
  const forgotSubmitText = btnSubmitForgotAccount
    ? btnSubmitForgotAccount.querySelector(".btn-text")
    : null;
  const forgotSubmitSpinner = btnSubmitForgotAccount
    ? btnSubmitForgotAccount.querySelector(".btn-spinner")
    : null;

  function setForgotModalStatus(message, variant = "info") {
    if (!forgotModalStatus) return;
    if (!message) {
      forgotModalStatus.hidden = true;
      forgotModalStatus.textContent = "";
      forgotModalStatus.classList.remove("is-success", "is-error");
      return;
    }
    forgotModalStatus.textContent = message;
    forgotModalStatus.classList.toggle("is-success", variant === "success");
    forgotModalStatus.classList.toggle("is-error", variant === "error");
    forgotModalStatus.hidden = false;
  }

  function openForgotModal() {
    if (!forgotModal) return;
    setForgotModalStatus("");
    setFieldError(inpForgotName, forgotNameError, "");
    if (inpForgotName) {
      const prefill = loginUsernameInput ? loginUsernameInput.value.trim() : "";
      inpForgotName.value = prefill;
      inpForgotName.disabled = false;
    }
    if (forgotModalDismiss) forgotModalDismiss.textContent = "Batal";
    if (btnSubmitForgotAccount) btnSubmitForgotAccount.disabled = false;
    if (forgotSubmitText) forgotSubmitText.textContent = "Kirim ke Admin";
    if (forgotSubmitSpinner) forgotSubmitSpinner.hidden = true;

    forgotModal.hidden = false;
    document.body.classList.add("is-scroll-locked");
    if (inpForgotName) {
      requestAnimationFrame(() => inpForgotName.focus());
    }
  }

  function closeForgotModal() {
    if (!forgotModal || forgotModal.hidden) return;
    setForgotModalStatus("");
    setFieldError(inpForgotName, forgotNameError, "");
    forgotModal.hidden = true;
    document.body.classList.remove("is-scroll-locked");
    if (forgotLink) forgotLink.focus();
  }

  if (forgotLink) {
    forgotLink.addEventListener("click", (event) => {
      event.preventDefault();
      openForgotModal();
    });
  }
  if (forgotModalClose) forgotModalClose.addEventListener("click", closeForgotModal);
  if (forgotModalDismiss) forgotModalDismiss.addEventListener("click", closeForgotModal);
  if (forgotModal) {
    forgotModal.addEventListener("click", (event) => {
      if (event.target === forgotModal) closeForgotModal();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && forgotModal && !forgotModal.hidden) {
      closeForgotModal();
    }
  });

  if (inpForgotName) {
    inpForgotName.addEventListener("input", () => {
      if (forgotNameError && forgotNameError.textContent) {
        setFieldError(inpForgotName, forgotNameError, "");
      }
      if (forgotModalStatus && !forgotModalStatus.hidden && forgotModalStatus.classList.contains("is-error")) {
        setForgotModalStatus("");
      }
    });
  }

  if (forgotAccountForm) {
    forgotAccountForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (isSubmittingForgotAccount) return;

      const rawName = inpForgotName ? inpForgotName.value : "";
      const cleanName = String(rawName || "").replace(/\s+/g, " ").trim();
      if (cleanName.length < 2) {
        setFieldError(
          inpForgotName,
          forgotNameError,
          "Mohon isi kolom Atas Nama minimal 2 karakter."
        );
        if (inpForgotName) inpForgotName.focus();
        return;
      }

      setFieldError(inpForgotName, forgotNameError, "");
      setForgotModalStatus("");
      isSubmittingForgotAccount = true;
      if (inpForgotName) inpForgotName.disabled = true;
      if (btnSubmitForgotAccount) btnSubmitForgotAccount.disabled = true;
      if (forgotSubmitText) forgotSubmitText.textContent = "Mengirim...";
      if (forgotSubmitSpinner) forgotSubmitSpinner.hidden = false;

      try {
        const result =
          window.PortalData && typeof window.PortalData.submitForgotAccountRequest === "function"
            ? await window.PortalData.submitForgotAccountRequest(cleanName)
            : { ok: false, reason: "network_error", message: "Layanan Lupa Akun belum siap." };

        if (!result.ok) {
          if (result.reason === "invalid_name") {
            setFieldError(inpForgotName, forgotNameError, result.message);
            if (inpForgotName) inpForgotName.focus();
          } else {
            setForgotModalStatus(
              result.message || "Gagal mengirim permintaan bantuan Lupa Akun.",
              "error"
            );
          }
          return;
        }

        if (inpForgotName) inpForgotName.value = "";
        if (forgotModalDismiss) forgotModalDismiss.textContent = "Tutup";
        setForgotModalStatus(
          result.message ||
            `Permintaan bantuan lupa akun atas nama "${cleanName}" telah dikirim ke email Administrator.`,
          "success"
        );
      } catch (_) {
        setForgotModalStatus(
          "Terjadi kendala koneksi ke server lokal. Silakan coba lagi.",
          "error"
        );
      } finally {
        isSubmittingForgotAccount = false;
        if (inpForgotName) inpForgotName.disabled = false;
        if (btnSubmitForgotAccount) btnSubmitForgotAccount.disabled = false;
        if (forgotSubmitText) forgotSubmitText.textContent = "Kirim ke Admin";
        if (forgotSubmitSpinner) forgotSubmitSpinner.hidden = true;
      }
    });
  }

  if (btnSessionLogout) {
    btnSessionLogout.addEventListener("click", async () => {
      btnSessionLogout.disabled = true;
      try {
        if (window.PortalData && typeof window.PortalData.logout === "function") {
          await window.PortalData.logout();
        } else if (window.PortalData && typeof window.PortalData.clearSession === "function") {
          window.PortalData.clearSession();
        }
      } finally {
        btnSessionLogout.disabled = false;
      }
      roleRadios.forEach((radio) => {
        radio.checked = false;
      });
      if (loginUsernameInput) loginUsernameInput.value = "";
      passwordInput.value = "";
      if (rememberInput) rememberInput.checked = false;
      setPasswordVisibility(false);
      setRoleError("", roleGrid, roleError);
      setFieldError(loginUsernameInput, loginUsernameError, "");
      setFieldError(passwordInput, passwordError, "");
      setCaptchaError("");
      captchaId = "";
      authMode = "login";
      syncRoleSelection();
      syncActiveSessionUI();

      const guard = syncLoginGuardUI();
      if (!guard || !guard.isLocked) {
        showBanner("Anda telah keluar dari sistem. Silakan pilih peran untuk masuk kembali.");
      }
      if (
        window.PortalDeviceTracker &&
        typeof window.PortalDeviceTracker.start === "function"
      ) {
        window.PortalDeviceTracker.start({ page: "login" });
      }
    });
  }

  window.addEventListener("storage", (event) => {
    if (
      event.key === SESSION_STORAGE_KEY ||
      event.key === LOGOUT_SIGNAL_STORAGE_KEY ||
      event.key === null
    ) {
      if (
        event.key === LOGOUT_SIGNAL_STORAGE_KEY &&
        window.PortalData &&
        typeof window.PortalData.clearSession === "function"
      ) {
        window.PortalData.clearSession();
      }
      const hasSession = syncActiveSessionUI();
      if (!hasSession) {
        syncLoginGuardUI({ notifyOnUnlock: true });
      }
    }
    if (event.key === LOGIN_GUARD_STORAGE_KEY || event.key === null) {
      if (!getActiveSession()) {
        syncLoginGuardUI({ notifyOnUnlock: true });
      }
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !syncActiveSessionUI()) {
      syncLoginGuardUI({ notifyOnUnlock: true });
    }
  });

  window.addEventListener("focus", () => {
    if (!syncActiveSessionUI()) {
      syncLoginGuardUI({ notifyOnUnlock: true });
    }
  });

  async function initLoginPage() {
    syncRoleSelection();
    syncSignupRoleSelection();

    // Prevent login-form flash if a cached local session already exists while verifying with server
    if (getActiveSession()) {
      syncActiveSessionUI();
    }

    if (window.PortalData && typeof window.PortalData.syncServerLoginGuard === "function") {
      await window.PortalData.syncServerLoginGuard();
    }
    if (window.PortalData && typeof window.PortalData.restoreSession === "function") {
      const restored = await window.PortalData.restoreSession();
      if (
        restored &&
        restored.ok &&
        restored.session &&
        restored.session.remember
      ) {
        const params = new URLSearchParams(window.location.search);
        if (params.get("stay") !== "1") {
          if (
            window.PortalDeviceTracker &&
            typeof window.PortalDeviceTracker.markNavigatingInternal === "function"
          ) {
            window.PortalDeviceTracker.markNavigatingInternal();
          }
          window.location.replace("pengaduan.html");
          return;
        }
      }
      if (
        restored &&
        (restored.reason === "role_inactive" || restored.reason === "account_inactive")
      ) {
        syncActiveSessionUI();
        showBanner(
          restored.reason === "account_inactive"
            ? "Akun Anda telah dinonaktifkan oleh Administrator."
            : "Akses untuk peran ini telah dinonaktifkan oleh Administrator.",
          "error"
        );
        return;
      }
    }
    const hasActiveSession = syncActiveSessionUI();
    if (!hasActiveSession) {
      const initialGuard = syncLoginGuardUI();
      if (!initialGuard || !initialGuard.isLocked) {
        initNoticeFromQuery();
      }
    }
    if (
      window.PortalDeviceTracker &&
      typeof window.PortalDeviceTracker.start === "function"
    ) {
      window.PortalDeviceTracker.start({ page: "login" });
    }
  }

  initLoginPage();
})();
