import { ApiError, apiRequest } from "./api.js";
import { startAuthenticatedPage } from "./auth-shell.js";

const appState = document.querySelector("#app-state");
const appStateTitle = document.querySelector("#app-state-title");
const appStateMessage = document.querySelector("#app-state-message");
const resultReport = document.querySelector("#result-report");
const appContextLabel = document.querySelector("#app-context-label");
const resultEyebrow = document.querySelector("#result-eyebrow");
const resultTitle = document.querySelector("#result-title");
const resultSubtitle = document.querySelector("#result-zodiac");
const resultMeta = document.querySelector("#result-meta");
const resultInputList = document.querySelector("#result-input-list");
const constellationSections = [
  document.querySelector("#constellation-personality-section"),
  document.querySelector("#constellation-fortune-section"),
  document.querySelector("#constellation-lucky-section"),
  document.querySelector("#constellation-advice-section"),
];
const dreamSections = [
  document.querySelector("#dream-overall-section"),
  document.querySelector("#dream-core-section"),
  document.querySelector("#dream-interpretations-section"),
  document.querySelector("#dream-advice-section"),
];
const recordId = Number(window.location.pathname.split("/").filter(Boolean).at(-1));

const dreamTimeLabels = Object.freeze({
  last_night: "昨晚",
  two_three_days_ago: "2-3 天前",
  within_week: "一周内",
  longer: "更久",
});

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function currentRedirectPath() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function redirectToLogin() {
  const redirect = encodeURIComponent(currentRedirectPath());
  window.location.replace(`/login?redirect=${redirect}`);
}

function showError(title, message) {
  appState.hidden = false;
  appState.classList.add("is-error");
  appStateTitle.textContent = title;
  appStateMessage.textContent = message;
  resultReport.hidden = true;
}

function setText(id, value) {
  const element = document.querySelector(`#${id}`);
  element.textContent = value == null ? "" : String(value);
}

function setSectionsVisible(sections, visible) {
  sections.forEach((section) => {
    section.hidden = !visible;
  });
}

function formatDateTime(value) {
  if (typeof value !== "string" || !value) {
    return "";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateFormatter.format(date);
}

function renderRecordMeta(record) {
  const createdAt = formatDateTime(record.createdAt);
  const expiresAt = formatDateTime(record.expiresAt);
  resultMeta.textContent = [
    createdAt ? `创建于 ${createdAt}` : "",
    expiresAt ? `保留至 ${expiresAt}` : "",
  ].filter(Boolean).join(" · ");
}

function appendInputRow(label, value) {
  if (value == null || value === "") {
    return;
  }

  const term = document.createElement("dt");
  const description = document.createElement("dd");
  term.textContent = label;
  description.textContent = String(value);
  resultInputList.append(term, description);
}

function renderInput(record) {
  const input = record?.input;
  if (!input || typeof input !== "object") {
    throw new ApiError("记录输入数据不完整", { status: 500, code: 50001 });
  }

  resultInputList.replaceChildren();
  if (record.type === "constellation") {
    appendInputRow("出生日期", input.birthDate);
    appendInputRow("出生地点", input.birthPlace);
    appendInputRow("性别", input.gender);
    appendInputRow("情感状态", input.relationshipStatus);
    appendInputRow("职业身份", input.occupation);
    appendInputRow("关注重点", input.focus);
    return;
  }

  if (record.type === "dream") {
    appendInputRow("梦境描述", input.dreamContent);
    appendInputRow("做梦时间", dreamTimeLabels[input.dreamTime] || input.dreamTime);
    appendInputRow("时间补充说明", input.dreamTimeNote);
    appendInputRow("性别", input.gender);
    appendInputRow("年龄段", input.ageRange);
    appendInputRow("职业身份", input.occupation);
    appendInputRow("近期状态", input.recentState);
    appendInputRow("关注重点", input.focus);
    return;
  }

  throw new ApiError("记录类型无法识别", { status: 500, code: 50001 });
}

function renderConstellation(report) {
  if (!report?.fortune) {
    throw new ApiError("星座分析结构无法识别", { status: 500, code: 50001 });
  }

  appContextLabel.textContent = "星座分析详情";
  resultEyebrow.textContent = "Constellation Report";
  resultTitle.textContent = "星座分析";
  resultSubtitle.textContent = report.zodiac;
  setText("result-personality", report.personality);
  setText("result-career", report.fortune.career);
  setText("result-love", report.fortune.love);
  setText("result-health", report.fortune.health);
  setText("result-color", report.luckyColor);
  setText("result-number", report.luckyNumber);
  setText("result-advice", report.advice);
  setSectionsVisible(constellationSections, true);
  setSectionsVisible(dreamSections, false);
}

function renderDream(report) {
  if (!report?.interpretations || !Array.isArray(report.advice)) {
    throw new ApiError("周公解梦结构无法识别", { status: 500, code: 50001 });
  }

  appContextLabel.textContent = "周公解梦详情";
  resultEyebrow.textContent = "Dream Interpretation";
  resultTitle.textContent = "周公解梦";
  resultSubtitle.textContent = report.overallLabel;
  setText("dream-overall-label", report.overallLabel);
  setText("dream-overall-summary", report.overallSummary);
  setText("dream-core-meaning", report.coreMeaning);
  setText("dream-career", report.interpretations.career);
  setText("dream-love", report.interpretations.love);
  setText("dream-health", report.interpretations.health);

  const adviceList = document.querySelector("#result-dream-advice");
  adviceList.replaceChildren(
    ...report.advice.map((advice) => {
      const item = document.createElement("li");
      item.textContent = advice;
      return item;
    }),
  );
  setSectionsVisible(constellationSections, false);
  setSectionsVisible(dreamSections, true);
}

function renderReport(record) {
  if (!record?.report || !["constellation", "dream"].includes(record.type)) {
    throw new ApiError("记录结构无法识别", { status: 500, code: 50001 });
  }

  renderInput(record);
  renderRecordMeta(record);
  if (record.type === "constellation") {
    renderConstellation(record.report);
  } else {
    renderDream(record.report);
  }

  appState.hidden = true;
  resultReport.hidden = false;
}

async function loadReport() {
  if (!Number.isSafeInteger(recordId) || recordId <= 0) {
    showError("记录不存在", "该分析记录无法访问。");
    return;
  }

  appState.hidden = false;
  resultReport.hidden = true;
  appState.classList.remove("is-error");
  appStateTitle.textContent = "正在加载分析详情";
  appStateMessage.textContent = "请稍候，正在读取你的分析记录…";

  try {
    const record = await apiRequest(`/api/records/${recordId}`);
    renderReport(record);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin();
      return;
    }
    if (error instanceof ApiError && error.status === 404) {
      showError("记录不存在", "该记录不存在、已过期或无权访问。");
      return;
    }
    showError(
      "加载详情失败",
      error instanceof ApiError ? error.message : "请稍后重试。",
    );
  }
}

startAuthenticatedPage({
  onAuthenticated: loadReport,
  requirePrivacyConsent: false,
});
