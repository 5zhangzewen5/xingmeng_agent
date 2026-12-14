from dataclasses import dataclass

from sqlalchemy import delete, select

from app.db.connection import Database
from app.models import RateLimitEvent


@dataclass(frozen=True, slots=True)
class RegistrationLimitDenial:
    oldest_occurred_at: str
    reason: str


class RateLimitRepository:
    def __init__(self, database: Database) -> None:
        self.database = database

    def delete_expired(self, now: str) -> None:
        with self.database.new_session() as session:
            with session.begin():
                session.execute(delete(RateLimitEvent).where(RateLimitEvent.expires_at <= now))

    def count_events(
        self,
        *,
        scope: str,
        subject_hashes: list[str],
        occurred_after: str,
    ) -> dict[str, list[str]]:
        if not subject_hashes:
            return {}

        with self.database.new_session() as session:
            rows = session.execute(
                select(
                    RateLimitEvent.subject_hash,
                    RateLimitEvent.occurred_at,
                )
                .where(
                    RateLimitEvent.scope == scope,
                    RateLimitEvent.subject_hash.in_(subject_hashes),
                    RateLimitEvent.occurred_at > occurred_after,
                )
                .order_by(RateLimitEvent.occurred_at.asc())
            ).all()

        grouped: dict[str, list[str]] = {subject_hash: [] for subject_hash in subject_hashes}
        for subject_hash, occurred_at in rows:
            grouped[subject_hash].append(occurred_at)
        return grouped

    def insert_events(
        self,
        events: list[tuple[str, str, str, str]],
    ) -> None:
        if not events:
            return
        with self.database.new_session() as session:
            with session.begin():
                session.add_all(
                    [
                        RateLimitEvent(
                            scope=scope,
                            subject_hash=subject_hash,
                            occurred_at=occurred_at,
                            expires_at=expires_at,
                        )
                        for scope, subject_hash, occurred_at, expires_at in events
                    ]
                )

    def consume_registration_attempt(
        self,
        *,
        subject_hashes: list[str],
        now: str,
        hourly_since: str,
        daily_since: str,
        expires_at: str,
        hourly_limit: int,
        daily_limit: int,
    ) -> RegistrationLimitDenial | None:
        if not subject_hashes:
            return None

        with self.database.new_session() as session:
            with session.begin():
                session.execute(delete(RateLimitEvent).where(RateLimitEvent.expires_at <= now))
                rows = session.execute(
                    select(
                        RateLimitEvent.subject_hash,
                        RateLimitEvent.occurred_at,
                    )
                    .where(
                        RateLimitEvent.scope == "register",
                        RateLimitEvent.subject_hash.in_(subject_hashes),
                        RateLimitEvent.occurred_at > daily_since,
                    )
                    .order_by(RateLimitEvent.occurred_at.asc())
                ).all()

                occurred_by_subject: dict[str, list[str]] = {
                    subject_hash: [] for subject_hash in subject_hashes
                }
                for subject_hash, occurred_at in rows:
                    occurred_by_subject[subject_hash].append(occurred_at)

                for subject_hash in subject_hashes:
                    occurred_values = occurred_by_subject[subject_hash]
                    hourly_values = [
                        occurred_at for occurred_at in occurred_values if occurred_at > hourly_since
                    ]
                    if len(hourly_values) >= hourly_limit:
                        return RegistrationLimitDenial(
                            oldest_occurred_at=hourly_values[0],
                            reason="hourly_limit",
                        )
                    if len(occurred_values) >= daily_limit:
                        return RegistrationLimitDenial(
                            oldest_occurred_at=occurred_values[0],
                            reason="daily_limit",
                        )

                session.add_all(
                    [
                        RateLimitEvent(
                            scope="register",
                            subject_hash=subject_hash,
                            occurred_at=now,
                            expires_at=expires_at,
                        )
                        for subject_hash in subject_hashes
                    ]
                )
        return None

    def clear_login_failures(self, *, subject_hash: str) -> None:
        with self.database.new_session() as session:
            with session.begin():
                session.execute(
                    delete(RateLimitEvent).where(
                        RateLimitEvent.scope == "login_failure",
                        RateLimitEvent.subject_hash == subject_hash,
                    )
                )
