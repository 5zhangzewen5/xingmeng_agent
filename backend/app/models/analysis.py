from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class AnalysisRecord(Base):
    __tablename__ = "analysis_records"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "idempotency_key",
            name="uq_analysis_records_user_idempotency",
        ),
        CheckConstraint(
            "type IN ('constellation', 'dream')",
            name="ck_analysis_records_type",
        ),
        Index("ix_analysis_records_user_history", "user_id", "created_at", "id"),
        Index("ix_analysis_records_user_expiry", "user_id", "expires_at"),
        Index("ix_analysis_records_type", "type"),
        Index("ix_analysis_records_expiry", "expires_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    type: Mapped[str] = mapped_column(Text, nullable=False)
    input_payload: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    zodiac: Mapped[str | None] = mapped_column(Text)
    report_payload: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    overall_rating: Mapped[str | None] = mapped_column(Text)
    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False)
    ai_model: Mapped[str] = mapped_column(String(64), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(32), nullable=False)
    encryption_key_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    expires_at: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class AnalysisRequest(Base):
    __tablename__ = "analysis_requests"
    __table_args__ = (
        UniqueConstraint("request_id", name="uq_analysis_requests_request_id"),
        UniqueConstraint(
            "user_id",
            "idempotency_key",
            name="uq_analysis_requests_user_idempotency",
        ),
        CheckConstraint(
            "type IN ('constellation', 'dream')",
            name="ck_analysis_requests_type",
        ),
        CheckConstraint(
            "status IN ('processing', 'succeeded', 'failed')",
            name="ck_analysis_requests_status",
        ),
        Index("ix_analysis_requests_user_status", "user_id", "status", "expires_at"),
        Index("ix_analysis_requests_dedupe", "user_id", "type", "request_hash", "created_at"),
        Index("ix_analysis_requests_record", "record_id"),
        Index("ix_analysis_requests_expiry", "expires_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[str] = mapped_column(String(36), nullable=False)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    type: Mapped[str] = mapped_column(Text, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    record_id: Mapped[int | None] = mapped_column(
        ForeignKey("analysis_records.id", ondelete="CASCADE")
    )
    error_code: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[str] = mapped_column(Text, nullable=False)
    finished_at: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[str] = mapped_column(Text, nullable=False)
