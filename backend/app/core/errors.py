from collections.abc import Mapping
from typing import Any


class ApiError(Exception):
    def __init__(
        self,
        *,
        status_code: int,
        code: int,
        message: str,
        data: Any = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.data = data
        self.headers = dict(headers or {})


def validation_error(
    errors: list[dict[str, str]],
    *,
    message: str = "参数校验失败",
    status_code: int = 400,
) -> ApiError:
    return ApiError(
        status_code=status_code,
        code=40001,
        message=message,
        data={"errors": errors},
    )


def csrf_error() -> ApiError:
    return ApiError(
        status_code=403,
        code=40301,
        message="安全校验失败，请刷新页面后重试",
    )


def unauthorized_error() -> ApiError:
    return ApiError(
        status_code=401,
        code=40101,
        message="登录状态无效或已过期",
    )


def invalid_credentials_error() -> ApiError:
    return ApiError(
        status_code=401,
        code=40101,
        message="用户名或密码错误",
    )


def rate_limit_error(*, retry_after_seconds: int, reason: str) -> ApiError:
    retry_after_seconds = max(1, int(retry_after_seconds))
    return ApiError(
        status_code=429,
        code=42901,
        message="请求过于频繁，请稍后再试",
        data={"retryAfterSeconds": retry_after_seconds, "reason": reason},
        headers={"Retry-After": str(retry_after_seconds)},
    )
