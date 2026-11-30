import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.schemas.common import Schema

Kind = Literal["Produit", "Service"]


class ProductIn(Schema):
    reference: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=2, max_length=200)
    category: str = Field(min_length=2, max_length=80)
    kind: Kind
    price: int = Field(ge=0)
    cost: int = Field(0, ge=0)
    unit: str = "unité"
    description: str | None = None
    image_url: str | None = None
    active: bool = True
    # Stock initial (produits physiques)
    minimum: int | None = Field(None, ge=0)
    location: str | None = None
    supplier: str | None = None
    lead_time_days: int | None = Field(None, ge=0)
    initial_quantity: int | None = Field(None, ge=0)


class ProductPatch(Schema):
    name: str | None = None
    category: str | None = None
    price: int | None = Field(None, ge=0)
    cost: int | None = Field(None, ge=0)
    unit: str | None = None
    description: str | None = None
    image_url: str | None = None
    active: bool | None = None


class ProductOut(Schema):
    id: uuid.UUID
    reference: str
    name: str
    category: str
    kind: str
    price: int
    cost: int
    margin: float
    unit: str
    description: str | None
    image_url: str | None
    active: bool


class StockItemPatch(Schema):
    minimum: int | None = Field(None, ge=0)
    location: str | None = None
    supplier: str | None = None
    lead_time_days: int | None = Field(None, ge=0)
    incoming: int | None = Field(None, ge=0)


class MovementIn(Schema):
    stock_item_id: uuid.UUID
    kind: Literal["Entrée", "Sortie", "Ajustement"]
    quantity: int
    reason: str = Field(min_length=2, max_length=300)
    unit_cost: int | None = Field(None, ge=0)


class InventoryIn(Schema):
    counts: dict[uuid.UUID, int]
    reason: str = "Inventaire"


class LineIn(Schema):
    product_id: uuid.UUID | None = None
    description: str | None = Field(None, max_length=500)
    kind: Kind | None = None
    quantity: int = Field(ge=1, le=100_000)
    unit_price: int | None = Field(None, ge=0)
    discount_pct: float = Field(0, ge=0, le=100)


class LineOut(Schema):
    id: uuid.UUID
    position: int
    product_id: uuid.UUID | None
    description: str
    kind: str | None
    quantity: int
    unit_price: int
    discount_pct: float
    line_total: int


class QuoteIn(Schema):
    account_id: uuid.UUID
    contact_id: uuid.UUID | None = None
    opportunity_id: uuid.UUID | None = None
    issued_at: date | None = None
    valid_until: date | None = None
    tax_rate: float | None = Field(None, ge=0, le=100)
    terms: str | None = None
    notes: str | None = None
    lines: list[LineIn] = Field(min_length=1)


class QuotePatch(Schema):
    version: int | None = None
    contact_id: uuid.UUID | None = None
    issued_at: date | None = None
    valid_until: date | None = None
    tax_rate: float | None = Field(None, ge=0, le=100)
    terms: str | None = None
    notes: str | None = None
    lines: list[LineIn] | None = None


class QuoteOut(Schema):
    id: uuid.UUID
    number: str | None
    revision: int
    parent_id: uuid.UUID | None
    account_id: uuid.UUID
    contact_id: uuid.UUID | None
    opportunity_id: uuid.UUID | None
    owner_id: uuid.UUID | None
    status: str
    issued_at: date
    valid_until: date
    tax_rate: float
    subtotal: int
    discount_total: int
    tax_amount: int
    total: int
    terms: str | None
    notes: str | None
    needs_approval: bool
    approved_at: datetime | None
    sent_at: datetime | None
    decided_at: datetime | None
    version: int
    created_at: datetime
    lines: list[LineOut]


class InvoiceIn(Schema):
    account_id: uuid.UUID
    tax_rate: float | None = Field(None, ge=0, le=100)
    terms: str | None = None
    due_at: date | None = None
    lines: list[LineIn] = Field(min_length=1)


class InvoicePatch(Schema):
    version: int | None = None
    tax_rate: float | None = Field(None, ge=0, le=100)
    terms: str | None = None
    due_at: date | None = None
    lines: list[LineIn] | None = None


class PaymentIn(Schema):
    amount: int = Field(gt=0)
    method: Literal["Virement", "Espèces", "Chèque", "Mobile Money", "Carte"]
    paid_at: date | None = None
    reference: str | None = None


class PaymentOut(Schema):
    id: uuid.UUID
    paid_at: date
    amount: int
    method: str
    reference: str | None


class InvoiceOut(Schema):
    id: uuid.UUID
    number: str | None
    kind: str
    credited_invoice_id: uuid.UUID | None
    quote_id: uuid.UUID | None
    account_id: uuid.UUID
    owner_id: uuid.UUID | None
    status: str
    issued_at: date | None
    due_at: date | None
    tax_rate: float
    subtotal: int
    discount_total: int
    tax_amount: int
    total: int
    paid_amount: int
    balance: int
    terms: str | None
    version: int
    created_at: datetime
    lines: list[LineOut]
    payments: list[PaymentOut]


class CreditNoteIn(Schema):
    reason: str = Field(min_length=3, max_length=300)
    line_ids: list[uuid.UUID] | None = None
    restock: bool = False


class SaleIn(Schema):
    account_id: uuid.UUID
    product_id: uuid.UUID | None = None
    item: str | None = None
    kind: Kind = "Service"
    quantity: int = Field(1, ge=1)
    amount: int = Field(ge=0)
    sold_at: date | None = None
    status: Literal["En attente", "Confirmée"] = "En attente"
    owner_id: uuid.UUID | None = None
    opportunity_id: uuid.UUID | None = None


class SaleOut(Schema):
    id: uuid.UUID
    reference: str
    account_id: uuid.UUID
    item: str
    product_id: uuid.UUID | None
    kind: str
    quantity: int
    sold_at: date
    amount: int
    status: str
    cancel_reason: str | None
    owner_id: uuid.UUID | None
    quote_id: uuid.UUID | None
    invoice_id: uuid.UUID | None


class CancelIn(Schema):
    reason: str = Field(min_length=3, max_length=300)


class SendDocIn(Schema):
    to: str | None = None
    message: str | None = Field(None, max_length=3000)


class OpportunityIn(Schema):
    account_id: uuid.UUID
    name: str = Field(min_length=2, max_length=200)
    stage: Literal["Découverte", "Qualification", "Proposition", "Négociation"] = "Découverte"
    amount: int = Field(0, ge=0)
    probability: int | None = Field(None, ge=0, le=100)
    due_date: date | None = None
    offer_type: Kind | None = None
    source: str | None = None
    owner_id: uuid.UUID | None = None


class OpportunityPatch(Schema):
    version: int | None = None
    name: str | None = None
    amount: int | None = Field(None, ge=0)
    probability: int | None = Field(None, ge=0, le=100)
    due_date: date | None = None
    offer_type: Kind | None = None
    source: str | None = None
    owner_id: uuid.UUID | None = None


class MoveIn(Schema):
    stage: Literal["Découverte", "Qualification", "Proposition", "Négociation", "Gagnée", "Perdue"]
    lost_reason: Literal["prix", "concurrent", "pas de budget", "pas de réponse", "autre"] | None = None


class OpportunityOut(Schema):
    id: uuid.UUID
    account_id: uuid.UUID
    owner_id: uuid.UUID | None
    name: str
    stage: str
    amount: int
    probability: int
    due_date: date | None
    offer_type: str | None
    source: str | None
    lost_reason: str | None
    closed_at: datetime | None
    stage_changed_at: datetime | None
    version: int
    created_at: datetime
    updated_at: datetime


class TaskIn(Schema):
    title: str = Field(min_length=2, max_length=300)
    type: Literal["Appel", "Rendez-vous", "Relance", "Proposition", "LinkedIn", "E-mail", "Autre"] = "Relance"
    account_id: uuid.UUID | None = None
    due_at: datetime | None = None
    priority: Literal["Haute", "Normale", "Basse"] = "Normale"
    notes: str | None = None
    owner_id: uuid.UUID | None = None


class TaskPatch(Schema):
    title: str | None = None
    type: str | None = None
    due_at: datetime | None = None
    priority: Literal["Haute", "Normale", "Basse"] | None = None
    notes: str | None = None
    done: bool | None = None
    owner_id: uuid.UUID | None = None


class TaskOut(Schema):
    id: uuid.UUID
    title: str
    type: str
    account_id: uuid.UUID | None
    owner_id: uuid.UUID | None
    due_at: datetime | None
    priority: str
    done: bool
    done_at: datetime | None
    origin: str
    notes: str | None
    payload: dict
    created_at: datetime
