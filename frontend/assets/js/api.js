const JSON_HEADERS = Object.freeze({
  Accept: "application/json",
  "Content-Type": "application/json",
});

let csrfToken = null;
let csrfPromise = null;

export class ApiError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "ApiError";
    this.status = options.status ?? 0;
    this.code = options.code ?? null;
    this.data = options.data ?? null;
    this.retryAfter = options.retryAfter ?? null;
  }
}

function readCookie(name) {
  const prefix = `${name}=`;
  const cookie = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  if (!cookie) {
    return null;
  }

  try {
    return decodeURIComponent(cookie.slice(prefix.length));
  } catch {
    return null;
  }
}

async function readResponsePayload(response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readRetryAfter(response) {
  const rawValue = response.headers.get("Retry-After");
  if (!rawValue) {
    return null;
  }

  const seconds = Number(rawValue);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

async function fetchJson(url, options) {
  try {
    return await fetch(url, {
      ...options,
      credentials: "include",
      cache: "no-store",
      headers: {
        Accept: JSON_HEADERS.Accept,
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError("网络异常，请检查网络后重试", {
      code: "NETWORK_ERROR",
    });
  }
}

export async function ensureCsrf(force = false) {
  if (csrfToken && !force) {
    return csrfToken;
  }

  if (csrfPromise && !force) {
    return csrfPromise;
  }

  if (force) {
    csrfToken = null;
  }

  csrfPromise = (async () => {
    const response = await fetchJson("/api/csrf", {
      method: "GET",
      headers: JSON_HEADERS,
    });
    const payload = await readResponsePayload(response);

    if (!response.ok || payload?.code !== 0) {
      throw new ApiError(payload?.message || "安全校验初始化失败，请刷新页面后重试", {
        status: response.status,
        code: payload?.code ?? null,
        data: payload?.data ?? null,
        retryAfter: readRetryAfter(response),
      });
    }

    const responseToken = payload?.data?.csrfToken;
    const cookieToken = readCookie("csrf");
    csrfToken = typeof responseToken === "string" && responseToken
      ? responseToken
      : cookieToken;

    if (!csrfToken) {
      throw new ApiError("安全校验初始化失败，请刷新页面后重试", {
        status: response.status,
        code: payload?.code ?? null,
      });
    }

    return csrfToken;
  })();

  try {
    return await csrfPromise;
  } finally {
    csrfPromise = null;
  }
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isWriteRequest = method !== "GET" && method !== "HEAD";
  let csrfRetryUsed = false;

  while (true) {
    const headers = {
      ...JSON_HEADERS,
      ...(options.headers || {}),
    };

    if (isWriteRequest) {
      headers["X-CSRF-Token"] = await ensureCsrf(csrfRetryUsed);
    }

    const response = await fetchJson(path, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const payload = await readResponsePayload(response);

    const csrfRejected = response.status === 403 && payload?.code === 40301;
    if (csrfRejected && !csrfRetryUsed) {
      csrfRetryUsed = true;
      continue;
    }

    if (!response.ok || payload?.code !== 0) {
      throw new ApiError(payload?.message || "请求失败，请稍后重试", {
        status: response.status,
        code: payload?.code ?? null,
        data: payload?.data ?? null,
        retryAfter: readRetryAfter(response),
      });
    }

    return payload.data;
  }
}

export function safeInternalPath(rawPath) {
  if (
    typeof rawPath !== "string"
    || rawPath.length === 0
    || rawPath.length > 2048
    || !rawPath.startsWith("/")
    || rawPath.startsWith("//")
    || rawPath.includes("\\")
    || /[\u0000-\u001f\u007f]/u.test(rawPath)
  ) {
    return "/";
  }

  try {
    const url = new URL(rawPath, window.location.origin);
    if (url.origin !== window.location.origin || url.username || url.password) {
      return "/";
    }

    if (url.pathname === "/login" || url.pathname === "/register") {
      return "/";
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
