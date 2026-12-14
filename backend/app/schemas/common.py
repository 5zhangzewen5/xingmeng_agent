from pydantic import BaseModel


class ApiEnvelope[ResponseData](BaseModel):
    code: int = 0
    message: str = "ok"
    data: ResponseData
