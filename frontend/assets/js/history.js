import { ApiError, apiRequest, safeInternalPath } from "./api.js";
import { startAuthenticatedPage } from "./auth-shell.js";

const PAGE_SIZE = 10;

const historyPage = document.querySelector("#history-page");
const historySummaryLine = document.querySelector("#history-summary-line");
const historyStatus = document.querySelector("#history-status");
const historyLoading = document.querySelector("#history-loading");
const historyError = document.querySelector("#history-error");
const historyErrorMessage = document.querySelector("#history-error-message");
const historyRetryButton = document.querySelector("#history-retry-button");
const historyEmpty = document.querySelector("#history-empty");
const historyContent = document.querySelector("#history-content");
const historyList = document.querySelector("#history-list");
const historyPagination = document.querySelector("#history-pagination");
const historyPaginationError = document.querySelector("#history-pagination-error");
const historyProgress = document.querySelector("#history-progress");
const historyLoadMore = document.querySelector("#history-load-more");
const historyLoadMoreLabel = historyLoadMore.querySelector(".history-load-more__label");
const historyLoadMoreArrow = historyLoadMore.querySelector(".history-load-more__arrow");
const historyLoadMoreSpinner = historyLoadMore.querySelector(".history-load-more__spinner");
const historyEnd = document.querySelector("#history-end");
const historyItemTemplate = document.querySelector("#history-item-template");

const typeMeta = Object.freeze({
  constellation: {
    label: "星座分析",
    modifier: "history-item--constellation",
  },
  dream: {
    label: "周公解梦",
    modifier: "history-item--dream",
  },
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

let activeUser = null;
let firstPageLoaded = false;
let loadingPage = false;
let totalRecords = 0;
let loadedRecordCount = 0;
let nextCursor = null;
let paginationNeedsReset = false;
let announcementTimer = null;
const renderedRecordIds = new Set();

function currentRedirectPath() {
  if (window.location.pathname === "/history.html") {
    return "/history";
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

function announce(message) {
  if (announcementTimer) {
    window.clearTimeout(announcementTimer);
  }

  historyStatus.textContent = "";
  announcementTimer = window.setTimeout(() => {
    historyStatus.textContent = message;
  }, 30);
}

function setSummary(message) {
  historySummaryLine.textContent = message;
}

function isVisible(element) {
  return !element.hidden;
}

function showInitialLoading() {
  historyLoading.hidden = false;
  historyError.hidden = true;
  historyEmpty.hidden = true;
  historyContent.hidden = true;
  historyPaginationError.hidden = true;
  setSummary("正在同步你的分析记录…");
}

function showInitialError(message) {
  historyLoading.hidden = true;
  historyError.hidden = false;
  historyEmpty.hidden = true;
  historyContent.hidden = true;
  historyErrorMessage.textContent = message;
  setSummary("暂时无法读取你的历史记录");
  historyRetryButton.focus({ preventScroll: true });
}

function showEmptyState() {
  historyLoading.hidden = true;
  historyError.hidden = true;
  historyEmpty.hidden = false;
  historyContent.hidden = true;
  setSummary("共 0 条记录 · 你还没有生成过分析");
  announce("暂无历史记录");
}

function showRecordContent() {
  historyLoading.hidden = true;
  historyError.hidden = true;
  historyEmpty.hidden = true;
  historyContent.hidden = false;
}

function hidePaginationError() {
  historyPaginationError.hidden = true;
  historyPaginationError.textContent = "";
}

function showPaginationError(message) {
  historyPaginationError.textContent = message;
  historyPaginationError.hidden = false;
}

function setLoadMoreBusy(busy) {
  historyLoadMore.disabled = busy;
  historyLoadMore.setAttribute("aria-busy", busy ? "true" : "false");
  historyLoadMoreSpinner.hidden = !busy;
  historyLoadMoreArrow.hidden = busy;

  if (busy) {
    historyLoadMoreLabel.textContent = "正在加载…";
  }
}

function updatePagination() {
  const hasMore = typeof nextCursor === "string" && nextCursor.length > 0;

  if (totalRecords > 0) {
    const loadedPart = loadedRecordCount < totalRecords
      ? ` · 已显示 ${loadedRecordCount} 条`
      : "";
    setSummary(`共 ${totalRecords} 条记录 · 按创建时间倒序${loadedPart}`);
    historyProgress.textContent = `已加载 ${loadedRecordCount} / ${totalRecords} 条`;
  } else {
    setSummary("正在同步你的分析记录…");
    historyProgress.textContent = `已加载 ${loadedRecordCount} 条`;
  }

  historyPagination.hidden = false;
  historyLoadMore.hidden = !hasMore;
  historyEnd.hidden = hasMore;

  if (hasMore) {
    historyLoadMoreLabel.textContent = "加载更多";
    historyLoadMore.setAttribute("aria-label", "加载更多历史记录");
  } else {
    historyProgress.hidden = true;
  }

  if (hasMore) {
    historyProgress.hidden = false;
  }
}

function isValidRecordId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function normalizedRecord(rawRecord) {
  if (!rawRecord || typeof rawRecord !== "object" || !isValidRecordId(rawRecord.recordId)) {
    return null;
  }

  const type = typeof rawRecord.type === "string" ? rawRecord.type : "";
  const mappedType = typeMeta[type];
  const typeLabel = mappedType?.label
    || (typeof rawRecord.typeLabel === "string" && rawRecord.typeLabel.trim()
      ? rawRecord.typeLabel.trim()
      : "分析记录");
  const summary = typeof rawRecord.summary === "string"
    ? rawRecord.summary.replace(/\s+/gu, " ").trim()
    : "";

  return {
    recordId: rawRecord.recordId,
    type,
    typeLabel,
    modifier: mappedType?.modifier || "",
    summary: summary || "暂无内容摘要",
    createdAt: typeof rawRecord.createdAt === "string" ? rawRecord.createdAt : "",
    resultUrl: typeof rawRecord.resultUrl === "string" ? rawRecord.resultUrl : "",
  };
}

function formatCreatedAt(value) {
  if (!value) {
    return { label: "时间未知", iso: "" };
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { label: "时间未知", iso: "" };
  }

  return {
    label: dateFormatter.format(date),
    iso: value,
  };
}

function resultPath(record) {
  const fallback = `/results/${record.recordId}`;
  if (!record.resultUrl) {
    return fallback;
  }

  const safePath = safeInternalPath(record.resultUrl);
  return safePath.startsWith("/results/") ? safePath : fallback;
}

function createRecordItem(record) {
  const fragment = historyItemTemplate.content.cloneNode(true);
  const item = fragment.querySelector(".history-item");
  const link = fragment.querySelector(".history-item__link");
  const type = fragment.querySelector(".history-item__type");
  const reference = fragment.querySelector(".history-item__ref");
  const summary = fragment.querySelector(".history-item__summary");
  const time = fragment.querySelector(".history-item__time");
  const createdAt = formatCreatedAt(record.createdAt);

  if (record.modifier) {
    item.classList.add(record.modifier);
  }

  type.textContent = record.typeLabel;
  reference.textContent = `RECORD ${record.recordId}`;
  summary.textContent = record.summary;
  time.textContent = createdAt.label;

  if (createdAt.iso) {
    time.dateTime = createdAt.iso;
    time.title = createdAt.label;
  }

  link.href = resultPath(record);
  link.setAttribute(
    "aria-label",
    `${record.typeLabel}，${record.summary}，创建于 ${createdAt.label}，查看详情`,
  );

  return fragment;
}

function appendRecords(records) {
  const fragment = document.createDocumentFragment();
  let addedCount = 0;

  records.forEach((rawRecord) => {
    const record = normalizedRecord(rawRecord);
    if (!record || renderedRecordIds.has(record.recordId)) {
      return;
    }

    fragment.append(createRecordItem(record));
    renderedRecordIds.add(record.recordId);
    loadedRecordCount += 1;
    addedCount += 1;
  });

  historyList.append(fragment);
  return addedCount;
}

function normalizePageData(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.items)) {
    throw new ApiError("历史记录数据格式异常，请稍后重试", {
      code: "INVALID_RESPONSE",
    });
  }

  if (
    data.nextCursor !== null
    && data.nextCursor !== undefined
    && typeof data.nextCursor !== "string"
  ) {
    throw new ApiError("历史记录分页信息异常，请稍后重试", {
      code: "INVALID_RESPONSE",
    });
  }

  if (!Number.isSafeInteger(data.total) || data.total < 0) {
    throw new ApiError("历史记录数量信息异常，请稍后重试", {
      code: "INVALID_RESPONSE",
    });
  }

  return {
    items: data.items,
    nextCursor: data.nextCursor || null,
    total: data.total,
  };
}

function resetHistoryState() {
  firstPageLoaded = false;
  totalRecords = 0;
  loadedRecordCount = 0;
  nextCursor = null;
  paginationNeedsReset = false;
  renderedRecordIds.clear();
  historyList.replaceChildren();
  hidePaginationError();
  setLoadMoreBusy(false);
  historyProgress.hidden = false;
  historyLoadMore.hidden = false;
  historyEnd.hidden = true;
}

function recordsEndpoint(cursor) {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (cursor) {
    params.set("cursor", cursor);
  }
  return `/api/records?${params.toString()}`;
}

function errorMessage(error, fallback) {
  if (!(error instanceof ApiError)) {
    return fallback;
  }

  if (error.code === "NETWORK_ERROR") {
    return "网络异常，请检查网络后重试";
  }

  if (error.status === 429) {
    const retryAfter = Number.isFinite(error.retryAfter)
      ? `，请在 ${Math.max(1, Math.ceil(error.retryAfter))} 秒后重试`
      : "，请稍后重试";
    return `请求过于频繁${retryAfter}`;
  }

  if (error.code === "INVALID_RESPONSE") {
    return error.message;
  }

  if (error.status >= 500) {
    return "服务暂时不可用，请稍后重试";
  }

  return fallback;
}

function handleSessionError(error) {
  if (!(error instanceof ApiError)) {
    return false;
  }

  if (error.status === 401 || error.code === 40101) {
    redirectToLogin();
    return true;
  }

  if (error.status === 403 && error.code === 40302) {
    redirectToReconsent();
    return true;
  }

  return false;
}

async function loadFirstPage() {
  if (loadingPage) {
    return;
  }

  loadingPage = true;
  resetHistoryState();
  showInitialLoading();

  try {
    const data = normalizePageData(await apiRequest(recordsEndpoint(null)));
    appendRecords(data.items);

    firstPageLoaded = true;
    totalRecords = Math.max(data.total, loadedRecordCount);
    nextCursor = data.nextCursor;

    if (nextCursor && data.items.length === 0) {
      throw new ApiError("历史记录分页信息异常，请稍后重试", {
        code: "INVALID_RESPONSE",
      });
    }

    if (loadedRecordCount === 0) {
      if (data.total > 0) {
        throw new ApiError("历史记录数据格式异常，请稍后重试", {
          code: "INVALID_RESPONSE",
        });
      }

      showEmptyState();
      return;
    }

    showRecordContent();
    updatePagination();
    announce(
      nextCursor
        ? `已加载 ${loadedRecordCount} 条历史记录`
        : `共 ${loadedRecordCount} 条历史记录，已全部加载`,
    );
  } catch (error) {
    if (handleSessionError(error)) {
      return;
    }

    showInitialError(errorMessage(error, "加载失败，请稍后重试"));
  } finally {
    loadingPage = false;
  }
}

async function loadMoreRecords() {
  if (loadingPage || !firstPageLoaded) {
    return;
  }

  if (paginationNeedsReset) {
    loadFirstPage();
    return;
  }

  if (!nextCursor) {
    return;
  }

  const requestedCursor = nextCursor;
  loadingPage = true;
  hidePaginationError();
  setLoadMoreBusy(true);

  try {
    const data = normalizePageData(await apiRequest(recordsEndpoint(requestedCursor)));

    if (data.nextCursor && data.nextCursor === requestedCursor) {
      throw new ApiError("历史记录分页信息异常，请重新加载", {
        code: "INVALID_RESPONSE",
      });
    }

    const addedCount = appendRecords(data.items);
    if (data.nextCursor && addedCount === 0) {
      throw new ApiError("历史记录分页信息异常，请重新加载", {
        code: "INVALID_RESPONSE",
      });
    }

    totalRecords = Math.max(data.total, loadedRecordCount);
    nextCursor = data.nextCursor;
    paginationNeedsReset = false;
    updatePagination();
    announce(
      nextCursor
        ? `已加载 ${loadedRecordCount} 条历史记录`
        : `共 ${loadedRecordCount} 条历史记录，已全部加载，没有更多记录了`,
    );
  } catch (error) {
    if (handleSessionError(error)) {
      return;
    }

    const invalidCursor = error instanceof ApiError
      && (error.status === 400 || error.code === 40001);
    paginationNeedsReset = invalidCursor || (
      error instanceof ApiError && error.code === "INVALID_RESPONSE"
    );

    setLoadMoreBusy(false);
    historyLoadMore.hidden = false;
    historyLoadMoreLabel.textContent = paginationNeedsReset ? "重新加载" : "重试加载";
    historyLoadMore.setAttribute(
      "aria-label",
      paginationNeedsReset ? "从第一页重新加载历史记录" : "重试加载更多历史记录",
    );

    showPaginationError(
      invalidCursor
        ? "记录位置已更新，请从第一页重新加载"
        : errorMessage(error, "加载更多失败，请稍后重试"),
    );
  } finally {
    loadingPage = false;
    if (isVisible(historyLoadMore)) {
      setLoadMoreBusy(false);
    }
  }
}

function initializeHistoryPage(user) {
  activeUser = user;

  if (!historyPage || !historyList || !historyItemTemplate) {
    return;
  }

  loadFirstPage();
}

historyRetryButton.addEventListener("click", loadFirstPage);
historyLoadMore.addEventListener("click", loadMoreRecords);

window.addEventListener("pageshow", (event) => {
  if (event.persisted && activeUser && !loadingPage) {
    loadFirstPage();
  }
});

startAuthenticatedPage({
  onAuthenticated: initializeHistoryPage,
  requirePrivacyConsent: false,
});
