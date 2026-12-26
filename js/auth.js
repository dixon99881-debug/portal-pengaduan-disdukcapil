(function () {
  const form = document.getElementById("login-form");
  if (!form) return;

  const roleGrid = document.getElementById("role-grid");
  const roleError = document.getElementById("role-error");
  const roleRadios = Array.from(form.querySelectorAll('input[name="role"]'));
  const roleCards = Array.from(form.querySelectorAll(".role-card"));
  const passwordInput = document.getElementById("password");
  const rememberInput = document.getElementById("remember");
  const passwordError = document.getElementById("password-error");
  const statusBanner = document.getElementById("status-banner");
  const submitBtn = document.getElementById("submit-btn");
  const btnText = submitBtn.querySelector(".btn-text");
  const btnSpinner = submitBtn.querySelector(".btn-spinner");
  const togglePasswordBtn = document.getElementById("toggle-password");
  const activeSessionPanel = document.getElementById("active-session-panel");
  const activeSessionRoleEl = document.getElementById("active-session-role");
  const btnSessionLogout = document.getElementById("btn-session-logout");
  const recaptchaShell = document.getElementById("recaptcha-shell");
  const recaptchaStatus = document.getElementById("recaptcha-status");
  const recaptchaStatusText = document.getElementById("recaptcha-status-text");
  const recaptchaRetryBtn = document.getElementById("btn-recaptcha-retry");
  const recaptchaContainer = document.getElementById("recaptcha-container");
  const recaptchaError = document.getElementById("recaptcha-error");

  const ADMIN_CONTACT_PHONE = "0812-5861-8494";
  const LOGIN_GUARD_STORAGE_KEY = "portal_pengaduan_login_guard";
  const SESSION_STORAGE_KEY = "portal_pengaduan_session";
  const RECAPTCHA_SCRIPT_ID = "portal-google-recaptcha-script";
  const RECAPTCHA_LOAD_CALLBACK = "onPortalRecaptchaLoad";

  let isSubmitting = false;
  let isLockedOut = false;
  let lockoutTimerId = null;
  let copyResetTimer = null;
  let recaptchaWidgetId = null;
  let recaptchaToken = "";
  let recaptchaScriptRequested = false;
  let recaptchaLoadTimeoutId = null;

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
    if (isLockedOut && !force) return;
    if (copyResetTimer) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
    statusBanner.hidden = true;
    statusBanner.textContent = "";
    statusBanner.classList.remove("is-success", "is-error");
  }

  function fallbackCopyText(text) {
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.top = "-9999px";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();
    temp.setSelectionRange(0, text.length);
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (_) {
      copied = false;
    }
    temp.remove();
    return copied;
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => fallbackCopyText(text)
      );
    }
    return Promise.resolve(fallbackCopyText(text));
  }

  function setPasswordVisibility(visible) {
    passwordInput.type = visible ? "text" : "password";
    togglePasswordBtn.classList.toggle("is-visible", visible);
    togglePasswordBtn.setAttribute("aria-pressed", String(visible));
    togglePasswordBtn.setAttribute(
      "aria-label",
      visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"
    );
  }

  function formatCountdown(ms) {
    const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function setFieldError(input, errorEl, message) {
    errorEl.textContent = message;
    if (message) {
      input.setAttribute("aria-invalid", "true");
    } else {
      input.removeAttribute("aria-invalid");
    }
  }

  function setRoleError(message) {
    roleError.textContent = message;
    if (!roleGrid) return;
    if (message) {
      roleGrid.setAttribute("aria-invalid", "true");
    } else {
      roleGrid.removeAttribute("aria-invalid");
    }
  }

  function getRecaptchaSiteKey() {
    const fromSupabase =
      window.PortalSupabase && typeof window.PortalSupabase.RECAPTCHA_SITE_KEY === "string"
        ? window.PortalSupabase.RECAPTCHA_SITE_KEY
        : "";
    const fromConfig =
      window.__PORTAL_CONFIG__ && typeof window.__PORTAL_CONFIG__.RECAPTCHA_SITE_KEY === "string"
        ? window.__PORTAL_CONFIG__.RECAPTCHA_SITE_KEY
        : "";
    return String(fromSupabase || fromConfig || "").trim();
  }

  function setRecaptchaError(message) {
    if (recaptchaError) {
      recaptchaError.textContent = message;
    }
    if (!recaptchaShell) return;
    if (message) {
      recaptchaShell.setAttribute("aria-invalid", "true");
    } else {
      recaptchaShell.removeAttribute("aria-invalid");
    }
  }

  function setRecaptchaDisabled(disabled) {
    if (!recaptchaShell) return;
    recaptchaShell.classList.toggle("is-disabled", Boolean(disabled));
  }

  function clearRecaptchaLoadTimeout() {
    if (recaptchaLoadTimeoutId) {
      clearTimeout(recaptchaLoadTimeoutId);
      recaptchaLoadTimeoutId = null;
    }
  }

  function setRecaptchaStatusUI({ visible = true, message = "", isError = false, showRetry = false }) {
    if (!recaptchaStatus) return;
    recaptchaStatus.hidden = !visible;
    recaptchaStatus.classList.toggle("is-error", Boolean(isError));
    if (recaptchaStatusText && message) {
      recaptchaStatusText.textContent = message;
    }
    if (recaptchaRetryBtn) {
      recaptchaRetryBtn.hidden = !showRetry;
    }
  }

  function getRecaptchaResponseToken() {
    if (
      recaptchaWidgetId !== null &&
      window.grecaptcha &&
      typeof window.grecaptcha.getResponse === "function"
    ) {
      try {
        const liveToken = String(window.grecaptcha.getResponse(recaptchaWidgetId) || "").trim();
        recaptchaToken = liveToken;
        return liveToken;
      } catch (_) {
        return recaptchaToken;
      }
    }
    return recaptchaToken;
  }

  function resetRecaptcha() {
    recaptchaToken = "";
    if (
      recaptchaWidgetId !== null &&
      window.grecaptcha &&
      typeof window.grecaptcha.reset === "function"
    ) {
      try {
        window.grecaptcha.reset(recaptchaWidgetId);
      } catch (_) {
        // Ignore reset failure if widget was unmounted
      }
    }
  }

  function renderRecaptchaWidget() {
    if (!recaptchaContainer || recaptchaWidgetId !== null) return true;
    if (!window.grecaptcha || typeof window.grecaptcha.render !== "function") return false;

    const siteKey = getRecaptchaSiteKey();
    if (!siteKey) {
      clearRecaptchaLoadTimeout();
      setRecaptchaStatusUI({
        visible: true,
        message: "RECAPTCHA_SITE_KEY belum dikonfigurasi.",
        isError: true,
        showRetry: false
      });
      return false;
    }

    try {
      recaptchaWidgetId = window.grecaptcha.render(recaptchaContainer, {
        sitekey: siteKey,
        theme: "dark",
        size: "normal",
        callback(token) {
          recaptchaToken = String(token || "").trim();
          setRecaptchaError("");
          hideBanner();
        },
        "expired-callback"() {
          recaptchaToken = "";
          setRecaptchaError("Verifikasi reCAPTCHA kedaluwarsa. Silakan centang ulang.");
        },
        "error-callback"() {
          recaptchaToken = "";
          setRecaptchaError("Kendala koneksi pada widget reCAPTCHA. Silakan coba lagi.");
        }
      });
      clearRecaptchaLoadTimeout();
      setRecaptchaStatusUI({ visible: false });
      return true;
    } catch (_) {
      clearRecaptchaLoadTimeout();
      setRecaptchaStatusUI({
        visible: true,
        message: "Gagal merender widget reCAPTCHA.",
        isError: true,
        showRetry: true
      });
      return false;
    }
  }

  function loadRecaptchaScript({ forceReload = false } = {}) {
    if (!recaptchaContainer) return;

    const siteKey = getRecaptchaSiteKey();
    if (!siteKey) {
      setRecaptchaStatusUI({
        visible: true,
        message: "RECAPTCHA_SITE_KEY belum diatur pada konfigurasi aplikasi.",
        isError: true,
        showRetry: false
      });
      return;
    }

    if (recaptchaWidgetId !== null) {
      setRecaptchaStatusUI({ visible: false });
      return;
    }

    if (window.grecaptcha && typeof window.grecaptcha.render === "function") {
      renderRecaptchaWidget();
      return;
    }

    if (forceReload) {
      const existing = document.getElementById(RECAPTCHA_SCRIPT_ID);
      if (existing) existing.remove();
      recaptchaScriptRequested = false;
    }

    if (recaptchaScriptRequested) return;

    recaptchaScriptRequested = true;
    setRecaptchaStatusUI({
      visible: true,
      message: "Memuat verifikasi reCAPTCHA...",
      isError: false,
      showRetry: false
    });

    window[RECAPTCHA_LOAD_CALLBACK] = () => {
      renderRecaptchaWidget();
    };

    clearRecaptchaLoadTimeout();
    recaptchaLoadTimeoutId = setTimeout(() => {
      if (recaptchaWidgetId === null) {
        recaptchaScriptRequested = false;
        setRecaptchaStatusUI({
          visible: true,
          message: "Waktu muat reCAPTCHA habis. Periksa koneksi internet Anda.",
          isError: true,
          showRetry: true
        });
      }
    }, 12000);

    const script = document.createElement("script");
    script.id = RECAPTCHA_SCRIPT_ID;
    script.src = `https://www.google.com/recaptcha/api.js?onload=${RECAPTCHA_LOAD_CALLBACK}&render=explicit&hl=id`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      clearRecaptchaLoadTimeout();
      recaptchaScriptRequested = false;
      setRecaptchaStatusUI({
        visible: true,
        message: "Gagal memuat Google reCAPTCHA. Periksa koneksi atau pemblokir skrip.",
        isError: true,
        showRetry: true
      });
    };
    document.head.appendChild(script);
  }

  function getSelectedRole() {
    const checked = roleRadios.find((radio) => radio.checked);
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

  function syncRoleSelection() {
    roleCards.forEach((card) => {
      const radio = card.querySelector('input[name="role"]');
      card.classList.toggle("is-selected", Boolean(radio && radio.checked));
    });
    if (!isSubmitting && !isLockedOut) {
      btnText.textContent = getIdleSubmitLabel();
    }
  }

  function validateRole(value) {
    if (!value) return "Silakan pilih peran terlebih dahulu.";
    return "";
  }

  function validatePassword(value) {
    if (!value) return "Kata sandi wajib diisi.";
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
    showBanner(
      "",
      "error",
      `Terlalu banyak percobaan gagal. Input kata sandi dikunci sementara selama <span class="lockout-timer">${countdown}</span>.`
    );
  }

  function applyLockoutUI(guardStatus) {
    const wasLocked = isLockedOut;
    isLockedOut = true;

    if (!wasLocked) {
      passwordInput.value = "";
      setPasswordVisibility(false);
      setFieldError(passwordInput, passwordError, "");
      setRecaptchaError("");
      resetRecaptcha();
    }

    passwordInput.disabled = true;
    togglePasswordBtn.disabled = true;
    submitBtn.disabled = true;
    setRecaptchaDisabled(true);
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
      setRecaptchaDisabled(false);
      submitBtn.classList.remove("is-locked");
      btnText.textContent = getIdleSubmitLabel();
    }

    if (notifyUnlocked) {
      showBanner("Kunci sementara berakhir. Silakan masukkan kata sandi kembali.", "info");
      if (forgotModal && forgotModal.hidden) {
        passwordInput.focus();
      }
    } else {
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
      if (activeSessionRoleEl) {
        activeSessionRoleEl.textContent = roleLabel;
      }
      if (activeSessionPanel) {
        activeSessionPanel.hidden = false;
      }
      form.hidden = true;
      hideBanner({ force: true });
      return true;
    }

    if (activeSessionPanel) {
      activeSessionPanel.hidden = true;
    }
    form.hidden = false;
    loadRecaptchaScript();
    return false;
  }

  function initNoticeFromQuery() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("logout") === "1") {
      showBanner("Anda telah keluar dari sistem.");
      return;
    }
    if (params.get("auth") === "inactive") {
      showBanner("Akses untuk peran ini telah dinonaktifkan oleh Administrator.", "error");
      return;
    }
    if (params.get("auth") === "required") {
      showBanner("Silakan masuk terlebih dahulu untuk mengakses halaman pengaduan.");
    }
  }

  togglePasswordBtn.addEventListener("click", () => {
    if (passwordInput.disabled) return;
    setPasswordVisibility(passwordInput.type === "password");
  });

  roleRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      syncRoleSelection();
      if (roleError.textContent) {
        setRoleError(validateRole(getSelectedRole()));
      }
      hideBanner();
    });
  });

  roleCards.forEach((card) => {
    card.addEventListener("click", (event) => {
      if (event.target.tagName === "INPUT" || event.detail === 0) return;
      if (!passwordInput.disabled && !passwordInput.value) {
        requestAnimationFrame(() => {
          passwordInput.focus({ preventScroll: true });
        });
      }
    });
  });

  passwordInput.addEventListener("input", () => {
    if (passwordError.textContent) {
      setFieldError(passwordInput, passwordError, validatePassword(passwordInput.value));
    }
    hideBanner();
  });

  if (recaptchaRetryBtn) {
    recaptchaRetryBtn.addEventListener("click", () => {
      setRecaptchaError("");
      loadRecaptchaScript({ forceReload: true });
    });
  }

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
    const passwordValue = passwordInput.value;
    const captchaToken = getRecaptchaResponseToken();
    const rMsg = validateRole(selectedRole);
    const pMsg = validatePassword(passwordValue);
    let cMsg = "";
    if (recaptchaWidgetId === null) {
      cMsg = "Widget reCAPTCHA belum siap. Tunggu sebentar atau klik Muat ulang.";
    } else if (!captchaToken) {
      cMsg = 'Silakan centang kotak "Saya bukan robot" terlebih dahulu.';
    }

    setRoleError(rMsg);
    setFieldError(passwordInput, passwordError, pMsg);
    setRecaptchaError(cMsg);

    if (rMsg) {
      if (roleRadios[0]) roleRadios[0].focus();
      return;
    }
    if (pMsg) {
      passwordInput.focus();
      return;
    }
    if (cMsg) {
      if (recaptchaRetryBtn && !recaptchaRetryBtn.hidden) {
        recaptchaRetryBtn.focus();
      }
      return;
    }

    const remember = Boolean(rememberInput && rememberInput.checked);
    const verifyDelayMs = guardBefore ? Math.min(guardBefore.nextDelayMs, 600) : 200;

    isSubmitting = true;
    passwordInput.disabled = true;
    togglePasswordBtn.disabled = true;
    submitBtn.disabled = true;
    setRecaptchaDisabled(true);
    btnText.textContent = "Memverifikasi...";
    btnSpinner.hidden = false;

    try {
      const startedAt = Date.now();
      const result =
        window.PortalData && typeof window.PortalData.attemptLogin === "function"
          ? await window.PortalData.attemptLogin(selectedRole, passwordValue, {
              remember,
              recaptchaToken: captchaToken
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
        // Google reCAPTCHA tokens are single-use; always reset after any failed attempt
        resetRecaptcha();

        if (result.reason === "locked" && result.guard) {
          applyLockoutUI(result.guard);
          return;
        }

        passwordInput.disabled = false;
        togglePasswordBtn.disabled = false;
        submitBtn.disabled = false;
        setRecaptchaDisabled(false);
        btnText.textContent = getIdleSubmitLabel();

        if (
          result.reason === "recaptcha_required" ||
          result.reason === "recaptcha_failed" ||
          result.reason === "recaptcha_expired" ||
          result.reason === "recaptcha_hostname_mismatch"
        ) {
          setRecaptchaError(
            result.message || "Verifikasi reCAPTCHA gagal. Silakan centang ulang."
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
          result.reason === "recaptcha_unavailable" ||
          result.reason === "server_config_error" ||
          result.reason === "api_unavailable"
        ) {
          showBanner(
            result.message || "Gagal terhubung ke server autentikasi. Silakan coba lagi.",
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
      showBanner(`Berhasil masuk sebagai ${roleBadge}. Mengalihkan...`, "success");
      if (
        window.PortalDeviceTracker &&
        typeof window.PortalDeviceTracker.markNavigatingInternal === "function"
      ) {
        window.PortalDeviceTracker.markNavigatingInternal();
      }

      setTimeout(() => {
        window.location.href = "pengaduan.html";
      }, 240);
    } catch (_) {
      isSubmitting = false;
      btnSpinner.hidden = true;
      resetRecaptcha();
      passwordInput.disabled = false;
      togglePasswordBtn.disabled = false;
      submitBtn.disabled = false;
      setRecaptchaDisabled(false);
      btnText.textContent = getIdleSubmitLabel();
      showBanner("Terjadi kendala koneksi ke server autentikasi. Silakan coba lagi.", "error");
    }
  });

  const forgotLink = document.getElementById("forgot-link");
  const forgotModal = document.getElementById("forgot-modal");
  const forgotModalClose = document.getElementById("forgot-modal-close");
  const forgotModalDismiss = document.getElementById("forgot-modal-dismiss");
  const forgotPhoneNumber = document.getElementById("forgot-phone-number");
  const copyPhoneBtn = document.getElementById("btn-copy-phone");

  function resetCopyButtonState() {
    if (copyResetTimer) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
    if (!copyPhoneBtn) return;
    copyPhoneBtn.classList.remove("is-copied");
    const labelEl = copyPhoneBtn.querySelector(".copy-label");
    if (labelEl) labelEl.textContent = "Salin";
  }

  function openForgotModal() {
    if (!forgotModal) return;
    if (forgotPhoneNumber) forgotPhoneNumber.textContent = ADMIN_CONTACT_PHONE;
    resetCopyButtonState();
    forgotModal.hidden = false;
    document.body.classList.add("is-scroll-locked");
    if (copyPhoneBtn) copyPhoneBtn.focus();
  }

  function closeForgotModal() {
    if (!forgotModal || forgotModal.hidden) return;
    resetCopyButtonState();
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

  if (forgotModalClose) {
    forgotModalClose.addEventListener("click", closeForgotModal);
  }

  if (forgotModalDismiss) {
    forgotModalDismiss.addEventListener("click", closeForgotModal);
  }

  if (forgotModal) {
    forgotModal.addEventListener("click", (event) => {
      if (event.target === forgotModal) {
        closeForgotModal();
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && forgotModal && !forgotModal.hidden) {
      closeForgotModal();
    }
  });

  if (copyPhoneBtn) {
    copyPhoneBtn.addEventListener("click", () => {
      copyTextToClipboard(ADMIN_CONTACT_PHONE).then((ok) => {
        if (!ok) return;
        const labelEl = copyPhoneBtn.querySelector(".copy-label");
        copyPhoneBtn.classList.add("is-copied");
        if (labelEl) labelEl.textContent = "Tersalin";

        if (copyResetTimer) clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          resetCopyButtonState();
        }, 2000);
      });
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
      passwordInput.value = "";
      setPasswordVisibility(false);
      setRoleError("");
      setFieldError(passwordInput, passwordError, "");
      setRecaptchaError("");
      resetRecaptcha();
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
    if (event.key === SESSION_STORAGE_KEY || event.key === null) {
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
    if (window.PortalData && typeof window.PortalData.restoreSession === "function") {
      const restored = await window.PortalData.restoreSession();
      if (restored && restored.reason === "role_inactive") {
        syncActiveSessionUI();
        showBanner("Akses untuk peran ini telah dinonaktifkan oleh Administrator.", "error");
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
