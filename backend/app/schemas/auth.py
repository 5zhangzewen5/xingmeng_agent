from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Any = None
    password: Any = None
    confirm_password: Any = Field(default=None, alias="confirmPassword")
    email: Any = None
    adult_confirmed: Any = Field(default=None, alias="adultConfirmed")
    privacy_consent: Any = Field(default=None, alias="privacyConsent")
    privacy_policy_version: Any = Field(default=None, alias="privacyPolicyVersion")


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Any = None
    password: Any = None


class RegisterView(BaseModel):
    user_id: int = Field(alias="userId")
    username: str
    email: str
    privacy_policy_version: str = Field(alias="privacyPolicyVersion")
    created_at: str = Field(alias="createdAt")


class UserView(BaseModel):
    user_id: int = Field(alias="userId")
    username: str
    email: str
    privacy_policy_version: str = Field(alias="privacyPolicyVersion")
    current_privacy_version: str = Field(alias="currentPrivacyVersion")
    privacy_consent_required: bool = Field(alias="privacyConsentRequired")
    created_at: str = Field(alias="createdAt")


class CsrfView(BaseModel):
    csrf_token: str = Field(alias="csrfToken")


class HealthView(BaseModel):
    status: str
    database: str
    time: str
