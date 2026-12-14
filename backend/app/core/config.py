from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent
DEVELOPMENT_SESSION_SECRET = "development-only-session-secret-change-before-production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_ROOT / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_env: str = "development"
    database_path: Path = BACKEND_ROOT / "star_dream.db"
    frontend_dir: Path = PROJECT_ROOT / "frontend"
    session_secret: SecretStr = SecretStr(DEVELOPMENT_SESSION_SECRET)
    rate_limit_secret: SecretStr | None = None
    sensitive_data_key: SecretStr | None = None
    encryption_key_version: int = Field(default=1, ge=1)
    current_privacy_version: str = "V1.0"
    cookie_secure: bool = True
    session_ttl_seconds: int = Field(default=604800, ge=60, le=604800)
    max_auth_body_bytes: int = Field(default=16 * 1024, ge=1024, le=1024 * 1024)
    max_analysis_body_bytes: int = Field(default=16 * 1024, ge=1024, le=1024 * 1024)
    deepseek_api_key: SecretStr | None = None
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-chat"
    deepseek_timeout_seconds: float = Field(default=28.0, ge=1.0, le=60.0)
    generation_timeout_seconds: float = Field(default=30.0, ge=1.0, le=60.0)
    generation_stale_seconds: int = Field(default=45, ge=30, le=600)
    allowed_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ]
    )

    @model_validator(mode="after")
    def validate_security_settings(self) -> "Settings":
        self.app_env = self.app_env.strip().lower()
        self.database_path = self.database_path.resolve()
        self.frontend_dir = self.frontend_dir.resolve()
        self.allowed_origins = [
            origin.strip().rstrip("/") for origin in self.allowed_origins if origin.strip()
        ]
        self.deepseek_base_url = self.deepseek_base_url.strip().rstrip("/")
        self.deepseek_model = self.deepseek_model.strip()

        secret = self.session_secret.get_secret_value()
        if len(secret) < 32:
            raise ValueError("SESSION_SECRET 至少需要 32 个字符")

        if self.rate_limit_secret is not None:
            if len(self.rate_limit_secret.get_secret_value()) < 32:
                raise ValueError("RATE_LIMIT_SECRET 至少需要 32 个字符")
        if self.sensitive_data_key is not None:
            if len(self.sensitive_data_key.get_secret_value()) < 32:
                raise ValueError("SENSITIVE_DATA_KEY 至少需要 32 个字符")

        if self.app_env == "production":
            if secret == DEVELOPMENT_SESSION_SECRET:
                raise ValueError("生产环境必须配置独立的 SESSION_SECRET")
            if not self.cookie_secure:
                raise ValueError("生产环境必须启用 COOKIE_SECURE")
            if not self.allowed_origins:
                raise ValueError("生产环境必须配置 ALLOWED_ORIGINS")
            if self.sensitive_data_key is None:
                raise ValueError("生产环境必须配置 SENSITIVE_DATA_KEY")
            if self.deepseek_api_key is None:
                raise ValueError("生产环境必须配置 DEEPSEEK_API_KEY")

        return self

    @property
    def effective_rate_limit_secret(self) -> str:
        if self.rate_limit_secret is not None:
            return self.rate_limit_secret.get_secret_value()
        return f"rate-limit:{self.session_secret.get_secret_value()}"

    @property
    def effective_sensitive_data_key(self) -> str:
        if self.sensitive_data_key is not None:
            return self.sensitive_data_key.get_secret_value()
        return f"development-sensitive-data:{self.session_secret.get_secret_value()}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
