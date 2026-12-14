import { ApiError, apiRequest, safeInternalPath } from "./api.js";
import { startAuthenticatedPage } from "./auth-shell.js";

const form = document.querySelector("#zodiac-form");
const fieldset = document.querySelector("#zodiac-fieldset");
const generateButton = document.querySelector("#generate-button");
const generateLabel = generateButton.querySelector(".button__label");
const generateSpinner = generateButton.querySelector(".button__spinner");
const generateArrow = generateButton.querySelector(".button__arrow");
const statusElement = document.querySelector("#generation-status");
const birthDateInput = form.elements.birthDate;
const fieldOrder = [
  "birthDate",
  "birthPlace",
  "gender",
  "relationshipStatus",
  "occupation",
  "focus",
];
const pollDelays = [1000, 2000, 4000, 8000, 8000, 7000];

let idempotencyKey = null;
let busy = false;
let redirecting = false;

function shanghaiDateParts() {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
  };
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function latestAdultBirthDate() {
  const today = shanghaiDateParts();
  const targetYear = today.year - 18;
  const targetDay = Math.min(today.day, daysInMonth(targetYear, today.month));
  return [
    String(targetYear).padStart(4, "0"),
    String(today.month).padStart(2, "0"),
    String(targetDay).padStart(2, "0"),
  ].join("-");
}

function initializeDateBounds() {
  birthDateInput.min = "1900-01-01";
  birthDateInput.max = latestAdultBirthDate();
}

function getCodePointLength(value) {
  return Array.from(value).length;
}

function isValidDateValue(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function fieldContainer(fieldName) {
  return [...form.querySelectorAll("[data-field]")].find(
    (container) => container.dataset.field === fieldName,
  ) || null;
}

function fieldControl(fieldName) {
  return fieldContainer(fieldName)?.querySelector("[data-control]") || null;
}

function setFieldError(fieldName, message) {
  const container = fieldContainer(fieldName);
  const control = fieldControl(fieldName);
  const errorElement = container?.querySelector("[data-error]");
  if (!container || !control || !errorElement) {
    return false;
  }

  container.classList.add("is-invalid");
  control.setAttribute("aria-invalid", "true");
  errorElement.textContent = message;
  errorElement.hidden = false;
  return true;
}

function clearFieldError(fieldName) {
  const container = fieldContainer(fieldName);
  const control = fieldControl(fieldName);
  const errorElement = container?.querySelector("[data-error]");

  container?.classList.remove("is-invalid");
  control?.setAttribute("aria-invalid", "false");

  if (errorElement) {
    errorElement.textContent = "";
    errorElement.hidden = true;
  }
}

function clearAllErrors() {
  fieldOrder.forEach(clearFieldError);
}

function focusFirstInvalid() {
  const fieldName = fieldOrder.find(
    (field) => fieldControl(field)?.getAttribute("aria-invalid") === "true",
  );
  fieldControl(fieldName)?.focus();
}

function setStatus(message = "", tone = "info") {
  statusElement.textContent = message;
  statusElement.hidden = !message;
  statusElement.classList.toggle("is-error", tone === "error");
  statusElement.setAttribute("role", tone === "error" ? "alert" : "status");
}

function validateForm() {
  clearAllErrors();
  setStatus();

  const birthDate = birthDateInput.value;
  const maxBirthDate = latestAdultBirthDate();
  const birthPlace = form.elements.birthPlace.value.trim();
  const gender = form.elements.gender.value;
  const relationshipStatus = form.elements.relationshipStatus.value;
  const occupation = form.elements.occupation.value.trim();
  const focus = form.elements.focus.value.trim();
  let valid = true;

  if (!birthDate) {
    setFieldError("birthDate", "请选择出生日期");
    valid = false;
  } else if (!isValidDateValue(birthDate)) {
    setFieldError("birthDate", "请选择有效的出生日期");
    valid = false;
  } else if (birthDate < "1900-01-01") {
    setFieldError("birthDate", "出生日期不能早于 1900-01-01");
    valid = false;
  } else if (birthDate > maxBirthDate) {
    setFieldError("birthDate", "需年满18周岁");
    valid = false;
  }

  if (!birthPlace) {
    setFieldError("birthPlace", "请输入出生地点");
    valid = false;
  } else if (getCodePointLength(birthPlace) > 30) {
    setFieldError("birthPlace", "出生地点不能超过 30 个字");
    valid = false;
  }

  if (!gender) {
    setFieldError("gender", "请选择性别");
    valid = false;
  }

  if (!relationshipStatus) {
    setFieldError("relationshipStatus", "请选择情感状态");
    valid = false;
  }

  if (!occupation) {
    setFieldError("occupation", "请输入职业身份");
    valid = false;
  } else if (getCodePointLength(occupation) > 30) {
    setFieldError("occupation", "职业身份不能超过 30 个字");
    valid = false;
  }

  if (!focus) {
    setFieldError("focus", "请输入测算关注点");
    valid = false;
  } else if (getCodePointLength(focus) > 100) {
    setFieldError("focus", "测算关注点不能超过 100 个字");
    valid = false;
  }

  if (!valid) {
    focusFirstInvalid();
  }

  return valid;
}

function formPayload() {
  return {
    birthDate: birthDateInput.value,
    birthPlace: form.elements.birthPlace.value.trim(),
    gender: form.elements.gender.value,
    relationshipStatus: form.elements.relationshipStatus.value,
    occupation: form.elements.occupation.value.trim(),
    focus: form.elements.focus.value.trim(),
  };
}

function createIdempotencyKey() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

function setBusy(value) {
  busy = value;
  fieldset.disabled = value;
  form.setAttribute("aria-busy", value ? "true" : "false");
  generateSpinner.hidden = !value;
  generateArrow.hidden = value;
  generateLabel.textContent = value ? "正在生成…" : "开始分析";

  if (!value) {
    generateButton.disabled = false;
  }
}

function redirectToLogin() {
  const redirect = encodeURIComponent("/zodiac");
  window.location.replace(`/login?redirect=${redirect}`);
}

function redirectToReconsent() {
  const redirect = encodeURIComponent("/zodiac");
  window.location.replace(`/privacy/reconsent?redirect=${redirect}`);
}

function resultUrl(payload) {
  const candidate = typeof payload?.resultUrl === "string" && payload.resultUrl
    ? payload.resultUrl
    : Number.isInteger(payload?.recordId)
      ? `/results/${payload.recordId}`
      : "";
  const safeUrl = safeInternalPath(candidate);

  if (!candidate || safeUrl === "/") {
    throw new ApiError("分析结果地址无效，请稍后重试", {
      code: 50001,
      status: 500,
    });
  }

  return safeUrl;
}

function openResult(payload) {
  const target = resultUrl(payload);
  redirecting = true;
  window.location.assign(target);
}

function wait(milliseconds) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

async function pollGeneration(requestId) {
  let elapsed = 0;

  for (const delay of pollDelays) {
    await wait(delay);
    elapsed += delay;

    if (elapsed > 30000) {
      break;
    }

    const payload = await apiRequest(
      `/api/analysis/requests/${encodeURIComponent(requestId)}`,
    );

    if (payload?.status === "succeeded") {
      openResult(payload);
      return;
    }

    if (payload?.status === "failed") {
      throw new ApiError(
        payload.message || "生成失败，请稍后重试",
        {
          status: 502,
          code: payload.errorCode ?? 50201,
          data: payload,
        },
      );
    }

    setStatus("正在生成，请稍候…");
  }

  throw new ApiError("生成超时，请重试", {
    status: 0,
    code: "POLL_TIMEOUT",
  });
}

function applyServerFieldErrors(errors) {
  let mappedAny = false;

  for (const fieldError of errors) {
    if (
      fieldError
      && typeof fieldError.field === "string"
      && typeof fieldError.message === "string"
      && setFieldError(fieldError.field, fieldError.message)
    ) {
      mappedAny = true;
    }
  }

  return mappedAny;
}

function handleSubmitError(error) {
  if (!(error instanceof ApiError)) {
    setStatus("生成失败，请稍后重试", "error");
    return;
  }

  if (error.status === 401) {
    redirectToLogin();
    return;
  }

  if (error.code === 40302) {
    redirectToReconsent();
    return;
  }

  if (error.code === 40001 && Array.isArray(error.data?.errors)) {
    const mappedAny = applyServerFieldErrors(error.data.errors);
    setStatus(
      mappedAny ? "请检查标记的字段" : (error.message || "请检查填写内容"),
      "error",
    );
    if (mappedAny) {
      focusFirstInvalid();
    }
    return;
  }

  if (error.status === 429) {
    const retryHint = error.retryAfter
      ? `，请约 ${Math.ceil(error.retryAfter)} 秒后重试`
      : "，请稍后再试";
    setStatus(`生成次数过多${retryHint}`, "error");
    return;
  }

  if (error.code === 40902) {
    idempotencyKey = null;
    setStatus("本次输入已发生变化，请重新提交", "error");
    return;
  }

  if (error.status === 404 || error.code === 40401) {
    setStatus("生成请求已失效，请重新提交", "error");
    return;
  }

  if (error.code === "NETWORK_ERROR") {
    setStatus(error.message, "error");
    return;
  }

  if (error.code === "POLL_TIMEOUT") {
    setStatus(error.message, "error");
    return;
  }

  if (error.status === 403) {
    setStatus("页面安全校验失败，请刷新页面后重试", "error");
    return;
  }

  if (error.status === 502) {
    setStatus(error.message || "生成结果不符合要求，请重试", "error");
    return;
  }

  if (error.status >= 500) {
    setStatus("分析生成失败，请稍后重试", "error");
    return;
  }

  setStatus(error.message || "生成失败，请稍后重试", "error");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !validateForm()) {
    return;
  }

  idempotencyKey ||= createIdempotencyKey();
  setBusy(true);
  setStatus("正在生成，请稍候…");

  try {
    const payload = await apiRequest("/api/analysis/constellation", {
      method: "POST",
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
      body: formPayload(),
    });
    setStatus("生成成功，正在打开报告…");
    openResult(payload);
  } catch (error) {
    if (error instanceof ApiError && error.code === 40901 && error.data?.requestId) {
      setStatus("正在生成，请稍候…");
      try {
        await pollGeneration(error.data.requestId);
        return;
      } catch (pollError) {
        handleSubmitError(pollError);
      }
    } else {
      handleSubmitError(error);
    }
  } finally {
    if (!redirecting) {
      setBusy(false);
    }
  }
});

form.querySelectorAll("[data-control]").forEach((control) => {
  const eventName = control.tagName === "SELECT" ? "change" : "input";
  control.addEventListener(eventName, () => {
    const container = control.closest("[data-field]");
    if (container) {
      clearFieldError(container.dataset.field);
    }

    if (!busy) {
      idempotencyKey = null;
      setStatus();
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

initializeDateBounds();
startAuthenticatedPage();
