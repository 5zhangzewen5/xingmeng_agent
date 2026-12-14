from typing import Any

from pydantic import BaseModel, ConfigDict, Field, StrictInt


class ConstellationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    birth_date: Any = Field(default=None, alias="birthDate")
    birth_place: Any = Field(default=None, alias="birthPlace")
    gender: Any = None
    relationship_status: Any = Field(default=None, alias="relationshipStatus")
    occupation: Any = None
    focus: Any = None


class DreamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dream_content: Any = Field(default=None, alias="dreamContent")
    dream_time: Any = Field(default=None, alias="dreamTime")
    dream_time_note: Any = Field(default=None, alias="dreamTimeNote")
    gender: Any = None
    age_range: Any = Field(default=None, alias="ageRange")
    occupation: Any = None
    recent_state: Any = Field(default=None, alias="recentState")
    focus: Any = None


class FortuneReport(BaseModel):
    career: str
    love: str
    health: str


class ConstellationReport(BaseModel):
    zodiac: str
    personality: str
    fortune: FortuneReport
    lucky_color: str = Field(alias="luckyColor")
    lucky_number: StrictInt = Field(alias="luckyNumber", ge=1, le=99)
    advice: str


class DreamInterpretations(BaseModel):
    model_config = ConfigDict(extra="forbid")

    career: str
    love: str
    health: str


class DreamReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    core_meaning: str = Field(alias="coreMeaning")
    interpretations: DreamInterpretations
    advice: list[str]
    overall: str
    overall_label: str = Field(alias="overallLabel")
    overall_summary: str = Field(alias="overallSummary")


class ConstellationInputView(BaseModel):
    birth_date: str = Field(alias="birthDate")
    birth_place: str = Field(alias="birthPlace")
    gender: str
    relationship_status: str = Field(alias="relationshipStatus")
    occupation: str
    focus: str


class DreamInputView(BaseModel):
    dream_content: str = Field(alias="dreamContent")
    dream_time: str = Field(alias="dreamTime")
    dream_time_note: str | None = Field(default=None, alias="dreamTimeNote")
    gender: str
    age_range: str = Field(alias="ageRange")
    occupation: str
    recent_state: str = Field(alias="recentState")
    focus: str


class GenerationResult(BaseModel):
    record_id: int = Field(alias="recordId")
    result_url: str = Field(alias="resultUrl")


class GenerationStatusView(BaseModel):
    request_id: str = Field(alias="requestId")
    status: str
    retry_after_seconds: int | None = Field(default=None, alias="retryAfterSeconds")
    record_id: int | None = Field(default=None, alias="recordId")
    result_url: str | None = Field(default=None, alias="resultUrl")
    error_code: int | None = Field(default=None, alias="errorCode")
    message: str | None = None


class ConstellationRecordDetail(BaseModel):
    record_id: int = Field(alias="recordId")
    type: str
    type_label: str = Field(alias="typeLabel")
    input: ConstellationInputView
    report: ConstellationReport
    created_at: str = Field(alias="createdAt")
    expires_at: str = Field(alias="expiresAt")


class DreamRecordDetail(BaseModel):
    record_id: int = Field(alias="recordId")
    type: str
    type_label: str = Field(alias="typeLabel")
    input: DreamInputView
    report: DreamReport
    created_at: str = Field(alias="createdAt")
    expires_at: str = Field(alias="expiresAt")


class RecordListItem(BaseModel):
    record_id: int = Field(alias="recordId")
    type: str
    type_label: str = Field(alias="typeLabel")
    summary: str
    overall_rating: str | None = Field(default=None, alias="overallRating")
    created_at: str = Field(alias="createdAt")
    expires_at: str = Field(alias="expiresAt")
    result_url: str = Field(alias="resultUrl")


class RecordListPage(BaseModel):
    items: list[RecordListItem]
    next_cursor: str | None = Field(alias="nextCursor")
    total: int
