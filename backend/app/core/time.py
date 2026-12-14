from datetime import UTC, datetime, timedelta


def utc_now() -> datetime:
    return datetime.now(UTC)


def utc_after(*, seconds: int) -> datetime:
    return utc_now() + timedelta(seconds=seconds)


def to_iso8601(value: datetime) -> str:
    utc_value = value.astimezone(UTC)
    return utc_value.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def epoch_seconds(value: datetime | None = None) -> int:
    return int((value or utc_now()).timestamp())
