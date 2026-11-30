from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

T = TypeVar("T")


class Schema(BaseModel):
    """Base : camelCase côté API, snake_case côté Python."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class PageOut(Schema, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class Message(Schema):
    message: str


class JobOut(Schema):
    id: str
    kind: str
    status: str
    progress: int
    total: int
    result: dict | None = None
    error: str | None = None
