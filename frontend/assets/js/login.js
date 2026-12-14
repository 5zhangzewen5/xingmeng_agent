import { ApiError, apiRequest, ensureCsrf, safeInternalPath } from "./api.js";

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 20;

const tabs = [...document.querySelectorAll("[data-auth-mode]")].filter(
  (element) => element.getAttribute("role") === "tab",
);
const panels = [...document.querySelectorAll("[data-auth-panel]")];
const loginForm = document.querySelector("#login-form");
const registerForm = document.querySelector("#register-form");
const loginStatus = document.querySelector("#login-status");
const registerStatus = document.querySelector("#register-status");
const privacyVersion =
  document.querySelector('meta[name="current-privacy-version"]')?.content?.trim() || "V1.0";

const params = new URLSearchParams(window.location.search);
const rawRedirect = params.get("redirect");
const safeRedirect = rawRedirect ? safeInternalPath(rawRedirect) : "/";
const state = {
  mode: "login",
  redirect: safeRedirect,
  preserveRedirect: Boolean(rawRedirect && (safeRedirect !== "/" || rawRedirect === "/")),
  busy: false,
};

document.querySelectorAll("[data-privacy-version]").forEach((element) => {
  element.textContent = privacyVersion;
});

function getFormForMode(mode) {
  return mode === "register" ? registerForm : loginForm;
}

function getStatusForMode(mode) {
  return mode === "register" ? registerStatus : loginStatus;
}

function setStatus(statusElement, message = "", tone = "info") {
  statusElement.textContent = message;
  statusElement.hidden = !message;
  statusElement.classList.toggle("is-error", tone === "error");
  statusElement.classList.toggle("is-success", tone === "success");
  statusElement.setAttribute("role", tone === "error" ? "alert" : "status");
}

function clearStatus(mode) {
  setStatus(getStatusForMode(mode));
}

function getFieldContainer(form, fieldName) {
  return [...form.querySelectorAll("[data-field]")].find(
    (container) => container.dataset.field === fieldName,
  ) ?? null;
}

function getFieldControl(form, fieldName) {
  return getFieldContainer(form, fieldName)?.querySelector("[data-control]") ?? null;
}

function setFieldError(form, fieldName, message) {
  const container = getFieldContainer(form, fieldName);
  const control = getFieldControl(form, fieldName);
  if (!container || !control) {
    return false;
  }

  const errorElement = container.querySelector("[data-error]");
  container.classList.add("is-invalid");
  control.setAttribute("aria-invalid", "true");

  if (errorElement) {
    errorElement.textContent = message;
    errorElement.hidden = false;
  }

  return true;
}

function clearFieldError(form, fieldName) {
  const container = getFieldContainer(form, fieldName);
  const control = getFieldControl(form, fieldName);
  const errorElement = container?.querySelector("[data-error]");

  container?.classList.remove("is-invalid");
  control?.setAttribute("aria-invalid", "false");

  if (errorElement) {
    errorElement.textContent = "";
    errorElement.hidden = true;
  }
}

function clearAllErrors(form) {
  form.querySelectorAll("[data-field]").forEach((container) => {
    clearFieldError(form, container.dataset.field);
  });
}

function focusFirstInvalid(form, fieldOrder) {
  const firstInvalidField = fieldOrder.find((fieldName) => {
    const control = getFieldControl(form, fieldName);
    return control?.getAttribute("aria-invalid") === "true";
  });

  getFieldControl(form, firstInvalidField)?.focus();
}

function hasOnlyWhitespace(value) {
  return /^\s*$/u.test(value);
}

function getCodePointLength(value) {
  return Array.from(value).length;
}

function isValidEmail(value) {
  if (value.length > 254 || !EMAIL_PATTERN.test(value)) {
    return false;
  }

  const [localPart, domain] = value.split("@");
  if (
    localPart.startsWith(".")
    || localPart.endsWith(".")
    || localPart.includes("..")
  ) {
    return false;
  }

  return domain
    .split(".")
    .every((label) => !label.startsWith("-") && !label.endsWith("-"));
}

function validateLogin() {
  clearAllErrors(loginForm);
  setStatus(loginStatus);
  const username = loginForm.elements.username.value.trim();
  const password = loginForm.elements.password.value;
  let valid = true;

  if (!username) {
    setFieldError(loginForm, "username", "请输入用户名");
    valid = false;
  }

  if (!password) {
    setFieldError(loginForm, "password", "请输入密码");
    valid = false;
  } else if (hasOnlyWhitespace(password)) {
    setFieldError(loginForm, "password", "密码不能全为空格");
    valid = false;
  }

  if (!valid) {
    focusFirstInvalid(loginForm, ["username", "password"]);
  }

  return valid;
}

function validateRegister() {
  clearAllErrors(registerForm);
  setStatus(registerStatus);

  const username = registerForm.elements.username.value.trim();
  const password = registerForm.elements.password.value;
  const confirmPassword = registerForm.elements.confirmPassword.value;
  const email = registerForm.elements.email.value.trim();
  const passwordLength = getCodePointLength(password);
  let valid = true;

  if (!username) {
    setFieldError(registerForm, "username", "请输入用户名");
    valid = false;
  } else if (!USERNAME_PATTERN.test(username)) {
    setFieldError(
      registerForm,
      "username",
      "用户名需为 3-20 个字符，只能包含英文字母、数字、下划线",
    );
    valid = false;
  }

  if (!password) {
    setFieldError(registerForm, "password", "请输入密码");
    valid = false;
  } else if (hasOnlyWhitespace(password)) {
    setFieldError(registerForm, "password", "密码不能全为空格");
    valid = false;
  } else if (passwordLength < PASSWORD_MIN_LENGTH || passwordLength > PASSWORD_MAX_LENGTH) {
    setFieldError(registerForm, "password", "密码长度需为 6-20 个字符");
    valid = false;
  }

  if (!confirmPassword) {
    setFieldError(registerForm, "confirmPassword", "请再次输入密码");
    valid = false;
  } else if (confirmPassword !== password) {
    setFieldError(registerForm, "confirmPassword", "密码不一致，请重新输入");
    valid = false;
  }

  if (!email) {
    setFieldError(registerForm, "email", "请输入邮箱");
    valid = false;
  } else if (!isValidEmail(email)) {
    setFieldError(registerForm, "email", "请输入正确的邮箱地址");
    valid = false;
  }

  if (!registerForm.elements.adultConfirmed.checked) {
    setFieldError(registerForm, "adultConfirmed", "请确认已年满18周岁");
    valid = false;
  }

  if (!registerForm.elements.privacyConsent.checked) {
    setFieldError(registerForm, "privacyConsent", "请阅读并同意隐私说明");
    valid = false;
  }

  if (!valid) {
    focusFirstInvalid(registerForm, [
      "username",
      "password",
      "confirmPassword",
      "email",
      "adultConfirmed",
      "privacyConsent",
    ]);
  }

  return valid;
}

function setFormBusy(form, busy, busyText) {
  const submitButton = form.querySelector("[data-submit]");
  const label = submitButton?.querySelector(".button__label");
  const spinner = submitButton?.querySelector(".button__spinner");
  const arrow = submitButton?.querySelector(".button__arrow");

  form.setAttribute("aria-busy", busy ? "true" : "false");

  if (!submitButton) {
    return;
  }

  if (busy) {
    submitButton.dataset.originalLabel = label?.textContent || "";
    submitButton.disabled = true;
    if (label) {
      label.textContent = busyText;
    }
    if (spinner) {
      spinner.hidden = false;
    }
    if (arrow) {
      arrow.hidden = true;
    }
    return;
  }

  submitButton.disabled = false;
  if (label) {
    label.textContent = submitButton.dataset.originalLabel || label.textContent;
  }
  if (spinner) {
    spinner.hidden = true;
  }
  if (arrow) {
    arrow.hidden = false;
  }
}

function applyServerFieldErrors(form, errors) {
  let mappedAny = false;
  for (const fieldError of errors) {
    if (
      fieldError
      && typeof fieldError.field === "string"
      && typeof fieldError.message === "string"
      && setFieldError(form, fieldError.field, fieldError.message)
    ) {
      mappedAny = true;
    }
  }
  return mappedAny;
}

function handleRequestError(mode, error) {
  const form = getFormForMode(mode);
  const statusElement = getStatusForMode(mode);

  if (!(error instanceof ApiError)) {
    setStatus(statusElement, "操作失败，请稍后重试", "error");
    return;
  }

  if (error.code === 40001 && Array.isArray(error.data?.errors)) {
    const mappedAny = applyServerFieldErrors(form, error.data.errors);
    setStatus(
      statusElement,
      mappedAny ? "请检查标记的字段" : (error.message || "请检查填写内容"),
      "error",
    );
    if (mappedAny) {
      const order = mode === "login"
        ? ["username", "password"]
        : ["username", "password", "confirmPassword", "email", "adultConfirmed", "privacyConsent"];
      focusFirstInvalid(form, order);
    }
    return;
  }

  if (error.status === 429) {
    const retryHint = error.retryAfter
      ? `请在 ${Math.ceil(error.retryAfter)} 秒后重试`
      : "请稍后再试";
    setStatus(
      statusElement,
      mode === "login"
        ? `登录尝试过于频繁，${retryHint}`
        : `注册尝试过于频繁，${retryHint}`,
      "error",
    );
    return;
  }

  if (mode === "login" && error.status === 401) {
    setStatus(statusElement, "用户名或密码错误", "error");
    loginForm.elements.password.focus();
    return;
  }

  if (error.status === 403) {
    setStatus(statusElement, "页面安全校验失败，请刷新页面后重试", "error");
    return;
  }

  if (error.code === "NETWORK_ERROR") {
    setStatus(statusElement, error.message, "error");
    return;
  }

  if (error.status >= 500) {
    setStatus(
      statusElement,
      mode === "login" ? "登录失败，请稍后重试" : "注册失败，请稍后重试",
      "error",
    );
    return;
  }

  setStatus(statusElement, error.message || "操作失败，请稍后重试", "error");
}

function syncUrl(mode) {
  const url = new URL(window.location.href);

  if (mode === "register") {
    url.searchParams.set("mode", "register");
  } else {
    url.searchParams.delete("mode");
  }

  if (state.preserveRedirect) {
    url.searchParams.set("redirect", state.redirect);
  } else {
    url.searchParams.delete("redirect");
  }

  window.history.replaceState(null, "", url);
}

function switchMode(mode, options = {}) {
  if (mode !== "login" && mode !== "register") {
    return;
  }

  if (state.busy && !options.force) {
    return;
  }

  state.mode = mode;
  tabs.forEach((tab) => {
    const active = tab.dataset.authMode === mode;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
    tab.tabIndex = active ? 0 : -1;
  });

  panels.forEach((panel) => {
    const active = panel.dataset.authPanel === mode;
    panel.hidden = !active;
    panel.classList.toggle("is-active", active);
  });

  document.title = `${mode === "register" ? "注册" : "登录"} · 星梦智能助手`;
  syncUrl(mode);
  clearStatus("login");
  clearStatus("register");

  if (options.focus !== false) {
    getFieldControl(getFormForMode(mode), "username")?.focus();
  }
}

function initialMode() {
  if (window.location.pathname === "/register") {
    return "register";
  }
  return params.get("mode") === "register" ? "register" : "login";
}

const submittedUsername = params.get("username");
if (submittedUsername) {
  loginForm.elements.username.value = submittedUsername.trim().slice(0, 20);
}

switchMode(initialMode(), { focus: false });

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    switchMode(tab.dataset.authMode);
  });

  tab.addEventListener("keydown", (event) => {
    const currentIndex = tabs.indexOf(tab);
    let nextIndex = currentIndex;

    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    tabs[nextIndex].focus();
    switchMode(tabs[nextIndex].dataset.authMode, { focus: false });
  });
});

document.querySelectorAll("[data-switch-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    const mode = button.dataset.switchMode;
    switchMode(mode);
  });
});

document.querySelectorAll("[data-control]").forEach((control) => {
  const eventName = control.type === "checkbox" ? "change" : "input";
  control.addEventListener(eventName, () => {
    const form = control.closest("[data-auth-form]");
    const container = control.closest("[data-field]");
    if (form && container) {
      clearFieldError(form, container.dataset.field);
    }
  });
});

document.querySelectorAll("[data-codepoint-max]").forEach((input) => {
  input.addEventListener("input", () => {
    const maxLength = Number(input.dataset.codepointMax);
    const codePoints = Array.from(input.value);
    if (Number.isFinite(maxLength) && codePoints.length > maxLength) {
      input.value = codePoints.slice(0, maxLength).join("");
    }
  });
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.busy || !validateLogin()) {
    return;
  }

  state.busy = true;
  setFormBusy(loginForm, true, "登录中…");

  try {
    const data = await apiRequest("/api/auth/login", {
      method: "POST",
      body: {
        username: loginForm.elements.username.value.trim(),
        password: loginForm.elements.password.value,
      },
    });

    setStatus(loginStatus, "登录成功，正在进入…", "success");
    const target = safeInternalPath(state.redirect);
    const nextPath = data?.privacyConsentRequired
      ? `/privacy/reconsent?redirect=${encodeURIComponent(target)}`
      : target;

    window.location.assign(nextPath);
  } catch (error) {
    handleRequestError("login", error);
  } finally {
    state.busy = false;
    setFormBusy(loginForm, false);
  }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.busy || !validateRegister()) {
    return;
  }

  state.busy = true;
  setFormBusy(registerForm, true, "注册中…");
  const username = registerForm.elements.username.value.trim();

  try {
    const data = await apiRequest("/api/auth/register", {
      method: "POST",
      body: {
        username,
        password: registerForm.elements.password.value,
        confirmPassword: registerForm.elements.confirmPassword.value,
        email: registerForm.elements.email.value.trim(),
        adultConfirmed: registerForm.elements.adultConfirmed.checked,
        privacyConsent: registerForm.elements.privacyConsent.checked,
        privacyPolicyVersion: privacyVersion,
      },
    });

    const canonicalUsername =
      typeof data?.username === "string" && data.username
        ? data.username
        : username;

    loginForm.elements.username.value = canonicalUsername;
    loginForm.elements.password.value = "";
    registerForm.elements.password.value = "";
    registerForm.elements.confirmPassword.value = "";
    switchMode("login", { focus: false, force: true });
    setStatus(loginStatus, "注册成功，请使用新账号登录", "success");
    loginForm.elements.password.focus();
  } catch (error) {
    handleRequestError("register", error);
  } finally {
    state.busy = false;
    setFormBusy(registerForm, false);
  }
});

ensureCsrf().catch(() => {
  // 提交时会重新尝试初始化，避免页面加载阶段打断用户填写。
});
