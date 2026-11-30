import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, File, Form, UploadFile
from pydantic import Field
from sqlalchemy import select

from app.core.deps import DB, Current, Manager, Writer
from app.core.errors import BadRequest, NotFound
from app.integrations import storage
from app.models import KnowledgeChunk, KnowledgeDoc
from app.schemas.common import Message, Schema
from app.services import audit, files, knowledge
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Base de connaissances"])
Kind = Literal["offre", "argumentaire", "cas client", "objection", "FAQ", "produit"]
STALE_DAYS = 90
MAX_FILE = 10_000_000


class DocIn(Schema):
    title: str = Field(min_length=2, max_length=300)
    kind: Kind
    content: str = Field(min_length=10, max_length=500_000)
    tags: list[str] = []


class DocPatch(Schema):
    title: str | None = None
    kind: Kind | None = None
    content: str | None = Field(None, min_length=10, max_length=500_000)
    tags: list[str] | None = None


class SearchIn(Schema):
    query: str = Field(min_length=2, max_length=500)
    k: int = Field(5, ge=1, le=20)


class AskIn(Schema):
    question: str = Field(min_length=3, max_length=1000)


def doc_out(d: KnowledgeDoc) -> dict:
    stale = d.updated_at < datetime.now(UTC) - timedelta(days=STALE_DAYS)
    return {"id": d.id, "title": d.title, "kind": d.kind, "tags": d.tags, "updatedAt": d.updated_at, "chunks": d.chunk_count,
            "indexStatus": d.index_status, "embeddingModel": d.embedding_model, "stale": stale, "productId": d.product_id,
            "fileId": d.file_id, "length": len(d.content)}


async def _doc(db, current, doc_id) -> KnowledgeDoc:
    d = await db.get(KnowledgeDoc, doc_id)
    if not d or d.organization_id != current.org_id:
        raise NotFound("Document")
    return d


@router.get("/knowledge/docs")
async def list_docs(current: Current, db: DB, kind: str | None = None, q: str | None = None):
    stmt = select(KnowledgeDoc).where(KnowledgeDoc.organization_id == current.org_id)
    if kind:
        stmt = stmt.where(KnowledgeDoc.kind == kind)
    if q:
        stmt = stmt.where(KnowledgeDoc.title.ilike(f"%{q}%"))
    docs = (await db.execute(stmt.order_by(KnowledgeDoc.updated_at.desc()))).scalars().all()
    return {"items": [doc_out(d) for d in docs], **await knowledge.stats(db, current.org_id),
            "staleCount": sum(1 for d in docs if doc_out(d)["stale"])}


@router.post("/knowledge/docs", status_code=201)
async def create_doc(body: DocIn, current: Manager, db: DB):
    d = KnowledgeDoc(organization_id=current.org_id, **body.model_dump(), index_status="pending")
    db.add(d)
    await db.flush()
    await audit.record(db, "knowledge.created", "knowledge", d.id, current=current, after={"title": d.title})
    job = await enqueue("index_document", doc_id=str(d.id))
    return {**doc_out(d), "indexing": job}


@router.post("/knowledge/docs/upload", status_code=201)
async def upload_doc(current: Manager, db: DB, file: UploadFile = File(...), kind: Kind = Form(...), title: str | None = Form(None),
                     tags: str | None = Form(None)):
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise BadRequest("Fichier trop volumineux (10 Mo maximum).")
    name = file.filename or "document.txt"
    mime = storage.sniff(data, name)
    if mime is None or not name.lower().endswith((".pdf", ".docx", ".md", ".txt")):
        raise BadRequest("Formats acceptés : PDF, Word (.docx), Markdown, texte.")
    try:
        text = knowledge.extract_text(data, name)
    except Exception as exc:
        raise BadRequest("Impossible de lire ce fichier.") from exc
    if len(text.strip()) < 10:
        raise BadRequest("Aucun texte exploitable dans ce fichier (PDF scanné ?).")
    rec = await files.store(db, current.org_id, data, "kb", name, entity="knowledge", content_type=mime, uploaded_by=current.id)
    d = KnowledgeDoc(organization_id=current.org_id, title=title or name.rsplit(".", 1)[0], kind=kind, content=text,
                     tags=[t.strip() for t in (tags or "").split(",") if t.strip()], file_id=rec.id, index_status="pending")
    db.add(d)
    await db.flush()
    rec.entity_id = d.id
    await audit.record(db, "knowledge.uploaded", "knowledge", d.id, current=current, after={"title": d.title, "file": name})
    await enqueue("index_document", doc_id=str(d.id))
    return doc_out(d)


@router.get("/knowledge/docs/{doc_id}")
async def get_doc(doc_id: uuid.UUID, current: Current, db: DB):
    d = await _doc(db, current, doc_id)
    chunks = (await db.execute(select(KnowledgeChunk.position, KnowledgeChunk.heading, KnowledgeChunk.text)
                               .where(KnowledgeChunk.doc_id == d.id).order_by(KnowledgeChunk.position))).all()
    return {**doc_out(d), "content": d.content,
            "chunkList": [{"position": p, "heading": h, "text": t, "words": len(t.split())} for p, h, t in chunks]}


@router.patch("/knowledge/docs/{doc_id}")
async def update_doc(doc_id: uuid.UUID, body: DocPatch, current: Manager, db: DB):
    d = await _doc(db, current, doc_id)
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(d, k, v)
    d.updated_at = datetime.now(UTC)
    if "content" in data or "title" in data:
        d.index_status = "pending"
        await enqueue("index_document", doc_id=str(d.id))
    await audit.record(db, "knowledge.updated", "knowledge", d.id, current=current)
    return doc_out(d)


@router.post("/knowledge/docs/{doc_id}/reindex")
async def reindex(doc_id: uuid.UUID, current: Manager, db: DB):
    d = await _doc(db, current, doc_id)
    d.index_status = "pending"
    await enqueue("index_document", doc_id=str(d.id))
    return doc_out(d)


@router.delete("/knowledge/docs/{doc_id}", response_model=Message)
async def delete_doc(doc_id: uuid.UUID, current: Manager, db: DB):
    d = await _doc(db, current, doc_id)
    await audit.record(db, "knowledge.deleted", "knowledge", d.id, current=current, before={"title": d.title})
    await db.delete(d)
    return Message(message="Document supprimé.")


@router.post("/knowledge/search")
async def search(body: SearchIn, current: Current, db: DB):
    return {"query": body.query, "results": await knowledge.search(db, current.org_id, body.query, k=body.k)}


@router.post("/knowledge/ask")
async def ask(body: AskIn, current: Writer, db: DB):
    return await knowledge.ask(db, current.org_id, body.question, current.id)
