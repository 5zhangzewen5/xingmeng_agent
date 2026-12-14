import json
from typing import Any

from fastapi import Request
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.core.errors import csrf_error, validation_error
from app.core.security import (
    CSRF_COOKIE_NAME,
    csrf_tokens_match,
    is_allowed_origin,
)


def validate_same_origin_and_csrf(request: Request, settings: Settings) -> None:
    origin = request.headers.get("Origin")
    if not is_allowed_origin(origin, settings.allowed_origins):
        raise csrf_error()

    cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
    header_token = request.headers.get("X-CSRF-Token")
    if not csrf_tokens_match(cookie_token, header_token):
        raise csrf_error()


async def parse_json_body(request: Request, *, max_bytes: int) -> dict[str, Any]:
    content_type = request.headers.get("Content-Type", "")
    media_type = content_type.split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        raise validation_error([{"field": "_request", "message": "请求必须使用 application/json"}])

    content_length = request.headers.get("Content-Length")
    if content_length is not None:
        try:
            if int(content_length) > max_bytes:
                raise validation_error(
                    [{"field": "_request", "message": "请求体过大"}],
                    status_code=413,
                )
        except ValueError as exc:
            raise validation_error(
                [{"field": "_request", "message": "Content-Length 格式不正确"}]
            ) from exc

    body = await request.body()
    if not body:
        raise validation_error([{"field": "_request", "message": "请求体不能为空"}])
    if len(body) > max_bytes:
        raise validation_error(
            [{"field": "_request", "message": "请求体过大"}],
            status_code=413,
        )

    try:
        payload = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise validation_error([{"field": "_request", "message": "请求体不是有效的 JSON"}]) from exc

    if not isinstance(payload, dict):
        raise validation_error([{"field": "_request", "message": "请求体必须是 JSON 对象"}])
    return payload


def validate_request_model[RequestModel: BaseModel](
    model_type: type[RequestModel],
    payload: dict[str, Any],
) -> RequestModel:
    try:
        return model_type.model_validate(payload)
    except ValidationError as exc:
        errors: list[dict[str, str]] = []
        for error in exc.errors():
            location = error.get("loc", ())
            field = str(location[0]) if location else "_request"
            if error.get("type") == "extra_forbidden":
                message = "请求包含不支持的字段"
            else:
                message = "字段格式不正确"
            errors.append({"field": field, "message": message})
        raise validation_error(errors) from exc


def client_metadata(request: Request) -> tuple[str, str]:
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("User-Agent", "")
    return client_ip, user_agent
