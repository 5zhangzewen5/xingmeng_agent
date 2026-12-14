from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import get_auth_service, get_settings
from app.api.helpers import (
    client_metadata,
    parse_json_body,
    validate_request_model,
    validate_same_origin_and_csrf,
)
from app.core.config import Settings
from app.core.security import (
    CSRF_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    generate_csrf_token,
)
from app.schemas.auth import (
    CsrfView,
    LoginRequest,
    RegisterRequest,
    RegisterView,
    UserView,
)
from app.schemas.common import ApiEnvelope
from app.services.auth_service import AuthService

router = APIRouter(prefix="/api", tags=["认证"])

AuthServiceDependency = Annotated[AuthService, Depends(get_auth_service)]
SettingsDependency = Annotated[Settings, Depends(get_settings)]


def _set_csrf_cookie(response: Response, *, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=token,
        max_age=None,
        path="/",
        secure=settings.cookie_secure,
        httponly=False,
        samesite="lax",
    )


def _delete_csrf_cookie(response: Response, settings: Settings) -> None:
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value="",
        max_age=0,
        expires=0,
        path="/",
        secure=settings.cookie_secure,
        httponly=False,
        samesite="lax",
    )


def _set_session_cookie(response: Response, *, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=settings.session_ttl_seconds,
        path="/",
        secure=settings.cookie_secure,
        httponly=True,
        samesite="lax",
    )


def _delete_session_cookie(response: Response, settings: Settings) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value="",
        max_age=0,
        expires=0,
        path="/",
        secure=settings.cookie_secure,
        httponly=True,
        samesite="lax",
    )


@router.get("/csrf", response_model=ApiEnvelope[CsrfView])
async def get_csrf_token(
    response: Response,
    settings: SettingsDependency,
) -> dict:
    token = generate_csrf_token()
    _set_csrf_cookie(response, token=token, settings=settings)
    return {
        "code": 0,
        "message": "ok",
        "data": {"csrfToken": token},
    }


@router.post(
    "/auth/register",
    response_model=ApiEnvelope[RegisterView],
    status_code=201,
)
async def register(
    request: Request,
    auth_service: AuthServiceDependency,
    settings: SettingsDependency,
) -> dict:
    validate_same_origin_and_csrf(request, settings)
    payload = validate_request_model(
        RegisterRequest,
        await parse_json_body(request, max_bytes=settings.max_auth_body_bytes),
    )
    client_ip, user_agent = client_metadata(request)
    data = auth_service.register(
        payload,
        client_ip=client_ip,
        user_agent=user_agent,
    )
    return {"code": 0, "message": "ok", "data": data}


@router.post("/auth/login", response_model=ApiEnvelope[UserView])
async def login(
    request: Request,
    response: Response,
    auth_service: AuthServiceDependency,
    settings: SettingsDependency,
) -> dict:
    validate_same_origin_and_csrf(request, settings)
    payload = validate_request_model(
        LoginRequest,
        await parse_json_body(request, max_bytes=settings.max_auth_body_bytes),
    )
    client_ip, user_agent = client_metadata(request)
    result = auth_service.login(
        payload,
        client_ip=client_ip,
        user_agent=user_agent,
    )

    _set_session_cookie(response, token=result.session_token, settings=settings)
    rotated_csrf_token = generate_csrf_token()
    _set_csrf_cookie(response, token=rotated_csrf_token, settings=settings)
    return {
        "code": 0,
        "message": "ok",
        "data": auth_service.user_view(result.context.user),
    }


@router.post("/auth/logout", response_model=ApiEnvelope[None])
async def logout(
    request: Request,
    response: Response,
    auth_service: AuthServiceDependency,
    settings: SettingsDependency,
) -> dict:
    validate_same_origin_and_csrf(request, settings)
    context = auth_service.authenticate_session(request.cookies.get(SESSION_COOKIE_NAME))
    auth_service.logout(context)
    _delete_session_cookie(response, settings)
    _delete_csrf_cookie(response, settings)
    return {"code": 0, "message": "ok", "data": None}


@router.get("/auth/me", response_model=ApiEnvelope[UserView])
async def get_current_user(
    request: Request,
    auth_service: AuthServiceDependency,
) -> dict:
    context = auth_service.authenticate_session(request.cookies.get(SESSION_COOKIE_NAME))
    return {
        "code": 0,
        "message": "ok",
        "data": auth_service.user_view(context.user),
    }
