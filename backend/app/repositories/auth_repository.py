from dataclasses import dataclass

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.db.connection import Database
from app.models import AuthSession, User


@dataclass(frozen=True, slots=True)
class UserConflicts:
    username: bool
    email: bool


class AuthRepository:
    def __init__(self, database: Database) -> None:
        self.database = database

    @staticmethod
    def _find_conflicts(
        session,
        *,
        username_normalized: str,
        email_normalized: str,
    ) -> UserConflicts:
        username_conflict = session.scalar(
            select(User.id).where(User.username_normalized == username_normalized).limit(1)
        )
        email_conflict = session.scalar(
            select(User.id).where(User.email_normalized == email_normalized).limit(1)
        )
        return UserConflicts(
            username=username_conflict is not None,
            email=email_conflict is not None,
        )

    def find_by_normalized_username(self, normalized_username: str) -> User | None:
        with self.database.new_session() as session:
            return session.scalar(
                select(User).where(User.username_normalized == normalized_username)
            )

    def create_user(
        self,
        *,
        username: str,
        username_normalized: str,
        password_hash: str,
        email: str,
        email_normalized: str,
        privacy_policy_version: str,
        now: str,
    ) -> tuple[User | None, UserConflicts | None]:
        session = self.database.new_session()
        try:
            with session.begin():
                conflicts = self._find_conflicts(
                    session,
                    username_normalized=username_normalized,
                    email_normalized=email_normalized,
                )
                if conflicts.username or conflicts.email:
                    return None, conflicts

                user = User(
                    username=username,
                    username_normalized=username_normalized,
                    password_hash=password_hash,
                    email=email,
                    email_normalized=email_normalized,
                    privacy_policy_version=privacy_policy_version,
                    adult_confirmed_at=now,
                    privacy_consented_at=now,
                    status="active",
                    disabled_at=None,
                    created_at=now,
                    updated_at=now,
                )
                session.add(user)
                session.flush()
            return user, None
        except IntegrityError:
            with self.database.new_session() as conflict_session:
                conflicts = self._find_conflicts(
                    conflict_session,
                    username_normalized=username_normalized,
                    email_normalized=email_normalized,
                )
            return None, conflicts
        finally:
            session.close()

    def create_session(
        self,
        *,
        user_id: int,
        token_id: str,
        issued_at: str,
        expires_at: str,
        device_info: str | None,
    ) -> None:
        with self.database.new_session() as session:
            with session.begin():
                session.add(
                    AuthSession(
                        user_id=user_id,
                        token_id=token_id,
                        issued_at=issued_at,
                        expires_at=expires_at,
                        revoked_at=None,
                        device_info=device_info,
                        last_seen_at=None,
                    )
                )

    def find_user_for_session(
        self,
        *,
        user_id: int,
        token_id: str,
        now: str,
    ) -> User | None:
        with self.database.new_session() as session:
            return session.scalar(
                select(User)
                .join(AuthSession, AuthSession.user_id == User.id)
                .where(
                    AuthSession.token_id == token_id,
                    AuthSession.user_id == user_id,
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > now,
                    User.status == "active",
                )
            )

    def revoke_session(self, *, user_id: int, token_id: str, revoked_at: str) -> bool:
        with self.database.new_session() as session:
            with session.begin():
                result = session.execute(
                    update(AuthSession)
                    .where(
                        AuthSession.token_id == token_id,
                        AuthSession.user_id == user_id,
                        AuthSession.revoked_at.is_(None),
                        AuthSession.expires_at > revoked_at,
                    )
                    .values(revoked_at=revoked_at)
                )
                return result.rowcount == 1
