import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import EmailStr, Field

from app.schemas.common import Schema

Stage = Literal["Nouveau", "À qualifier", "Qualifié", "En nurturing", "Converti", "Perdu"]
OfferType = Literal["Produit", "Service"]
Basis = Literal["intérêt légitime", "consentement", "contrat"]


class ConsentIn(Schema):
    basis: Basis = "intérêt légitime"
    source: str = Field(min_length=2, max_length=200)
    retention_years: int = Field(3, ge=1, le=10)


class ConsentOut(Schema):
    id: uuid.UUID
    basis: str
    source: str
    collected_at: datetime
    opted_out: bool
    opted_out_at: datetime | None
    retention_until: date


class ContactIn(Schema):
    first_name: str | None = Field(None, max_length=80)
    last_name: str | None = Field(None, max_length=80)
    job_title: str | None = Field(None, max_length=160)
    email: EmailStr | None = None
    phone: str | None = Field(None, max_length=40)
    linkedin_url: str | None = Field(None, max_length=300)
    is_primary: bool = False
    consent: ConsentIn | None = None


class ContactPatch(Schema):
    first_name: str | None = None
    last_name: str | None = None
    job_title: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    linkedin_url: str | None = None
    is_primary: bool | None = None


class ContactOut(Schema):
    id: uuid.UUID
    account_id: uuid.UUID
    first_name: str | None
    last_name: str | None
    full_name: str
    job_title: str | None
    email: str | None
    email_status: str
    phone: str | None
    linkedin_url: str | None
    is_primary: bool
    unsubscribed: bool
    consents: list[ConsentOut] = []


class AccountIn(Schema):
    name: str = Field(min_length=2, max_length=200)
    kind: Literal["prospect", "client"] = "prospect"
    sector: str | None = Field(None, max_length=80)
    city: str | None = Field(None, max_length=80)
    address: str | None = None
    website: str | None = Field(None, max_length=300)
    employees: int | None = Field(None, ge=0, le=1_000_000)
    estimated_budget: int | None = Field(None, ge=0)
    offer_type: OfferType | None = None
    expected_offer: str | None = Field(None, max_length=300)
    origin: str | None = Field(None, max_length=80)
    stage: Stage = "Nouveau"
    engagement: int = Field(0, ge=0, le=100)
    need_intensity: int = Field(0, ge=0, le=100)
    urgency: int = Field(0, ge=0, le=100)
    need_summary: str | None = None
    next_action: str | None = None
    tags: list[str] = []
    owner_id: uuid.UUID | None = None
    contact: ContactIn | None = None


class AccountPatch(Schema):
    version: int | None = None
    name: str | None = Field(None, min_length=2, max_length=200)
    kind: Literal["prospect", "client"] | None = None
    status: str | None = None
    sector: str | None = None
    city: str | None = None
    address: str | None = None
    website: str | None = None
    employees: int | None = Field(None, ge=0)
    estimated_budget: int | None = Field(None, ge=0)
    offer_type: OfferType | None = None
    expected_offer: str | None = None
    origin: str | None = None
    stage: Stage | None = None
    engagement: int | None = Field(None, ge=0, le=100)
    need_intensity: int | None = Field(None, ge=0, le=100)
    urgency: int | None = Field(None, ge=0, le=100)
    need_summary: str | None = None
    next_action: str | None = None
    tags: list[str] | None = None
    owner_id: uuid.UUID | None = None
    qualification: dict | None = None


class AccountOut(Schema):
    id: uuid.UUID
    name: str
    kind: str
    status: str
    sector: str | None
    city: str | None
    address: str | None
    website: str | None
    domain: str | None
    employees: int | None
    estimated_budget: int | None
    offer_type: str | None
    expected_offer: str | None
    origin: str | None
    stage: str
    engagement: int
    need_intensity: int
    urgency: int
    need_summary: str | None
    next_action: str | None
    qualification: dict
    tags: list[str]
    data_quality: int
    segment_id: uuid.UUID | None
    last_contact_at: datetime | None
    ai_summary: str | None
    ai_summary_at: datetime | None
    score_value: int | None
    score_tier: str | None
    owner_id: uuid.UUID | None
    lifetime_revenue: int
    version: int
    created_at: datetime
    updated_at: datetime
    contacts: list[ContactOut] = []


class BulkIn(Schema):
    ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    action: Literal["stage", "tag", "untag", "owner", "delete", "rescore"]
    value: str | None = None


class MergeIn(Schema):
    keep_id: uuid.UUID
    merge_id: uuid.UUID


class ConvertIn(Schema):
    name: str | None = None
    amount: int = Field(0, ge=0)
    due_date: date | None = None


class IcpIn(Schema):
    name: str = Field(min_length=2, max_length=120)
    offer_type: OfferType
    sectors: list[str] = []
    min_employees: int = Field(1, ge=0)
    max_employees: int = Field(1000, ge=1)
    min_budget: int = Field(0, ge=0)
    keywords: list[str] = []
    cities: list[str] = []
    weights: dict[str, int] = {"sector": 35, "size": 20, "budget": 25, "needs": 20}


class IcpOut(IcpIn):
    id: uuid.UUID


class ScoringConfigIn(Schema):
    method: Literal["rules", "ml"] | None = None
    weights: dict[str, int] | None = None
    hot_threshold: int | None = Field(None, ge=1, le=100, alias="hotThreshold")
    warm_threshold: int | None = Field(None, ge=0, le=99, alias="warmThreshold")


class SimulateIn(Schema):
    account_id: uuid.UUID | None = None
    changes: dict = {}


class EmailVerifyIn(Schema):
    emails: list[str] = Field(min_length=1, max_length=100)


class SavedViewIn(Schema):
    module: str = Field(max_length=40)
    name: str = Field(min_length=1, max_length=120)
    filters: dict = {}


class SavedViewOut(SavedViewIn):
    id: uuid.UUID
