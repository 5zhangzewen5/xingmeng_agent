import base64
import binascii
import hashlib
import hmac
import json
import secrets
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from argon2.low_level import Type

from app.core.time import epoch_seconds, utc_now

SESSION_COOKIE_NAME = "__Host-session"
CSRF_COOKIE_NAME = "csrf"

_HASHER = PasswordHasher(
    type=Type.ID,
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)
_DUMMY_PASSWORD_HASH = _HASHER.hash(secrets.token_urlsafe(32))


def hash_password(password: str) -> str:
    return _HASHER.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _HASHER.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def consume_dummy_password_check(password: str) -> None:
    verify_password(password, _DUMMY_PASSWORD_HASH)


def generate_token_id() -> str:
    return secrets.token_urlsafe(32)


def generate_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def csrf_tokens_match(cookie_value: str | None, header_value: str | None) -> bool:
    if not cookie_value or not header_value:
        return False
    if not (20 <= len(cookie_value) <= 128 and 20 <= len(header_value) <= 128):
        return False
    return hmac.compare_digest(cookie_value, header_value)


def is_allowed_origin(origin: str | None, allowed_origins: list[str]) -> bool:
    if not origin:
        return False

    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False

    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
    ):
        return False

    normalized_origin = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    return normalized_origin in allowed_origins


def hash_rate_limit_subject(secret: str, value: str) -> str:
    return hmac.new(secret.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).hexdigest()


def _base64url_encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _base64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(f"{value}{padding}")


@dataclass(frozen=True, slots=True)
class SessionClaims:
    user_id: int
    token_id: str
    issued_at_epoch: int
    expires_at_epoch: int


class SessionTokenSigner:
    def __init__(self, secret: str) -> None:
        self._secret = secret.encode("utf-8")

    def issue(self, *, user_id: int, token_id: str, ttl_seconds: int) -> tuple[str, SessionClaims]:
        now = utc_now()
        claims = SessionClaims(
            user_id=user_id,
            token_id=token_id,
            issued_at_epoch=epoch_seconds(now),
            expires_at_epoch=epoch_seconds(now) + ttl_seconds,
        )
        payload = {
            "sub": claims.user_id,
            "jti": claims.token_id,
            "iat": claims.issued_at_epoch,
            "exp": claims.expires_at_epoch,
        }
        payload_part = _base64url_encode(
            json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        )
        signature = hmac.new(
            self._secret,
            payload_part.encode("ascii"),
            hashlib.sha256,
        ).digest()
        return f"{payload_part}.{_base64url_encode(signature)}", claims

    def verify(self, token: str | None) -> SessionClaims | None:
        if not token or len(token) > 2048:
            return None

        try:
            payload_part, signature_part = token.split(".", 1)
            provided_signature = _base64url_decode(signature_part)
        except (ValueError, UnicodeError, binascii.Error):
            return None

        try:
            expected_signature = hmac.new(
                self._secret,
                payload_part.encode("ascii"),
                hashlib.sha256,
            ).digest()
        except UnicodeError:
            return None
        if not hmac.compare_digest(provided_signature, expected_signature):
            return None

        try:
            payload = json.loads(_base64url_decode(payload_part))
            user_id = payload["sub"]
            token_id = payload["jti"]
            issued_at_epoch = payload["iat"]
            expires_at_epoch = payload["exp"]
        except (
            ValueError,
            TypeError,
            KeyError,
            UnicodeError,
            json.JSONDecodeError,
            binascii.Error,
        ):
            return None

        if (
            not isinstance(user_id, int)
            or not isinstance(token_id, str)
            or not isinstance(issued_at_epoch, int)
            or not isinstance(expires_at_epoch, int)
            or not 16 <= len(token_id) <= 64
            or expires_at_epoch <= issued_at_epoch
            or expires_at_epoch <= int(time.time())
        ):
            return None

        return SessionClaims(
            user_id=user_id,
            token_id=token_id,
            issued_at_epoch=issued_at_epoch,
            expires_at_epoch=expires_at_epoch,
        )
