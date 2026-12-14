from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError

from app.db.connection import Database
from app.models import AnalysisRecord, AnalysisRequest


@dataclass(frozen=True, slots=True)
class ClaimCreated:
    request_id: str


@dataclass(frozen=True, slots=True)
class ClaimSucceeded:
    record_id: int


@dataclass(frozen=True, slots=True)
class ClaimProcessing:
    request_id: str


@dataclass(frozen=True, slots=True)
class ClaimQuotaExceeded:
    retry_after_seconds: int
    reason: str


class IdempotencyConflictError(Exception):
    pass


class AnalysisRepository:
    def __init__(self, database: Database) -> None:
        self.database = database

    @staticmethod
    def _map_existing_request(
        request: AnalysisRequest,
    ) -> ClaimCreated | ClaimSucceeded | ClaimProcessing:
        if request.status == "succeeded" and request.record_id is not None:
            return ClaimSucceeded(record_id=request.record_id)
        return ClaimProcessing(request_id=request.request_id)

    @staticmethod
    def _retry_after(oldest_created_at: str, window_seconds: int, now: datetime) -> int:
        oldest = datetime.fromisoformat(oldest_created_at.replace("Z", "+00:00"))
        return max(1, int(window_seconds - (now - oldest).total_seconds() + 0.999))

    def claim_generation(
        self,
        *,
        user_id: int,
        analysis_type: str,
        idempotency_key: str,
        request_hash: str,
        now: datetime,
        now_iso: str,
        stale_before: str,
        dedupe_since: str,
        hour_since: str,
        day_since: str,
        request_expires_at: str,
        hourly_limit: int,
        daily_limit: int,
    ) -> ClaimCreated | ClaimSucceeded | ClaimProcessing | ClaimQuotaExceeded:
        session = self.database.new_session()
        try:
            with session.begin():
                session.execute(
                    update(AnalysisRequest)
                    .where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.status == "processing",
                        AnalysisRequest.updated_at <= stale_before,
                    )
                    .values(
                        status="failed",
                        error_code="timeout",
                        finished_at=now_iso,
                        updated_at=now_iso,
                    )
                )

                existing = session.scalar(
                    select(AnalysisRequest).where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.idempotency_key == idempotency_key,
                    )
                )
                if existing is not None:
                    if existing.request_hash != request_hash:
                        raise IdempotencyConflictError
                    if existing.status == "succeeded" and existing.record_id is not None:
                        return ClaimSucceeded(record_id=existing.record_id)
                    if existing.status == "processing":
                        return ClaimProcessing(request_id=existing.request_id)

                    active_other = session.scalar(
                        select(AnalysisRequest.id)
                        .where(
                            AnalysisRequest.user_id == user_id,
                            AnalysisRequest.status == "processing",
                            AnalysisRequest.id != existing.id,
                            AnalysisRequest.expires_at > now_iso,
                        )
                        .limit(1)
                    )
                    if active_other is not None:
                        return ClaimQuotaExceeded(
                            retry_after_seconds=1,
                            reason="concurrent_limit",
                        )

                    existing.status = "processing"
                    existing.record_id = None
                    existing.error_code = None
                    existing.finished_at = None
                    existing.updated_at = now_iso
                    existing.expires_at = request_expires_at
                    return ClaimCreated(request_id=existing.request_id)

                duplicate = session.scalar(
                    select(AnalysisRequest)
                    .where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.type == analysis_type,
                        AnalysisRequest.request_hash == request_hash,
                        AnalysisRequest.created_at > dedupe_since,
                        AnalysisRequest.expires_at > now_iso,
                        AnalysisRequest.status.in_(("processing", "succeeded")),
                    )
                    .order_by(AnalysisRequest.created_at.desc(), AnalysisRequest.id.desc())
                    .limit(1)
                )
                if duplicate is not None:
                    return self._map_existing_request(duplicate)

                active_request = session.scalar(
                    select(AnalysisRequest.id)
                    .where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.status == "processing",
                        AnalysisRequest.expires_at > now_iso,
                    )
                    .limit(1)
                )
                if active_request is not None:
                    return ClaimQuotaExceeded(
                        retry_after_seconds=1,
                        reason="concurrent_limit",
                    )

                hourly_count = session.scalar(
                    select(func.count(AnalysisRequest.id)).where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.type == analysis_type,
                        AnalysisRequest.created_at > hour_since,
                    )
                )
                if hourly_count is not None and hourly_count >= hourly_limit:
                    oldest = session.scalar(
                        select(func.min(AnalysisRequest.created_at)).where(
                            AnalysisRequest.user_id == user_id,
                            AnalysisRequest.type == analysis_type,
                            AnalysisRequest.created_at > hour_since,
                        )
                    )
                    return ClaimQuotaExceeded(
                        retry_after_seconds=self._retry_after(oldest, 3600, now),
                        reason="hourly_limit",
                    )

                daily_count = session.scalar(
                    select(func.count(AnalysisRequest.id)).where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.type == analysis_type,
                        AnalysisRequest.created_at > day_since,
                    )
                )
                if daily_count is not None and daily_count >= daily_limit:
                    oldest = session.scalar(
                        select(func.min(AnalysisRequest.created_at)).where(
                            AnalysisRequest.user_id == user_id,
                            AnalysisRequest.type == analysis_type,
                            AnalysisRequest.created_at > day_since,
                        )
                    )
                    return ClaimQuotaExceeded(
                        retry_after_seconds=self._retry_after(oldest, 24 * 3600, now),
                        reason="daily_limit",
                    )

                request = AnalysisRequest(
                    request_id=str(uuid4()),
                    user_id=user_id,
                    type=analysis_type,
                    idempotency_key=idempotency_key,
                    request_hash=request_hash,
                    status="processing",
                    record_id=None,
                    error_code=None,
                    created_at=now_iso,
                    finished_at=None,
                    updated_at=now_iso,
                    expires_at=request_expires_at,
                )
                session.add(request)
                session.flush()
                return ClaimCreated(request_id=request.request_id)
        except IntegrityError:
            with self.database.new_session() as session:
                request = session.scalar(
                    select(AnalysisRequest).where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.idempotency_key == idempotency_key,
                    )
                )
                if request is None:
                    raise
                if request.request_hash != request_hash:
                    raise IdempotencyConflictError from None
                return self._map_existing_request(request)
        finally:
            session.close()

    def complete_generation(
        self,
        *,
        user_id: int,
        request_id: str,
        analysis_type: str,
        input_payload: bytes,
        report_payload: bytes,
        zodiac: str | None,
        overall_rating: str | None,
        idempotency_key: str,
        ai_model: str,
        prompt_version: str,
        encryption_key_version: int,
        expires_at: str,
        now_iso: str,
    ) -> int:
        with self.database.new_session() as session:
            with session.begin():
                request = session.scalar(
                    select(AnalysisRequest).where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.request_id == request_id,
                        AnalysisRequest.status == "processing",
                    )
                )
                if request is None:
                    raise RuntimeError("生成请求状态已失效")

                record = AnalysisRecord(
                    user_id=user_id,
                    type=analysis_type,
                    input_payload=input_payload,
                    zodiac=zodiac,
                    report_payload=report_payload,
                    overall_rating=overall_rating,
                    idempotency_key=idempotency_key,
                    ai_model=ai_model,
                    prompt_version=prompt_version,
                    encryption_key_version=encryption_key_version,
                    expires_at=expires_at,
                    created_at=now_iso,
                )
                session.add(record)
                session.flush()

                request.status = "succeeded"
                request.record_id = record.id
                request.error_code = None
                request.finished_at = now_iso
                request.updated_at = now_iso
                return record.id

    def fail_generation(
        self,
        *,
        user_id: int,
        request_id: str,
        error_code: str,
        now_iso: str,
    ) -> None:
        with self.database.new_session() as session:
            with session.begin():
                session.execute(
                    update(AnalysisRequest)
                    .where(
                        AnalysisRequest.user_id == user_id,
                        AnalysisRequest.request_id == request_id,
                        AnalysisRequest.status == "processing",
                    )
                    .values(
                        status="failed",
                        record_id=None,
                        error_code=error_code,
                        finished_at=now_iso,
                        updated_at=now_iso,
                    )
                )

    def get_request(self, *, user_id: int, request_id: str, now_iso: str) -> AnalysisRequest | None:
        with self.database.new_session() as session:
            return session.scalar(
                select(AnalysisRequest).where(
                    AnalysisRequest.user_id == user_id,
                    AnalysisRequest.request_id == request_id,
                    AnalysisRequest.expires_at > now_iso,
                )
            )

    def get_record(self, *, user_id: int, record_id: int, now_iso: str) -> AnalysisRecord | None:
        with self.database.new_session() as session:
            return session.scalar(
                select(AnalysisRecord).where(
                    AnalysisRecord.id == record_id,
                    AnalysisRecord.user_id == user_id,
                    AnalysisRecord.expires_at > now_iso,
                )
            )

    def list_records(
        self,
        *,
        user_id: int,
        now_iso: str,
        cursor_created_at: str | None,
        cursor_id: int | None,
        limit: int,
    ) -> tuple[list[AnalysisRecord], int]:
        with self.database.new_session() as session:
            base_conditions = (
                AnalysisRecord.user_id == user_id,
                AnalysisRecord.expires_at > now_iso,
            )
            total = (
                session.scalar(select(func.count(AnalysisRecord.id)).where(*base_conditions)) or 0
            )
            statement = select(AnalysisRecord).where(*base_conditions)
            if cursor_created_at is not None and cursor_id is not None:
                statement = statement.where(
                    or_(
                        AnalysisRecord.created_at < cursor_created_at,
                        (
                            (AnalysisRecord.created_at == cursor_created_at)
                            & (AnalysisRecord.id < cursor_id)
                        ),
                    )
                )
            records = list(
                session.scalars(
                    statement.order_by(
                        AnalysisRecord.created_at.desc(),
                        AnalysisRecord.id.desc(),
                    ).limit(limit + 1)
                )
            )
            return records, total

    def cleanup_expired_records(self, *, now_iso: str, batch_size: int = 500) -> int:
        if not 1 <= batch_size <= 500:
            raise ValueError("batch_size must be between 1 and 500")

        deleted_count = 0
        while True:
            with self.database.new_session() as session:
                with session.begin():
                    record_ids = list(
                        session.scalars(
                            select(AnalysisRecord.id)
                            .where(AnalysisRecord.expires_at <= now_iso)
                            .order_by(AnalysisRecord.expires_at, AnalysisRecord.id)
                            .limit(batch_size)
                        )
                    )
                    if not record_ids:
                        break
                    result = session.execute(
                        delete(AnalysisRecord).where(AnalysisRecord.id.in_(record_ids))
                    )
                    deleted_count += result.rowcount or 0
        return deleted_count
