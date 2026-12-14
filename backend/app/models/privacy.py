from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class PrivacyRequest(Base):
    __tablename__ = "privacy_requests"
    __table_args__ = (
        Index("ix_privacy_requests_contact", "contact_email_hash", "requested_at"),
        Index("ix_privacy_requests_status", "status", "requested_at"),
        Index(
            "ix_privacy_requests_verification_expiry",
            "verification_expires_at",
        ),
        Index(
            "ix_privacy_requests_notification_retry",
            "next_notification_attempt_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[str] = mapped_column(String(36), nullable=False, unique=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    contact_email_ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    contact_email_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    scope: Mapped[str] = mapped_column(Text, nullable=False, default="all")
    verification_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    verification_expires_at: Mapped[str | None] = mapped_column(Text)
    verification_sent_at: Mapped[str | None] = mapped_column(Text)
    verification_send_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    verified_at: Mapped[str | None] = mapped_column(Text)
    status_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    status_token_expires_at: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    requested_at: Mapped[str] = mapped_column(Text, nullable=False)
    processed_at: Mapped[str | None] = mapped_column(Text)
    completed_at: Mapped[str | None] = mapped_column(Text)
    notified_at: Mapped[str | None] = mapped_column(Text)
    notification_attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )
    last_notification_error: Mapped[str | None] = mapped_column(Text)
    next_notification_attempt_at: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False)


class RateLimitEvent(Base):
    __tablename__ = "rate_limit_events"
    __table_args__ = (
        CheckConstraint(
            "scope IN ('login_failure', 'register', 'anonymous_delete')",
            name="ck_rate_limit_events_scope",
        ),
        Index("ix_rate_limit_events_lookup", "scope", "subject_hash", "occurred_at"),
        Index("ix_rate_limit_events_expiry", "expires_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    scope: Mapped[str] = mapped_column(Text, nullable=False)
    subject_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    occurred_at: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[str] = mapped_column(Text, nullable=False)
