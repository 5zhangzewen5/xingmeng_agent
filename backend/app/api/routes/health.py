from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.errors import ApiError
from app.core.time import to_iso8601, utc_now
from app.schemas.auth import HealthView
from app.schemas.common import ApiEnvelope

router = APIRouter(prefix="/api", tags=["运维"])


def get_database_health(request: Request) -> bool:
    return request.app.state.database.is_healthy()


@router.get("/health", response_model=ApiEnvelope[HealthView])
async def health(
    database_healthy: Annotated[bool, Depends(get_database_health)],
) -> dict:
    if not database_healthy:
        raise ApiError(
            status_code=503,
            code=50001,
            message="服务不可用",
        )
    return {
        "code": 0,
        "message": "ok",
        "data": {
            "status": "ok",
            "database": "ok",
            "time": to_iso8601(utc_now()),
        },
    }
