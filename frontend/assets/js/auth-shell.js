import { ApiError, apiRequest } from "./api.js";

const appHeader = document.querySelector("#app-header");
const appState = document.querySelector("#app-state");
const appStateTitle = document.querySelector("#app-state-title");
const appStateMessage = document.querySelector("#app-state-message");
const retryButton = document.querySelector("#retry-button");
const pageStatus = document.querySelector("#page-status");
const authContent = [...document.querySelectorAll("[data-auth-content]")];
const userMenuRoot = document.querySelector("#user-menu-root");
const userMenuTrigger = document.querySelector("#user-menu-trigger");
const userMenuPanel = document.querySelector("#user-menu-panel");
const logoutButton = document.querySelector("#logout-button");
const logoutLabel = logoutButton?.querySelector("[data-logout-label]");
const userAvatar = document.querySelector("#user-avatar");
const userName = document.querySelector("#user-name");

let loadingSession = false;
let logoutInProgress = false;
let redirecting = false;
let currentUser = null;
let initialized = false;
let onAuthenticatedCallback = null;
let privacyConsentGateEnabled = true;
const logoutLabelText = logoutLabel?.textContent || "退出登录";

function currentRedirectPath() {
  if (window.location.pathname === "/index.html") {
    return "/";
  }
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function redirectToLogin() {
  const redirect = encodeURIComponent(currentRedirectPath());
  window.location.replace(`/login?redirect=${redirect}`);
}

function redirectToReconsent() {
  const redirect = encodeURIComponent(currentRedirectPath());
  window.location.replace(`/privacy/reconsent?redirect=${redirect}`);
}

function setPageStatus(message = "") {
  if (!pageStatus) {
    return;
  }

  pageStatus.textContent = message;
  pageStatus.hidden = !message;
  pageStatus.setAttribute("role", message ? "alert" : "status");
}

function showState({ title, message, error = false, canRetry = false }) {
  appHeader.hidden = true;
  authContent.forEach((element) => {
    element.hidden = true;
  });
  appState.hidden = false;
  appState.classList.toggle("is-error", error);
  appStateTitle.textContent = title;
  appStateMessage.textContent = message;
  retryButton.hidden = !canRetry;
}

function showAuthenticatedPage(user) {
  const username = typeof user?.username === "string" && user.username.trim()
    ? user.username.trim()
    : "用户";

  currentUser = user;
  userName.textContent = username;
  userAvatar.textContent = Array.from(username)[0]?.toUpperCase() || "星";
  userMenuTrigger.disabled = false;
  appState.hidden = true;
  appHeader.hidden = false;
  authContent.forEach((element) => {
    element.hidden = false;
  });
  onAuthenticatedCallback?.(user);
}

function isNetworkError(error) {
  return error instanceof ApiError && error.code === "NETWORK_ERROR";
}

function privacyConsentRequired(user) {
  if (user?.privacyConsentRequired === true) {
    return true;
  }

  const agreedVersion = user?.privacyPolicyVersion;
  const currentVersion = user?.currentPrivacyVersion;
  return Boolean(
    typeof agreedVersion === "string"
    && typeof currentVersion === "string"
    && agreedVersion !== currentVersion,
  );
}

async function loadSession() {
  if (loadingSession) {
    return;
  }

  loadingSession = true;
  retryButton.hidden = true;
  showState({
    title: "正在验证登录状态",
    message: "请稍候，正在加载你的账户信息…",
  });

  try {
    const user = await apiRequest("/api/auth/me");

    if (privacyConsentGateEnabled && privacyConsentRequired(user)) {
      showState({
        title: "需要确认隐私说明",
        message: "正在前往隐私说明确认页面…",
      });
      redirectToReconsent();
      return;
    }

    showAuthenticatedPage(user);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin();
      return;
    }

    const message = isNetworkError(error)
      ? "网络异常，请检查网络后重试"
      : error instanceof ApiError && error.status >= 500
        ? "账户信息加载失败，请稍后重试"
        : "页面加载失败，请稍后重试";

    showState({
      title: "暂时无法加载页面",
      message,
      error: true,
      canRetry: true,
    });
  } finally {
    loadingSession = false;
  }
}

function menuItems() {
  return [...userMenuPanel.querySelectorAll('[role="menuitem"]')].filter(
    (item) => !item.disabled,
  );
}

function isMenuOpen() {
  return userMenuTrigger.getAttribute("aria-expanded") === "true";
}

function openMenu({ focusFirst = false } = {}) {
  if (userMenuTrigger.disabled || logoutInProgress) {
    return;
  }

  userMenuPanel.hidden = false;
  userMenuTrigger.setAttribute("aria-expanded", "true");

  if (focusFirst) {
    menuItems()[0]?.focus();
  }
}

function closeMenu({ returnFocus = false } = {}) {
  if (!isMenuOpen()) {
    return;
  }

  userMenuPanel.hidden = true;
  userMenuTrigger.setAttribute("aria-expanded", "false");

  if (returnFocus) {
    userMenuTrigger.focus();
  }
}

function setLogoutBusy(busy) {
  logoutInProgress = busy;
  logoutButton.disabled = busy;
  userMenuTrigger.disabled = busy;
  userMenuTrigger.setAttribute("aria-busy", busy ? "true" : "false");
  logoutLabel.textContent = busy ? "正在退出…" : logoutLabelText;
}

async function logout() {
  if (logoutInProgress) {
    return;
  }

  closeMenu();
  setLogoutBusy(true);

  try {
    await apiRequest("/api/auth/logout", { method: "POST" });
    redirecting = true;
    window.location.replace("/login");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirecting = true;
      window.location.replace("/login");
      return;
    }

    setPageStatus(
      isNetworkError(error)
        ? "网络异常，退出登录失败，请稍后重试"
        : "退出登录失败，请稍后重试",
    );
  } finally {
    if (!redirecting) {
      setLogoutBusy(false);
    }
  }
}

function bindShellEvents() {
  userMenuTrigger.addEventListener("click", (event) => {
    event.stopPropagation();
    if (isMenuOpen()) {
      closeMenu();
    } else {
      openMenu({ focusFirst: false });
    }
  });

  userMenuTrigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu({ focusFirst: true });
    }
  });

  userMenuPanel.addEventListener("keydown", (event) => {
    const items = menuItems();
    const currentIndex = items.indexOf(document.activeElement);

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu({ returnFocus: true });
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      items.at(-1)?.focus();
      return;
    }

    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }

    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex = (currentIndex + direction + items.length) % items.length;
    items[nextIndex]?.focus();
  });

  userMenuPanel.addEventListener("click", (event) => {
    if (event.target.closest("a[role='menuitem']")) {
      closeMenu();
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (isMenuOpen() && !userMenuRoot.contains(event.target)) {
      closeMenu();
    }
  });

  document.addEventListener("focusin", (event) => {
    if (isMenuOpen() && !userMenuRoot.contains(event.target)) {
      closeMenu();
    }
  });

  logoutButton.addEventListener("click", logout);
  retryButton.addEventListener("click", loadSession);

  window.addEventListener("pageshow", (event) => {
    if (event.persisted && currentUser) {
      setLogoutBusy(false);
      closeMenu();
    }
  });
}

export function startAuthenticatedPage({
  onAuthenticated,
  requirePrivacyConsent = true,
} = {}) {
  onAuthenticatedCallback =
    typeof onAuthenticated === "function" ? onAuthenticated : null;
  privacyConsentGateEnabled = requirePrivacyConsent !== false;

  if (!initialized) {
    initialized = true;
    bindShellEvents();
  }

  loadSession();
}
