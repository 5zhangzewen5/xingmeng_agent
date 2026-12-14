import asyncio
import logging
import re
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes.analysis import router as analysis_router
from app.api.routes.auth import router as auth_router
from app.api.routes.health import router as health_router
from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.db.connection import Database
from app.integrations.deepseek import (
    ConstellationAIClient,
    DeepSeekConstellationClient,
    DeepSeekDreamClient,
    DreamAIClient,
)
from app.repositories.analysis_repository import AnalysisRepository
from app.repositories.auth_repository import AuthRepository
from app.repositories.rate_limit_repository import RateLimitRepository
from app.services.auth_service import AuthService
from app.services.constellation_service import ConstellationService
from app.services.dream_service import DreamService
from app.services.history_service import HistoryService
from app.services.rate_limit_service import RateLimitService

LOGGER = logging.getLogger("star_dream")
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def _request_id(request: Request) -> str:
    supplied = request.headers.get("X-Request-ID")
    if supplied and REQUEST_ID_PATTERN.fullmatch(supplied):
        return supplied
    return str(uuid.uuid4())


def _error_payload(code: int, message: str, data=None) -> dict:
    return {"code": code, "message": message, "data": data}


def create_app(
    settings: Settings | None = None,
    ai_client: ConstellationAIClient | None = None,
    dream_ai_client: DreamAIClient | None = None,
) -> FastAPI:
    active_settings = settings or get_settings()
    database = Database(active_settings.database_path)
    auth_repository = AuthRepository(database)
    rate_limit_repository = RateLimitRepository(database)
    rate_limiter = RateLimitService(
        rate_limit_repository,
        active_settings.effective_rate_limit_secret,
    )
    auth_service = AuthService(
        settings=active_settings,
        repository=auth_repository,
        rate_limiter=rate_limiter,
    )
    active_ai_client = ai_client or DeepSeekConstellationClient(active_settings)
    active_dream_ai_client = dream_ai_client or DeepSeekDreamClient(active_settings)
    analysis_repository = AnalysisRepository(database)
    constellation_service = ConstellationService(
        settings=active_settings,
        repository=analysis_repository,
        ai_client=active_ai_client,
    )
    dream_service = DreamService(
        settings=active_settings,
        repository=analysis_repository,
        ai_client=active_dream_ai_client,
    )
    history_service = HistoryService(
        settings=active_settings,
        repository=analysis_repository,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        database.initialize()
        try:
            deleted_count = await asyncio.to_thread(history_service.cleanup_expired_records)
            if deleted_count:
                LOGGER.info("Deleted %s expired analysis records", deleted_count)
        except Exception:
            LOGGER.exception("Initial history cleanup failed")

        async def cleanup_history_forever() -> None:
            while True:
                await asyncio.sleep(24 * 60 * 60)
                try:
                    deleted_count = await asyncio.to_thread(
                        history_service.cleanup_expired_records
                    )
                    if deleted_count:
                        LOGGER.info("Deleted %s expired analysis records", deleted_count)
                except Exception:
                    LOGGER.exception("Scheduled history cleanup failed")

        cleanup_task = asyncio.create_task(cleanup_history_forever())
        try:
            yield
        finally:
            cleanup_task.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup_task
            database.dispose()

    application = FastAPI(
        title="星梦智能助手 API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/api/docs" if active_settings.app_env != "production" else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if active_settings.app_env != "production" else None,
    )
    application.state.settings = active_settings
    application.state.database = database
    application.state.auth_service = auth_service
    application.state.constellation_service = constellation_service
    application.state.dream_service = dream_service
    application.state.history_service = history_service

    @application.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        request.state.request_id = _request_id(request)
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id

        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"

        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self'; "
            "img-src 'self' data:; object-src 'none'; base-uri 'self'; "
            "frame-ancestors 'none'; form-action 'self'"
        )
        if active_settings.cookie_secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    @application.exception_handler(ApiError)
    async def handle_api_error(request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_payload(exc.code, exc.message, exc.data),
            headers=exc.headers,
        )

    @application.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = []
        for error in exc.errors():
            location = error.get("loc", ())
            field = str(location[-1]) if location else "_request"
            if field in {"body", "query", "path"}:
                field = "_request"
            errors.append({"field": field, "message": "字段格式不正确"})
        return JSONResponse(
            status_code=400,
            content=_error_payload(40001, "参数校验失败", {"errors": errors}),
        )

    @application.exception_handler(StarletteHTTPException)
    async def handle_http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        if request.url.path.startswith("/api/"):
            code = 40401 if exc.status_code == 404 else 40001
            message = "资源不存在" if exc.status_code == 404 else "请求无法处理"
            return JSONResponse(
                status_code=exc.status_code,
                content=_error_payload(code, message),
                headers=exc.headers,
            )
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
            headers=exc.headers,
        )

    @application.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        LOGGER.exception(
            "Unhandled API exception request_id=%s path=%s",
            getattr(request.state, "request_id", "unknown"),
            request.url.path,
        )
        return JSONResponse(
            status_code=500,
            content=_error_payload(50001, "服务内部异常"),
        )

    application.include_router(auth_router)
    application.include_router(analysis_router)
    application.include_router(health_router)
    _mount_frontend(application, active_settings.frontend_dir)
    return application


def _mount_frontend(application: FastAPI, frontend_dir) -> None:
    assets_dir = frontend_dir / "assets"
    if assets_dir.is_dir():
        application.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    page_routes = {
        "/": "index.html",
        "/index.html": "index.html",
        "/login": "login.html",
        "/register": "login.html",
        "/zodiac": "zodiac.html",
        "/dream": "dream.html",
        "/history": "history.html",
    }

    async def serve_page(page_name: str) -> FileResponse:
        target = frontend_dir / page_name
        if not target.is_file():
            raise StarletteHTTPException(status_code=404, detail="页面不存在")
        return FileResponse(target)

    for route, page_name in page_routes.items():
        application.get(route, include_in_schema=False)(_page_route_factory(serve_page, page_name))

    async def serve_result_page(record_id: int) -> FileResponse:
        del record_id
        return await serve_page("results.html")

    application.get("/results/{record_id}", include_in_schema=False)(serve_result_page)


def _page_route_factory(serve_page, page_name: str):
    async def route() -> FileResponse:
        return await serve_page(page_name)

    return route


app = create_app()
