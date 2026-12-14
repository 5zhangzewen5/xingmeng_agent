from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import get_auth_service, get_settings
from app.api.helpers import parse_json_body, validate_request_model, validate_same_origin_and_csrf
from app.core.config import Settings
from app.core.errors import validation_error
from app.core.security import SESSION_COOKIE_NAME
from app.schemas.analysis import (
    ConstellationRecordDetail,
    ConstellationRequest,
    DreamRecordDetail,
    DreamRequest,
    GenerationResult,
    GenerationStatusView,
    RecordListPage,
)
from app.schemas.common import ApiEnvelope
from app.services.auth_service import AuthService
from app.services.constellation_service import ConstellationService, validate_idempotency_key
from app.services.dream_service import DreamService
from app.services.history_service import HistoryService

router = APIRouter(prefix="/api", tags=["分析"])

AuthServiceDependency = Annotated[AuthService, Depends(get_auth_service)]
SettingsDependency = Annotated[Settings, Depends(get_settings)]


def _analysis_service(request: Request) -> ConstellationService:
    return request.app.state.constellation_service


def _dream_service(request: Request) -> DreamService:
    return request.app.state.dream_service


def _history_service(request: Request) -> HistoryService:
    return request.app.state.history_service


AnalysisServiceDependency = Annotated[ConstellationService, Depends(_analysis_service)]
DreamServiceDependency = Annotated[DreamService, Depends(_dream_service)]
HistoryServiceDependency = Annotated[HistoryService, Depends(_history_service)]


def _authenticate(request: Request, auth_service: AuthService):
    return auth_service.authenticate_session(request.cookies.get(SESSION_COOKIE_NAME))


def _validate_uuid(value: str, *, field: str) -> str:
    try:
        parsed = UUID(value)
    except (ValueError, AttributeError) as exc:
        raise validation_error([{"field": field, "message": "UUID 格式不正确"}]) from exc
    if str(parsed) != value:
        raise validation_error([{"field": field, "message": "UUID 格式不正确"}])
    return value


@router.post(
    "/analysis/constellation",
    response_model=ApiEnvelope[GenerationResult],
)
async def generate_constellation(
    request: Request,
    auth_service: AuthServiceDependency,
    analysis_service: AnalysisServiceDependency,
    settings: SettingsDependency,
) -> dict:
    validate_same_origin_and_csrf(request, settings)
    context = _authenticate(request, auth_service)
    payload = validate_request_model(
        ConstellationRequest,
        await parse_json_body(request, max_bytes=settings.max_analysis_body_bytes),
    )
    idempotency_key = validate_idempotency_key(request.headers.get("Idempotency-Key"))
    data = await analysis_service.generate(
        user=context.user,
        payload=payload,
        idempotency_key=idempotency_key,
    )
    return {"code": 0, "message": "ok", "data": data}


@router.post(
    "/analysis/dream",
    response_model=ApiEnvelope[GenerationResult],
)
async def generate_dream(
    request: Request,
    auth_service: AuthServiceDependency,
    dream_service: DreamServiceDependency,
    settings: SettingsDependency,
) -> dict:
    validate_same_origin_and_csrf(request, settings)
    context = _authenticate(request, auth_service)
    payload = validate_request_model(
        DreamRequest,
        await parse_json_body(request, max_bytes=settings.max_analysis_body_bytes),
    )
    idempotency_key = validate_idempotency_key(request.headers.get("Idempotency-Key"))
    data = await dream_service.generate(
        user=context.user,
        payload=payload,
        idempotency_key=idempotency_key,
    )
    return {"code": 0, "message": "ok", "data": data}


@router.get(
    "/analysis/requests/{request_id}",
    response_model=ApiEnvelope[GenerationStatusView],
    response_model_exclude_none=True,
)
async def get_generation_status(
    request_id: str,
    request: Request,
    auth_service: AuthServiceDependency,
    analysis_service: AnalysisServiceDependency,
) -> dict:
    context = _authenticate(request, auth_service)
    canonical_request_id = _validate_uuid(request_id, field="requestId")
    data = analysis_service.get_generation_status(
        user=context.user,
        request_id=canonical_request_id,
    )
    return {"code": 0, "message": "ok", "data": data}


@router.get(
    "/records",
    response_model=ApiEnvelope[RecordListPage],
)
async def list_records(
    request: Request,
    auth_service: AuthServiceDependency,
    history_service: HistoryServiceDependency,
    cursor: str | None = None,
    limit: int = Query(default=10),
) -> dict:
    context = _authenticate(request, auth_service)
    data = history_service.list_records(
        user=context.user,
        cursor=cursor,
        limit=limit,
    )
    return {"code": 0, "message": "ok", "data": data}


@router.get(
    "/records/{record_id}",
    response_model=ApiEnvelope[ConstellationRecordDetail | DreamRecordDetail],
)
async def get_record_detail(
    record_id: int,
    request: Request,
    auth_service: AuthServiceDependency,
    history_service: HistoryServiceDependency,
) -> dict:
    context = _authenticate(request, auth_service)
    data = history_service.get_record_detail(
        user=context.user,
        record_id=record_id,
    )
    return {"code": 0, "message": "ok", "data": data}
