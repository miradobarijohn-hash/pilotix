"""Modèles SQLAlchemy de Pilotix (reconstruits à partir de la migration Alembic et du code qui les utilise).

Le schéma de référence est la migration `alembic/versions/*_schema_initial.py` : toute modification ici doit
être accompagnée d'une nouvelle migration."""

import uuid

import sqlalchemy as sa
from pgvector.sqlalchemy import VECTOR
from sqlalchemy import (
    ARRAY,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import INET, JSONB, TSVECTOR, UUID
from sqlalchemy.orm import mapped_column, relationship

from app.db.base import Base, utcnow


class AuditEvent(Base):
    __tablename__ = "audit_events"

    seq = mapped_column(BigInteger, sa.Identity(always=False), primary_key=True, autoincrement=True)
    id = mapped_column(UUID(), nullable=False, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), nullable=True)
    at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    actor_id = mapped_column(UUID(), nullable=True)
    actor_label = mapped_column(String(length=200), nullable=False, default="système")
    action = mapped_column(String(length=80), nullable=False)
    entity = mapped_column(String(length=60), nullable=False)
    entity_id = mapped_column(String(length=64), nullable=True)
    detail = mapped_column(Text(), nullable=True)
    before = mapped_column(JSONB, nullable=True)
    after = mapped_column(JSONB, nullable=True)
    ai_involved = mapped_column(Boolean(), nullable=False, default=False)
    ai_meta = mapped_column(JSONB, nullable=True)
    ip = mapped_column(INET(), nullable=True)
    prev_hash = mapped_column(String(length=64), nullable=False)
    hash = mapped_column(String(length=64), nullable=False)
    __table_args__ = (
        UniqueConstraint('id', name='uq_audit_events_id'),
        Index('ix_audit_events_action', 'action', unique=False),
        Index('ix_audit_events_actor_id', 'actor_id', unique=False),
        Index('ix_audit_events_ai_involved', 'ai_involved', unique=False),
        Index('ix_audit_events_at', 'at', unique=False),
        Index('ix_audit_events_entity', 'entity', unique=False),
        Index('ix_audit_events_entity_id', 'entity_id', unique=False),
        Index('ix_audit_events_organization_id', 'organization_id', unique=False),
    )


class CronRun(Base):
    __tablename__ = "cron_runs"

    name = mapped_column(String(length=60), primary_key=True)
    last_run_at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    last_status = mapped_column(String(length=20), nullable=False)
    detail = mapped_column(Text(), nullable=True)


class DocumentCounter(Base):
    __tablename__ = "document_counters"

    organization_id = mapped_column(UUID(), primary_key=True)
    doc_type = mapped_column(String(length=10), primary_key=True)
    year = mapped_column(Integer(), primary_key=True)
    last_number = mapped_column(Integer(), nullable=False, default=0)


class EmailEvent(Base):
    __tablename__ = "email_events"

    event_uid = mapped_column(String(length=200), nullable=False)
    message_id = mapped_column(UUID(), nullable=True)
    provider_message_id = mapped_column(String(length=200), nullable=True)
    email_hash = mapped_column(String(length=64), nullable=True)
    type = mapped_column(String(length=30), nullable=False)
    at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    payload = mapped_column(JSONB, nullable=False, default=dict)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        UniqueConstraint('event_uid', name='uq_email_events_event_uid'),
        Index('ix_email_events_at', 'at', unique=False),
        Index('ix_email_events_message_id', 'message_id', unique=False),
        Index('ix_email_events_provider_message_id', 'provider_message_id', unique=False),
        Index('ix_email_events_type', 'type', unique=False),
    )


class LlmCall(Base):
    __tablename__ = "llm_calls"

    at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    user_id = mapped_column(UUID(), nullable=True)
    task = mapped_column(String(length=60), nullable=False)
    provider = mapped_column(String(length=30), nullable=False, default="local")
    model = mapped_column(String(length=80), nullable=False)
    prompt_version = mapped_column(String(length=40), nullable=True)
    prompt_hash = mapped_column(String(length=64), nullable=True)
    tokens_in = mapped_column(Integer(), nullable=False, default=0)
    tokens_out = mapped_column(Integer(), nullable=False, default=0)
    latency_ms = mapped_column(Integer(), nullable=False, default=0)
    status = mapped_column(String(length=20), nullable=False, default="ok")
    error = mapped_column(Text(), nullable=True)
    cost_estimate = mapped_column(Numeric(precision=10, scale=6), nullable=False, default=0)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_llm_calls_at', 'at', unique=False),
        Index('ix_llm_calls_task', 'task', unique=False),
        Index('ix_llm_calls_user_id', 'user_id', unique=False),
    )


class ModelVersion(Base):
    __tablename__ = "model_versions"

    name = mapped_column(String(length=80), nullable=False)
    type = mapped_column(String(length=40), nullable=False)
    trained_at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    dataset_label = mapped_column(String(length=200), nullable=False, default="")
    synthetic = mapped_column(Boolean(), nullable=False, default=True)
    train_rows = mapped_column(Integer(), nullable=False, default=0)
    test_rows = mapped_column(Integer(), nullable=False, default=0)
    features = mapped_column(JSONB, nullable=False, default=list)
    metrics = mapped_column(JSONB, nullable=False, default=dict)
    curves = mapped_column(JSONB, nullable=False, default=dict)
    fairness = mapped_column(JSONB, nullable=False, default=dict)
    cv = mapped_column(JSONB, nullable=False, default=dict)
    artifact_path = mapped_column(String(length=600), nullable=True)
    artifact_sha256 = mapped_column(String(length=64), nullable=True)
    card_md = mapped_column(Text(), nullable=True)
    is_active = mapped_column(Boolean(), nullable=False, default=False)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint('name', name='uq_model_versions_name'),
        Index('ix_model_versions_is_active', 'is_active', unique=False),
    )


class Organization(Base):
    __tablename__ = "organizations"

    name = mapped_column(String(length=200), nullable=False)
    nif = mapped_column(String(length=50), nullable=True)
    stat = mapped_column(String(length=50), nullable=True)
    rcs = mapped_column(String(length=80), nullable=True)
    address = mapped_column(Text(), nullable=True)
    email = mapped_column(String(length=254), nullable=True)
    phone = mapped_column(String(length=40), nullable=True)
    currency = mapped_column(String(length=3), nullable=False, default="MGA")
    tax_rate = mapped_column(Numeric(precision=5, scale=2), nullable=False, default=20)
    payment_terms = mapped_column(Text(), nullable=True)
    footer_note = mapped_column(Text(), nullable=True)
    logo_url = mapped_column(String(length=500), nullable=True)
    settings = mapped_column(JSONB, nullable=False, default=dict)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)


class FileRecord(Base):
    __tablename__ = "files"

    public_id = mapped_column(String(length=400), nullable=False)
    storage = mapped_column(String(length=20), nullable=False, default="local")
    resource_type = mapped_column(String(length=20), nullable=False, default="raw")
    access = mapped_column(String(length=20), nullable=False, default="private")
    filename = mapped_column(String(length=300), nullable=False)
    content_type = mapped_column(String(length=120), nullable=True)
    size = mapped_column(BigInteger(), nullable=True)
    sha256 = mapped_column(String(length=64), nullable=True)
    url = mapped_column(String(length=600), nullable=True)
    entity = mapped_column(String(length=60), nullable=True)
    entity_id = mapped_column(UUID(), nullable=True)
    uploaded_by = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint('public_id', name='uq_files_public_id'),
        Index('ix_files_entity_id', 'entity_id', unique=False),
        Index('ix_files_organization_id', 'organization_id', unique=False),
    )


class IcpProfile(Base):
    __tablename__ = "icp_profiles"

    name = mapped_column(String(length=120), nullable=False)
    offer_type = mapped_column(String(length=20), nullable=False, default="Produit")
    sectors = mapped_column(ARRAY(String(length=80)), nullable=False, default=list)
    min_employees = mapped_column(Integer(), nullable=False, default=0)
    max_employees = mapped_column(Integer(), nullable=False, default=100000)
    min_budget = mapped_column(BigInteger(), nullable=False, default=0)
    keywords = mapped_column(ARRAY(String(length=80)), nullable=False, default=list)
    cities = mapped_column(ARRAY(String(length=80)), nullable=False, default=list)
    weights = mapped_column(JSONB, nullable=False, default=lambda: {'sector': 35, 'size': 20, 'budget': 25, 'needs': 20})
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_icp_profiles_organization_id', 'organization_id', unique=False),
    )


class ImpactAssessment(Base):
    __tablename__ = "impact_assessments"

    title = mapped_column(String(length=200), nullable=False)
    answers = mapped_column(JSONB, nullable=False, default=dict)
    risk_level = mapped_column(String(length=20), nullable=False, default="faible")
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_impact_assessments_organization_id', 'organization_id', unique=False),
    )


class Job(Base):
    __tablename__ = "jobs"

    kind = mapped_column(String(length=60), nullable=False)
    status = mapped_column(String(length=20), nullable=False, default="queued")
    progress = mapped_column(Integer(), nullable=False, default=0)
    total = mapped_column(Integer(), nullable=False, default=0)
    params = mapped_column(JSONB, nullable=False, default=dict)
    result = mapped_column(JSONB, nullable=True)
    error = mapped_column(Text(), nullable=True)
    user_id = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_jobs_organization_id', 'organization_id', unique=False),
    )


class KnowledgeDoc(Base):
    __tablename__ = "knowledge_docs"

    title = mapped_column(String(length=300), nullable=False)
    kind = mapped_column(String(length=30), nullable=False, default="document")
    content = mapped_column(Text(), nullable=False)
    tags = mapped_column(ARRAY(String(length=60)), nullable=False, default=list)
    file_id = mapped_column(UUID(), nullable=True)
    product_id = mapped_column(UUID(), nullable=True)
    index_status = mapped_column(String(length=20), nullable=False, default="pending")
    chunk_count = mapped_column(Integer(), nullable=False, default=0)
    embedding_model = mapped_column(String(length=80), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_knowledge_docs_organization_id', 'organization_id', unique=False),
        Index('ix_knowledge_docs_product_id', 'product_id', unique=False),
    )


class MessageTemplate(Base):
    __tablename__ = "message_templates"

    name = mapped_column(String(length=200), nullable=False)
    subject = mapped_column(String(length=300), nullable=True)
    body = mapped_column(Text(), nullable=False)
    source = mapped_column(String(length=30), nullable=False, default="manual")
    stats = mapped_column(JSONB, nullable=False, default=dict)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_message_templates_organization_id', 'organization_id', unique=False),
    )


class ProcessingActivity(Base):
    __tablename__ = "processing_register"

    name = mapped_column(String(length=200), nullable=False)
    purpose = mapped_column(Text(), nullable=False)
    legal_basis = mapped_column(String(length=60), nullable=False)
    data_categories = mapped_column(JSONB, nullable=False, default=list)
    retention = mapped_column(String(length=120), nullable=False)
    recipients = mapped_column(JSONB, nullable=False, default=list)
    processors = mapped_column(JSONB, nullable=False, default=list)
    transfers = mapped_column(Text(), nullable=True)
    security_measures = mapped_column(Text(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_processing_register_organization_id', 'organization_id', unique=False),
    )


class Product(Base):
    __tablename__ = "products"


    @property
    def margin(self) -> float:
        """Marge en % du prix de vente."""
        return round((self.price - self.cost) / self.price * 100, 1) if self.price else 0.0

    reference = mapped_column(String(length=40), nullable=False)
    name = mapped_column(String(length=200), nullable=False)
    category = mapped_column(String(length=80), nullable=False, default="Divers")
    kind = mapped_column(String(length=20), nullable=False, default="Produit")
    price = mapped_column(BigInteger(), nullable=False, default=0)
    cost = mapped_column(BigInteger(), nullable=False, default=0)
    unit = mapped_column(String(length=30), nullable=False, default="unité")
    description = mapped_column(Text(), nullable=True)
    image_url = mapped_column(String(length=600), nullable=True)
    active = mapped_column(Boolean(), nullable=False, default=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint('organization_id', 'reference', name='uq_products_organization_id'),
        Index('ix_products_category', 'category', unique=False),
        Index('ix_products_organization_id', 'organization_id', unique=False),
        Index('ix_products_reference', 'reference', unique=False),
    )


class SegmentRun(Base):
    __tablename__ = "segment_runs"

    k = mapped_column(Integer(), nullable=False, default=0)
    features = mapped_column(JSONB, nullable=False, default=list)
    silhouette = mapped_column(Float(), nullable=False, default=0)
    elbow = mapped_column(JSONB, nullable=False, default=list)
    points = mapped_column(JSONB, nullable=False, default=list)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_segment_runs_organization_id', 'organization_id', unique=False),
    )


class Segment(Base):
    __tablename__ = "segments"

    run_id = mapped_column(UUID(), nullable=False)
    label = mapped_column(Integer(), nullable=False, default=0)
    name = mapped_column(String(length=120), nullable=False)
    description = mapped_column(Text(), nullable=True)
    size = mapped_column(Integer(), nullable=False, default=0)
    centroid = mapped_column(JSONB, nullable=False, default=dict)
    top_traits = mapped_column(JSONB, nullable=False, default=list)
    response_rate = mapped_column(Float(), nullable=False, default=0)
    recommended_message = mapped_column(Text(), nullable=True)
    active = mapped_column(Boolean(), nullable=False, default=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_segments_organization_id', 'organization_id', unique=False),
        Index('ix_segments_run_id', 'run_id', unique=False),
    )


class SuppressionEntry(Base):
    __tablename__ = "suppression_list"

    kind = mapped_column(String(length=10), nullable=False)
    value_hash = mapped_column(String(length=64), nullable=False)
    domain = mapped_column(String(length=200), nullable=True)
    reason = mapped_column(String(length=60), nullable=False)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_suppression_list_organization_id', 'organization_id', unique=False),
        Index('ix_suppression_list_value_hash', 'value_hash', unique=False),
    )


class User(Base):
    __tablename__ = "users"

    email = mapped_column(String(length=254), nullable=False)
    full_name = mapped_column(String(length=160), nullable=False)
    role = mapped_column(String(length=20), nullable=False, default="commercial")
    status = mapped_column(String(length=20), nullable=False, default="active")
    password_hash = mapped_column(String(length=255), nullable=True)
    totp_secret = mapped_column(String(length=64), nullable=True)
    timezone = mapped_column(String(length=64), nullable=False, default="Indian/Antananarivo")
    avatar_url = mapped_column(String(length=500), nullable=True)
    email_signature = mapped_column(Text(), nullable=True)
    notification_prefs = mapped_column(JSONB, nullable=False, default=dict)
    session_version = mapped_column(Integer(), nullable=False, default=1)
    last_login_at = mapped_column(DateTime(timezone=True), nullable=True)
    sales_target = mapped_column(BigInteger(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    must_change_password = mapped_column(Boolean(), nullable=False, server_default=sa.text('false'))
    deleted_at = mapped_column(DateTime(timezone=True), nullable=True)

    @property
    def totp_enabled(self) -> bool:
        """Double authentification active (secret confirmé) — AUTH-09."""
        return bool(self.totp_secret)

    __table_args__ = (
        Index('ix_users_email', 'email', unique=True),
        Index('ix_users_organization_id', 'organization_id', unique=False),
    )


class Account(Base):
    __tablename__ = "accounts"

    contacts = relationship("Contact", lazy="selectin", cascade="all, delete-orphan",
                            order_by="[Contact.is_primary.desc(), Contact.created_at]")

    name = mapped_column(String(length=200), nullable=False)
    kind = mapped_column(String(length=20), nullable=False, default="prospect")
    status = mapped_column(String(length=20), nullable=False, default="Actif")
    sector = mapped_column(String(length=80), nullable=True)
    city = mapped_column(String(length=80), nullable=True)
    address = mapped_column(Text(), nullable=True)
    website = mapped_column(String(length=300), nullable=True)
    domain = mapped_column(String(length=200), nullable=True)
    employees = mapped_column(Integer(), nullable=True)
    estimated_budget = mapped_column(BigInteger(), nullable=True)
    offer_type = mapped_column(String(length=20), nullable=True)
    expected_offer = mapped_column(String(length=300), nullable=True)
    origin = mapped_column(String(length=80), nullable=True)
    stage = mapped_column(String(length=30), nullable=False, default="Nouveau")
    engagement = mapped_column(Integer(), nullable=False, default=0)
    need_intensity = mapped_column(Integer(), nullable=False, default=0)
    urgency = mapped_column(Integer(), nullable=False, default=0)
    need_summary = mapped_column(Text(), nullable=True)
    next_action = mapped_column(Text(), nullable=True)
    qualification = mapped_column(JSONB, nullable=False, default=dict)
    tags = mapped_column(ARRAY(String(length=60)), nullable=False, default=list)
    data_quality = mapped_column(Integer(), nullable=False, default=0)
    segment_id = mapped_column(UUID(), nullable=True)
    last_contact_at = mapped_column(DateTime(timezone=True), nullable=True)
    ai_summary = mapped_column(Text(), nullable=True)
    ai_summary_at = mapped_column(DateTime(timezone=True), nullable=True)
    score_value = mapped_column(Integer(), nullable=True)
    score_tier = mapped_column(String(length=10), nullable=True)
    lifetime_revenue = mapped_column(BigInteger(), nullable=False, default=0)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    version = mapped_column(Integer(), nullable=False, server_default=sa.text('1'))
    __table_args__ = (
        Index('ix_accounts_city', 'city', unique=False),
        Index('ix_accounts_domain', 'domain', unique=False),
        Index('ix_accounts_kind', 'kind', unique=False),
        Index('ix_accounts_name_trgm', 'name', unique=False, postgresql_using='gin', postgresql_ops={'name': 'gin_trgm_ops'}),
        Index('ix_accounts_organization_id', 'organization_id', unique=False),
        Index('ix_accounts_owner_id', 'owner_id', unique=False),
        Index('ix_accounts_score_tier', 'score_tier', unique=False),
        Index('ix_accounts_score_value', 'score_value', unique=False),
        Index('ix_accounts_sector', 'sector', unique=False),
        Index('ix_accounts_segment_id', 'segment_id', unique=False),
        Index('ix_accounts_stage', 'stage', unique=False),
    )


class Experiment(Base):
    __tablename__ = "experiments"

    variants = relationship("ExperimentVariant", lazy="selectin", cascade="all, delete-orphan", order_by="ExperimentVariant.label")

    name = mapped_column(String(length=200), nullable=False)
    hypothesis = mapped_column(Text(), nullable=False)
    metric = mapped_column(String(length=30), nullable=False, default="reply_rate")
    algorithm = mapped_column(String(length=30), nullable=False, default="thompson")
    status = mapped_column(String(length=20), nullable=False, default="draft")
    target_sample = mapped_column(Integer(), nullable=False, default=400)
    started_at = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at = mapped_column(DateTime(timezone=True), nullable=True)
    winner = mapped_column(String(length=2), nullable=True)
    allocation_history = mapped_column(JSONB, nullable=False, default=list)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_experiments_organization_id', 'organization_id', unique=False),
        Index('ix_experiments_owner_id', 'owner_id', unique=False),
    )


class KnowledgeChunk(Base):
    __tablename__ = "knowledge_chunks"

    doc_id = mapped_column(UUID(), ForeignKey("knowledge_docs.id", ondelete="CASCADE"), nullable=False)
    organization_id = mapped_column(UUID(), nullable=False)
    position = mapped_column(Integer(), nullable=False, default=0)
    heading = mapped_column(String(length=300), nullable=True)
    text = mapped_column(Text(), nullable=False)
    embedding = mapped_column(VECTOR(dim=768), nullable=True)
    embedding_model = mapped_column(String(length=80), nullable=False, default="local-hash-768")
    tsv = mapped_column(TSVECTOR(), sa.Computed("to_tsvector('french', coalesce(heading,'') || ' ' || text)", persisted=True), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_chunks_embedding_hnsw', 'embedding', unique=False, postgresql_using='hnsw', postgresql_ops={'embedding': 'vector_cosine_ops'}),
        Index('ix_chunks_tsv', 'tsv', unique=False, postgresql_using='gin'),
        Index('ix_knowledge_chunks_doc_id', 'doc_id', unique=False),
        Index('ix_knowledge_chunks_organization_id', 'organization_id', unique=False),
    )


class Notification(Base):
    __tablename__ = "notifications"

    user_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    kind = mapped_column(String(length=40), nullable=False)
    title = mapped_column(String(length=300), nullable=False)
    link = mapped_column(String(length=300), nullable=True)
    read = mapped_column(Boolean(), nullable=False, default=False)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_notifications_read', 'read', unique=False),
        Index('ix_notifications_user_id', 'user_id', unique=False),
    )


class OneTimeToken(Base):
    __tablename__ = "one_time_tokens"

    purpose = mapped_column(String(length=20), nullable=False, default="invitation")
    user_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = mapped_column(String(length=64), nullable=False)
    expires_at = mapped_column(DateTime(timezone=True), nullable=False)
    used_at = mapped_column(DateTime(timezone=True), nullable=True)
    created_by = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint('token_hash', name='uq_one_time_tokens_token_hash'),
    )


class PriceHistory(Base):
    __tablename__ = "price_history"

    product_id = mapped_column(UUID(), ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    old_price = mapped_column(BigInteger(), nullable=False, default=0)
    new_price = mapped_column(BigInteger(), nullable=False, default=0)
    changed_by = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_price_history_product_id', 'product_id', unique=False),
    )


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    user_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = mapped_column(String(length=64), nullable=False)
    family_id = mapped_column(UUID(), nullable=False)
    expires_at = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at = mapped_column(DateTime(timezone=True), nullable=True)
    replaced_by = mapped_column(UUID(), nullable=True)
    ip = mapped_column(String(length=64), nullable=True)
    user_agent = mapped_column(String(length=300), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint('token_hash', name='uq_refresh_tokens_token_hash'),
        Index('ix_refresh_tokens_family_id', 'family_id', unique=False),
        Index('ix_refresh_tokens_user_id', 'user_id', unique=False),
    )


class SavedView(Base):
    __tablename__ = "saved_views"

    user_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    module = mapped_column(String(length=40), nullable=False)
    name = mapped_column(String(length=120), nullable=False)
    filters = mapped_column(JSONB, nullable=False, default=dict)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_saved_views_user_id', 'user_id', unique=False),
    )


class Sequence(Base):
    __tablename__ = "sequences"

    steps = relationship("SequenceStep", lazy="selectin", cascade="all, delete-orphan", order_by="SequenceStep.order")

    name = mapped_column(String(length=200), nullable=False)
    active = mapped_column(Boolean(), nullable=False, default=False)
    archived = mapped_column(Boolean(), nullable=False, default=False)
    stop_on_reply = mapped_column(Boolean(), nullable=False, default=True)
    send_days = mapped_column(ARRAY(Integer()), nullable=False, default=lambda: [1, 2, 3, 4, 5])
    send_from = mapped_column(String(length=5), nullable=False, default="08:00")
    send_to = mapped_column(String(length=5), nullable=False, default="17:00")
    timezone = mapped_column(String(length=64), nullable=False, default="Indian/Antananarivo")
    daily_cap = mapped_column(Integer(), nullable=False, default=50)
    tone = mapped_column(String(length=20), nullable=False, default="direct")
    experiment_id = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    version = mapped_column(Integer(), nullable=False, server_default=sa.text('1'))
    __table_args__ = (
        Index('ix_sequences_organization_id', 'organization_id', unique=False),
        Index('ix_sequences_owner_id', 'owner_id', unique=False),
    )


class SignalAlertRule(Base):
    __tablename__ = "signal_alert_rules"

    user_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    signal_type = mapped_column(String(length=40), nullable=True)
    min_tier = mapped_column(String(length=10), nullable=True)
    min_strength = mapped_column(Float(), nullable=False, default=0.5)
    active = mapped_column(Boolean(), nullable=False, default=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_signal_alert_rules_organization_id', 'organization_id', unique=False),
    )


class StockItem(Base):
    __tablename__ = "stock_items"

    product = relationship("Product", lazy="selectin")

    @property
    def available(self) -> int:
        """Disponible = physique − réservé."""
        return (self.on_hand or 0) - (self.reserved or 0)

    @property
    def level(self) -> str:
        """normal, faible (disponible ≤ seuil) ou rupture (disponible à zéro)."""
        avail = self.available
        if avail <= 0:
            return "rupture"
        return "faible" if avail <= (self.minimum or 0) else "normal"

    product_id = mapped_column(UUID(), ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    on_hand = mapped_column(Integer(), nullable=False, default=0)
    reserved = mapped_column(Integer(), nullable=False, default=0)
    incoming = mapped_column(Integer(), nullable=False, default=0)
    minimum = mapped_column(Integer(), nullable=False, default=0)
    location = mapped_column(String(length=120), nullable=True)
    supplier = mapped_column(String(length=160), nullable=True)
    lead_time_days = mapped_column(Integer(), nullable=False, default=7)
    avg_cost = mapped_column(BigInteger(), nullable=False, default=0)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint('product_id', name='uq_stock_items_product_id'),
        Index('ix_stock_items_organization_id', 'organization_id', unique=False),
    )


class BuyingSignal(Base):
    __tablename__ = "buying_signals"

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    type = mapped_column(String(length=40), nullable=False)
    title = mapped_column(String(length=300), nullable=False)
    excerpt = mapped_column(Text(), nullable=True)
    source_label = mapped_column(String(length=200), nullable=True)
    source_url = mapped_column(String(length=600), nullable=True)
    strength = mapped_column(Float(), nullable=False, default=0.5)
    confidence = mapped_column(Float(), nullable=False, default=0.5)
    verified = mapped_column(Boolean(), nullable=True)
    detected_at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    method = mapped_column(String(length=20), nullable=False, default="manual")
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_buying_signals_account_id', 'account_id', unique=False),
        Index('ix_buying_signals_detected_at', 'detected_at', unique=False),
        Index('ix_buying_signals_type', 'type', unique=False),
    )


class Contact(Base):
    __tablename__ = "contacts"

    consents = relationship("Consent", lazy="selectin", cascade="all, delete-orphan", order_by="Consent.collected_at.desc()")

    @property
    def full_name(self) -> str:
        return " ".join(p for p in (self.first_name, self.last_name) if p).strip()

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    first_name = mapped_column(String(length=80), nullable=True)
    last_name = mapped_column(String(length=80), nullable=True)
    job_title = mapped_column(String(length=160), nullable=True)
    email = mapped_column(String(length=254), nullable=True)
    email_status = mapped_column(String(length=20), nullable=False, default="unknown")
    phone = mapped_column(String(length=40), nullable=True)
    linkedin_url = mapped_column(String(length=300), nullable=True)
    is_primary = mapped_column(Boolean(), nullable=False, default=False)
    unsubscribed = mapped_column(Boolean(), nullable=False, default=False)
    unsubscribed_at = mapped_column(DateTime(timezone=True), nullable=True)
    last_interaction_at = mapped_column(DateTime(timezone=True), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_contacts_account_id', 'account_id', unique=False),
        Index('ix_contacts_email', 'email', unique=False),
        Index('ix_contacts_unsubscribed', 'unsubscribed', unique=False),
    )


class EnrichmentResult(Base):
    __tablename__ = "enrichment_results"

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    field = mapped_column(String(length=60), nullable=False)
    value = mapped_column(Text(), nullable=False)
    source = mapped_column(String(length=500), nullable=True)
    confidence = mapped_column(Integer(), nullable=False, default=50)
    status = mapped_column(String(length=20), nullable=False, default="proposed")
    method = mapped_column(String(length=30), nullable=False, default="manual")
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_enrichment_results_account_id', 'account_id', unique=False),
    )


class ExperimentVariant(Base):
    __tablename__ = "experiment_variants"

    experiment_id = mapped_column(UUID(), ForeignKey("experiments.id", ondelete="CASCADE"), nullable=False)
    label = mapped_column(String(length=2), nullable=False)
    subject = mapped_column(String(length=300), nullable=True)
    body = mapped_column(Text(), nullable=False)
    sent = mapped_column(Integer(), nullable=False, default=0)
    replies = mapped_column(Integer(), nullable=False, default=0)
    meetings = mapped_column(Integer(), nullable=False, default=0)
    allocation = mapped_column(Float(), nullable=False, default=0.5)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_experiment_variants_experiment_id', 'experiment_id', unique=False),
    )


class Opportunity(Base):
    __tablename__ = "opportunities"

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    name = mapped_column(String(length=200), nullable=False)
    stage = mapped_column(String(length=30), nullable=False, default="Découverte")
    amount = mapped_column(BigInteger(), nullable=False, default=0)
    probability = mapped_column(Integer(), nullable=False, default=10)
    due_date = mapped_column(Date(), nullable=True)
    offer_type = mapped_column(String(length=20), nullable=True)
    source = mapped_column(String(length=80), nullable=True)
    lost_reason = mapped_column(String(length=60), nullable=True)
    closed_at = mapped_column(DateTime(timezone=True), nullable=True)
    stage_changed_at = mapped_column(DateTime(timezone=True), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    version = mapped_column(Integer(), nullable=False, server_default=sa.text('1'))
    __table_args__ = (
        Index('ix_opportunities_account_id', 'account_id', unique=False),
        Index('ix_opportunities_organization_id', 'organization_id', unique=False),
        Index('ix_opportunities_owner_id', 'owner_id', unique=False),
        Index('ix_opportunities_stage', 'stage', unique=False),
    )


class Sale(Base):
    __tablename__ = "sales"

    reference = mapped_column(String(length=30), nullable=False)
    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False)
    item = mapped_column(String(length=300), nullable=False)
    product_id = mapped_column(UUID(), ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    kind = mapped_column(String(length=20), nullable=False, default="Produit")
    quantity = mapped_column(Integer(), nullable=False, default=1)
    sold_at = mapped_column(Date(), nullable=False)
    amount = mapped_column(BigInteger(), nullable=False, default=0)
    status = mapped_column(String(length=20), nullable=False, default="En attente")
    cancel_reason = mapped_column(String(length=300), nullable=True)
    quote_id = mapped_column(UUID(), nullable=True)
    invoice_id = mapped_column(UUID(), nullable=True)
    opportunity_id = mapped_column(UUID(), nullable=True)
    stock_applied = mapped_column(Boolean(), nullable=False, default=False)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_sales_account_id', 'account_id', unique=False),
        Index('ix_sales_kind', 'kind', unique=False),
        Index('ix_sales_organization_id', 'organization_id', unique=False),
        Index('ix_sales_owner_id', 'owner_id', unique=False),
        Index('ix_sales_reference', 'reference', unique=False),
        Index('ix_sales_sold_at', 'sold_at', unique=False),
        Index('ix_sales_status', 'status', unique=False),
    )


class Score(Base):
    __tablename__ = "scores"

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    method = mapped_column(String(length=10), nullable=False)
    model_version = mapped_column(String(length=80), nullable=False)
    value = mapped_column(Integer(), nullable=False, default=0)
    tier = mapped_column(String(length=10), nullable=False)
    probability = mapped_column(Float(), nullable=True)
    ci_low = mapped_column(Float(), nullable=True)
    ci_high = mapped_column(Float(), nullable=True)
    base_value = mapped_column(Float(), nullable=False, default=0.0)
    contributions = mapped_column(JSONB, nullable=False, default=list)
    features = mapped_column(JSONB, nullable=False, default=dict)
    computed_at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_scores_account_id', 'account_id', unique=False),
        Index('ix_scores_computed_at', 'computed_at', unique=False),
    )


class SequenceStep(Base):
    __tablename__ = "sequence_steps"

    sequence_id = mapped_column(UUID(), ForeignKey("sequences.id", ondelete="CASCADE"), nullable=False)
    order = mapped_column(Integer(), nullable=False, default=0)
    channel = mapped_column(String(length=20), nullable=False, default="email")
    delay_days = mapped_column(Integer(), nullable=False, default=0)
    condition = mapped_column(String(length=20), nullable=False, default="always")
    subject_template = mapped_column(String(length=300), nullable=True)
    body_template = mapped_column(Text(), nullable=True)
    use_ai = mapped_column(Boolean(), nullable=False, default=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_sequence_steps_sequence_id', 'sequence_id', unique=False),
    )


class StockMovement(Base):
    __tablename__ = "stock_movements"

    stock_item_id = mapped_column(UUID(), ForeignKey("stock_items.id", ondelete="CASCADE"), nullable=False)
    kind = mapped_column(String(length=20), nullable=False)
    quantity = mapped_column(Integer(), nullable=False, default=0)
    unit_cost = mapped_column(BigInteger(), nullable=True)
    reason = mapped_column(String(length=300), nullable=False)
    document_type = mapped_column(String(length=20), nullable=True)
    document_id = mapped_column(UUID(), nullable=True)
    author_id = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_stock_movements_organization_id', 'organization_id', unique=False),
        Index('ix_stock_movements_stock_item_id', 'stock_item_id', unique=False),
    )


class Task(Base):
    __tablename__ = "tasks"

    title = mapped_column(String(length=300), nullable=False)
    type = mapped_column(String(length=30), nullable=False, default="Relance")
    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    due_at = mapped_column(DateTime(timezone=True), nullable=True)
    priority = mapped_column(String(length=10), nullable=False, default="Normale")
    done = mapped_column(Boolean(), nullable=False, default=False)
    done_at = mapped_column(DateTime(timezone=True), nullable=True)
    origin = mapped_column(String(length=20), nullable=False, default="manuelle")
    notes = mapped_column(Text(), nullable=True)
    payload = mapped_column(JSONB, nullable=False, default=dict)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_tasks_account_id', 'account_id', unique=False),
        Index('ix_tasks_done', 'done', unique=False),
        Index('ix_tasks_due_at', 'due_at', unique=False),
        Index('ix_tasks_organization_id', 'organization_id', unique=False),
        Index('ix_tasks_owner_id', 'owner_id', unique=False),
    )


class WatchSource(Base):
    __tablename__ = "watch_sources"

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    kind = mapped_column(String(length=10), nullable=False)
    url = mapped_column(String(length=600), nullable=False)
    last_hash = mapped_column(String(length=64), nullable=True)
    last_checked_at = mapped_column(DateTime(timezone=True), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_watch_sources_account_id', 'account_id', unique=False),
    )


class Consent(Base):
    __tablename__ = "consents"

    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="CASCADE"), nullable=False)
    basis = mapped_column(String(length=30), nullable=False, default="intérêt légitime")
    source = mapped_column(String(length=200), nullable=False)
    collected_at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    opted_out = mapped_column(Boolean(), nullable=False, default=False)
    opted_out_at = mapped_column(DateTime(timezone=True), nullable=True)
    retention_until = mapped_column(Date(), nullable=False)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_consents_contact_id', 'contact_id', unique=False),
    )


class Conversation(Base):
    __tablename__ = "conversations"

    messages = relationship("ConversationMessage", lazy="selectin", cascade="all, delete-orphan", order_by="ConversationMessage.sent_at")

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True)
    channel = mapped_column(String(length=20), nullable=False, default="email")
    subject = mapped_column(String(length=300), nullable=True)
    last_message_at = mapped_column(DateTime(timezone=True), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_conversations_account_id', 'account_id', unique=False),
        Index('ix_conversations_last_message_at', 'last_message_at', unique=False),
        Index('ix_conversations_organization_id', 'organization_id', unique=False),
    )


class DsrRequest(Base):
    __tablename__ = "dsr_requests"

    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True)
    requester_email = mapped_column(String(length=254), nullable=False)
    type = mapped_column(String(length=20), nullable=False)
    received_at = mapped_column(Date(), nullable=False)
    due_at = mapped_column(Date(), nullable=False)
    status = mapped_column(String(length=20), nullable=False, default="open")
    response = mapped_column(Text(), nullable=True)
    closed_at = mapped_column(DateTime(timezone=True), nullable=True)
    handled_by = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_dsr_requests_due_at', 'due_at', unique=False),
        Index('ix_dsr_requests_organization_id', 'organization_id', unique=False),
        Index('ix_dsr_requests_status', 'status', unique=False),
    )


class OutreachMessage(Base):
    __tablename__ = "outreach_messages"

    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="CASCADE"), nullable=True)
    channel = mapped_column(String(length=20), nullable=False, default="email")
    tone = mapped_column(String(length=20), nullable=False, default="direct")
    language = mapped_column(String(length=5), nullable=False, default="fr")
    subject = mapped_column(String(length=300), nullable=True)
    body = mapped_column(Text(), nullable=False)
    original_body = mapped_column(Text(), nullable=True)
    status = mapped_column(String(length=20), nullable=False, default="brouillon")
    variant = mapped_column(String(length=2), nullable=True)
    experiment_id = mapped_column(UUID(), nullable=True)
    sequence_enrollment_id = mapped_column(UUID(), nullable=True)
    signal_id = mapped_column(UUID(), nullable=True)
    knowledge_doc_ids = mapped_column(JSONB, nullable=False, default=list)
    citations = mapped_column(JSONB, nullable=False, default=list)
    quality = mapped_column(JSONB, nullable=False, default=dict)
    prompt_used = mapped_column(Text(), nullable=True)
    prompt_version = mapped_column(String(length=40), nullable=True)
    model = mapped_column(String(length=80), nullable=True)
    generation_method = mapped_column(String(length=20), nullable=False, default="template")
    edited_by_human = mapped_column(Boolean(), nullable=False, default=False)
    validated_by = mapped_column(UUID(), nullable=True)
    validated_at = mapped_column(DateTime(timezone=True), nullable=True)
    sent_at = mapped_column(DateTime(timezone=True), nullable=True)
    provider_message_id = mapped_column(String(length=200), nullable=True)
    reply_token = mapped_column(String(length=80), nullable=True)
    rejected_reason = mapped_column(String(length=300), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    version = mapped_column(Integer(), nullable=False, server_default=sa.text('1'))
    __table_args__ = (
        UniqueConstraint('reply_token', name='uq_outreach_messages_reply_token'),
        Index('ix_outreach_messages_account_id', 'account_id', unique=False),
        Index('ix_outreach_messages_contact_id', 'contact_id', unique=False),
        Index('ix_outreach_messages_experiment_id', 'experiment_id', unique=False),
        Index('ix_outreach_messages_organization_id', 'organization_id', unique=False),
        Index('ix_outreach_messages_owner_id', 'owner_id', unique=False),
        Index('ix_outreach_messages_provider_message_id', 'provider_message_id', unique=False),
        Index('ix_outreach_messages_sent_at', 'sent_at', unique=False),
        Index('ix_outreach_messages_sequence_enrollment_id', 'sequence_enrollment_id', unique=False),
        Index('ix_outreach_messages_status', 'status', unique=False),
    )


class Quote(Base):
    __tablename__ = "quotes"

    lines = relationship("QuoteLine", lazy="selectin", cascade="all, delete-orphan", order_by="QuoteLine.position")

    number = mapped_column(String(length=30), nullable=True)
    revision = mapped_column(Integer(), nullable=False, default=1)
    parent_id = mapped_column(UUID(), nullable=True)
    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False)
    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True)
    opportunity_id = mapped_column(UUID(), nullable=True)
    status = mapped_column(String(length=20), nullable=False, default="Brouillon")
    issued_at = mapped_column(Date(), nullable=False)
    valid_until = mapped_column(Date(), nullable=False)
    tax_rate = mapped_column(Numeric(precision=5, scale=2), nullable=False, default=20)
    subtotal = mapped_column(BigInteger(), nullable=False, default=0)
    discount_total = mapped_column(BigInteger(), nullable=False, default=0)
    tax_amount = mapped_column(BigInteger(), nullable=False, default=0)
    total = mapped_column(BigInteger(), nullable=False, default=0)
    terms = mapped_column(Text(), nullable=True)
    notes = mapped_column(Text(), nullable=True)
    needs_approval = mapped_column(Boolean(), nullable=False, default=False)
    approved_by = mapped_column(UUID(), nullable=True)
    approved_at = mapped_column(DateTime(timezone=True), nullable=True)
    sent_at = mapped_column(DateTime(timezone=True), nullable=True)
    decided_at = mapped_column(DateTime(timezone=True), nullable=True)
    pdf_file_id = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    version = mapped_column(Integer(), nullable=False, server_default=sa.text('1'))
    __table_args__ = (
        Index('ix_quotes_account_id', 'account_id', unique=False),
        Index('ix_quotes_number', 'number', unique=False),
        Index('ix_quotes_organization_id', 'organization_id', unique=False),
        Index('ix_quotes_owner_id', 'owner_id', unique=False),
        Index('ix_quotes_status', 'status', unique=False),
    )


class SequenceEnrollment(Base):
    __tablename__ = "sequence_enrollments"

    sequence_id = mapped_column(UUID(), ForeignKey("sequences.id", ondelete="CASCADE"), nullable=False)
    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="CASCADE"), nullable=False)
    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    current_step = mapped_column(Integer(), nullable=False, default=0)
    status = mapped_column(String(length=20), nullable=False, default="active")
    stop_reason = mapped_column(String(length=60), nullable=True)
    next_run_at = mapped_column(DateTime(timezone=True), nullable=True)
    variant = mapped_column(String(length=2), nullable=True)
    awaiting_validation_message_id = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_sequence_enrollments_account_id', 'account_id', unique=False),
        Index('ix_sequence_enrollments_contact_id', 'contact_id', unique=False),
        Index('ix_sequence_enrollments_next_run_at', 'next_run_at', unique=False),
        Index('ix_sequence_enrollments_organization_id', 'organization_id', unique=False),
        Index('ix_sequence_enrollments_sequence_id', 'sequence_id', unique=False),
        Index('ix_sequence_enrollments_status', 'status', unique=False),
    )


class ConversationMessage(Base):
    __tablename__ = "conversation_messages"

    conversation_id = mapped_column(UUID(), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    direction = mapped_column(String(length=10), nullable=False, default="in")
    body = mapped_column(Text(), nullable=False)
    sent_at = mapped_column(DateTime(timezone=True), nullable=False)
    analysis = mapped_column(JSONB, nullable=True)
    verified = mapped_column(Boolean(), nullable=False, default=False)
    corrected_intent = mapped_column(String(length=80), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_conversation_messages_conversation_id', 'conversation_id', unique=False),
    )


class Invoice(Base):
    __tablename__ = "invoices"


    @property
    def balance(self) -> int:
        """Reste dû : toujours recalculé à partir des paiements enregistrés."""
        return (self.total or 0) - (self.paid_amount or 0)

    lines = relationship("InvoiceLine", lazy="selectin", cascade="all, delete-orphan", order_by="InvoiceLine.position")
    payments = relationship("Payment", lazy="selectin", cascade="all, delete-orphan", order_by="Payment.paid_at")

    number = mapped_column(String(length=30), nullable=True)
    kind = mapped_column(String(length=10), nullable=False, default="facture")
    credited_invoice_id = mapped_column(UUID(), nullable=True)
    quote_id = mapped_column(UUID(), ForeignKey("quotes.id", ondelete="SET NULL"), nullable=True)
    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=False)
    status = mapped_column(String(length=25), nullable=False, default="Brouillon")
    issued_at = mapped_column(Date(), nullable=True)
    due_at = mapped_column(Date(), nullable=True)
    tax_rate = mapped_column(Numeric(precision=5, scale=2), nullable=False, default=20)
    subtotal = mapped_column(BigInteger(), nullable=False, default=0)
    discount_total = mapped_column(BigInteger(), nullable=False, default=0)
    tax_amount = mapped_column(BigInteger(), nullable=False, default=0)
    total = mapped_column(BigInteger(), nullable=False, default=0)
    paid_amount = mapped_column(BigInteger(), nullable=False, default=0)
    terms = mapped_column(Text(), nullable=True)
    pdf_file_id = mapped_column(UUID(), nullable=True)
    last_reminder_at = mapped_column(DateTime(timezone=True), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    version = mapped_column(Integer(), nullable=False, server_default=sa.text('1'))
    __table_args__ = (
        Index('ix_invoices_account_id', 'account_id', unique=False),
        Index('ix_invoices_due_at', 'due_at', unique=False),
        Index('ix_invoices_number', 'number', unique=False),
        Index('ix_invoices_organization_id', 'organization_id', unique=False),
        Index('ix_invoices_owner_id', 'owner_id', unique=False),
        Index('ix_invoices_status', 'status', unique=False),
    )


class QuoteLine(Base):
    __tablename__ = "quote_lines"

    quote_id = mapped_column(UUID(), ForeignKey("quotes.id", ondelete="CASCADE"), nullable=False)
    position = mapped_column(Integer(), nullable=False, default=0)
    product_id = mapped_column(UUID(), ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    description = mapped_column(String(length=500), nullable=False)
    kind = mapped_column(String(length=20), nullable=True)
    quantity = mapped_column(Integer(), nullable=False, default=1)
    unit_price = mapped_column(BigInteger(), nullable=False, default=0)
    discount_pct = mapped_column(Numeric(precision=5, scale=2), nullable=False, default=0)
    line_total = mapped_column(BigInteger(), nullable=False, default=0)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_quote_lines_quote_id', 'quote_id', unique=False),
    )


class Reply(Base):
    __tablename__ = "replies"

    message_id = mapped_column(UUID(), ForeignKey("outreach_messages.id", ondelete="SET NULL"), nullable=True)
    contact_id = mapped_column(UUID(), ForeignKey("contacts.id", ondelete="CASCADE"), nullable=True)
    account_id = mapped_column(UUID(), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=True)
    from_email = mapped_column(String(length=254), nullable=True)
    subject = mapped_column(String(length=300), nullable=True)
    body = mapped_column(Text(), nullable=False)
    received_at = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    label = mapped_column(String(length=30), nullable=False, default="autre")
    confidence = mapped_column(Float(), nullable=False, default=0)
    probabilities = mapped_column(JSONB, nullable=False, default=dict)
    sentiment = mapped_column(Float(), nullable=False, default=0)
    extracted = mapped_column(JSONB, nullable=False, default=dict)
    suggested_action = mapped_column(JSONB, nullable=False, default=dict)
    method = mapped_column(String(length=20), nullable=False, default="rules")
    corrected_label = mapped_column(String(length=30), nullable=True)
    handled = mapped_column(Boolean(), nullable=False, default=False)
    needs_review = mapped_column(Boolean(), nullable=False, default=False)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    organization_id = mapped_column(UUID(), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    owner_id = mapped_column(UUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_replies_account_id', 'account_id', unique=False),
        Index('ix_replies_contact_id', 'contact_id', unique=False),
        Index('ix_replies_handled', 'handled', unique=False),
        Index('ix_replies_label', 'label', unique=False),
        Index('ix_replies_message_id', 'message_id', unique=False),
        Index('ix_replies_organization_id', 'organization_id', unique=False),
        Index('ix_replies_owner_id', 'owner_id', unique=False),
        Index('ix_replies_received_at', 'received_at', unique=False),
    )


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"

    invoice_id = mapped_column(UUID(), ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False)
    position = mapped_column(Integer(), nullable=False, default=0)
    product_id = mapped_column(UUID(), ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    description = mapped_column(String(length=500), nullable=False)
    kind = mapped_column(String(length=20), nullable=True)
    quantity = mapped_column(Integer(), nullable=False, default=1)
    unit_price = mapped_column(BigInteger(), nullable=False, default=0)
    discount_pct = mapped_column(Numeric(precision=5, scale=2), nullable=False, default=0)
    line_total = mapped_column(BigInteger(), nullable=False, default=0)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    __table_args__ = (
        Index('ix_invoice_lines_invoice_id', 'invoice_id', unique=False),
    )


class Payment(Base):
    __tablename__ = "payments"

    invoice_id = mapped_column(UUID(), ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False)
    paid_at = mapped_column(Date(), nullable=False)
    amount = mapped_column(BigInteger(), nullable=False, default=0)
    method = mapped_column(String(length=30), nullable=False, default="Virement")
    reference = mapped_column(String(length=120), nullable=True)
    recorded_by = mapped_column(UUID(), nullable=True)
    id = mapped_column(UUID(), primary_key=True, default=uuid.uuid4)
    created_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow)
    updated_at = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), default=utcnow, onupdate=utcnow)
    __table_args__ = (
        Index('ix_payments_invoice_id', 'invoice_id', unique=False),
    )
