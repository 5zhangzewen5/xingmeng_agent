import { ApiError, apiRequest, safeInternalPath } from "./api.js";
import { startAuthenticatedPage } from "./auth-shell.js";

const form = document.querySelector("#dream-form");
const fieldset = document.querySelector("#dream-fieldset");
const generateButton = document.querySelector("#generate-button");
const generateLabel = generateButton.querySelector(".button__label");
const generateSpinner = generateButton.querySelector(".button__spinner");
const generateArrow = generateButton.querySelector(".button__arrow");
const statusElement = document.querySelector("#generation-status");
const dreamContentInput = form.elements.dreamContent;
const dreamContentCount = document.querySelector("#dream-content-count");
const dreamTimeNoteField = document.querySelector("#dream-time-note-field");
const dreamTimeNoteRequired = dreamTimeNoteField.querySelector(".dream-time-note__required");
const fieldOrder = [
  "dreamContent",
  "dreamTime",
  "dreamTimeNote",
  "gender",
  "ageRange",
  "occupation",
  "recentState",
  "focus",
];
const pollDelays = [1000, 2000, 4000, 8000, 8000, 7000];

let idempotencyKey = null;
let busy = false;
let redirecting = false;

function getCodePointLength(value) {
  return Array.from(value).length;
}

function selectedDreamTime() {
  return form.querySelector('input[name="dreamTime"]:checked')?.value || "";
}

function fieldContainer(fieldName) {
  return [...form.querySelectorAll("[data-field]")].find(
    (container) => container.dataset.field === fieldName,
  ) || null;
}

function fieldControl(fieldName) {
  const container = fieldContainer(fieldName);
  if (!container) {
    return null;
  }

  if (fieldName === "dreamTime") {
    return container.querySelector('input[name="dreamTime"]');
  }

  return container.querySelector("[data-control]");
}

function setFieldError(fieldName, message) {
  const container = fieldContainer(fieldName);
  const errorElement = container?.querySelector("[data-error]");
  if (!container || !errorElement) {
    return false;
  }

  container.classList.add("is-invalid");
  container.querySelectorAll("[data-control]").forEach((control) => {
    control.setAttribute("aria-invalid", "true");
  });
  errorElement.textContent = message;
  errorElement.hidden = false;
  return true;
}

function clearFieldError(fieldName) {
  const container = fieldContainer(fieldName);
  const errorElement = container?.querySelector("[data-error]");
  if (!container) {
    return;
  }

  container.classList.remove("is-invalid");
  container.querySelectorAll("[data-control]").forEach((control) => {
    control.setAttribute("aria-invalid", "false");
  });

  if (errorElement) {
    errorElement.textContent = "";
    errorElement.hidden = true;
  }
}

function clearAllErrors() {
  fieldOrder.forEach(clearFieldError);
}

function focusFirstInvalid() {
  const fieldName = fieldOrder.find((field) => {
    const container = fieldContainer(field);
    return container?.classList.contains("is-invalid");
  });

  const control = fieldControl(fieldName);
  if (fieldName === "dreamTime") {
    control?.focus();
    return;
  }

  control?.focus();
}

function setStatus(message = "", tone = "info") {
  statusElement.textContent = message;
  statusElement.hidden = !message;
  statusElement.classList.toggle("is-error", tone === "error");
  statusElement.setAttribute("role", tone === "error" ? "alert" : "status");
}

function updateDreamTimeNoteState() {
  const longer = selectedDreamTime() === "longer";
  dreamTimeNoteField.classList.toggle("is-required", longer);
  dreamTimeNoteRequired.hidden = !longer;
  dreamTimeNoteField.querySelector(".field__hint").textContent = longer
    ? "选择“更久”时需补充 1–20 字"
    : "可选补充，最多 20 字";
}

function updateDreamContentCount() {
  const count = getCodePointLength(dreamContentInput.value);
  dreamContentCount.textContent = `${count} / 1000`;
}

function validateForm() {
  clearAllErrors();
  setStatus();

  const dreamContent = dreamContentInput.value.trim();
  const dreamContentLength = getCodePointLength(dreamContent);
  const dreamTime = selectedDreamTime();
  const dreamTimeNote = form.elements.dreamTimeNote.value.trim();
  const dreamTimeNoteLength = getCodePointLength(dreamTimeNote);
  const gender = form.elements.gender.value;
  const ageRange = form.elements.ageRange.value;
  const occupation = form.elements.occupation.value.trim();
  const occupationLength = getCodePointLength(occupation);
  const recentState = form.elements.recentState.value.trim();
  const recentStateLength = getCodePointLength(recentState);
  const focus = form.elements.focus.value.trim();
  const focusLength = getCodePointLength(focus);
  let valid = true;

  if (dreamContentLength < 10) {
    setFieldError("dreamContent", "梦境内容至少 10 个字");
    valid = false;
  } else if (dreamContentLength > 1000) {
    setFieldError("dreamContent", "梦境内容不能超过 1000 字");
    valid = false;
  }

  if (!dreamTime) {
    setFieldError("dreamTime", "请选择做梦时间");
    valid = false;
  }

  if (dreamTime === "longer" && dreamTimeNoteLength === 0) {
    setFieldError("dreamTimeNote", "请补充做梦时间");
    valid = false;
  } else if (dreamTimeNoteLength > 20) {
    setFieldError("dreamTimeNote", "补充说明不能超过 20 个字");
    valid = false;
  }

  if (!gender) {
    setFieldError("gender", "请选择性别");
    valid = false;
  }

  if (!ageRange) {
    setFieldError("ageRange", "请选择年龄");
    valid = false;
  }

  if (!occupation) {
    setFieldError("occupation", "请输入职业");
    valid = false;
  } else if (occupationLength > 30) {
    setFieldError("occupation", "职业不能超过 30 个字");
    valid = false;
  }

  if (!recentState) {
    setFieldError("recentState", "请输入近期状态");
    valid = false;
  } else if (recentStateLength > 50) {
    setFieldError("recentState", "近期状态不能超过 50 个字");
    valid = false;
  }

  if (!focus) {
    setFieldError("focus", "请输入解梦关注点");
    valid = false;
  } else if (focusLength > 50) {
    setFieldError("focus", "解梦关注点不能超过 50 个字");
    valid = false;
  }

  if (!valid) {
    focusFirstInvalid();
  }

  return valid;
}

function formPayload() {
  const dreamTimeNote = form.elements.dreamTimeNote.value.trim();
  return {
    dreamContent: dreamContentInput.value.trim(),
    dreamTime: selectedDreamTime(),
    dreamTimeNote: dreamTimeNote || null,
    gender: form.elements.gender.value,
    ageRange: form.elements.ageRange.value,
    occupation: form.elements.occupation.value.trim(),
    recentState: form.elements.recentState.value.trim(),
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
  generateLabel.textContent = value ? "正在解读…" : "开始解梦";

  if (!value) {
    generateButton.disabled = false;
  }
}

function redirectToLogin() {
  const redirect = encodeURIComponent("/dream");
  window.location.replace(`/login?redirect=${redirect}`);
}

function redirectToReconsent() {
  const redirect = encodeURIComponent("/dream");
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
    throw new ApiError("解读结果地址无效，请稍后重试", {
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
        payload.message || "生成结果不符合要求，请重试",
        {
          status: 502,
          code: payload.errorCode ?? 50201,
          data: payload,
        },
      );
    }

    setStatus("正在解读，请稍候…");
  }

  throw new ApiError("解读超时，请重试", {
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
    setStatus("解读失败，请稍后重试", "error");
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
    setStatus("解读失败，请稍后重试", "error");
    return;
  }

  setStatus(error.message || "解读失败，请稍后重试", "error");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !validateForm()) {
    return;
  }

  idempotencyKey ||= createIdempotencyKey();
  setBusy(true);
  setStatus("正在解读，请稍候…");

  try {
    const payload = await apiRequest("/api/analysis/dream", {
      method: "POST",
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
      body: formPayload(),
    });
    setStatus("解读成功，正在打开结果…");
    openResult(payload);
  } catch (error) {
    if (error instanceof ApiError && error.code === 40901 && error.data?.requestId) {
      setStatus("正在解读，请稍候…");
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
  const eventName = control.matches("select, input[type='radio']") ? "change" : "input";
  control.addEventListener(eventName, () => {
    const container = control.closest("[data-field]");
    if (container) {
      clearFieldError(container.dataset.field);
    }

    if (control.name === "dreamTime") {
      clearFieldError("dreamTimeNote");
      updateDreamTimeNoteState();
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
    updateDreamContentCount();
  });
});

updateDreamContentCount();
updateDreamTimeNoteState();
startAuthenticatedPage();
