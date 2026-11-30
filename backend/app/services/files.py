import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.integrations import storage
from app.models import FileRecord


async def store(db: AsyncSession, org_id: uuid.UUID, data: bytes, kind: str, filename: str, *, entity: str | None = None,
                entity_id: uuid.UUID | None = None, private: bool = True, content_type: str | None = None,
                uploaded_by: uuid.UUID | None = None, resource_type: str = "raw") -> FileRecord:
    stored = await storage.put(data, kind, filename, private=private, resource_type=resource_type)
    rec = FileRecord(organization_id=org_id, public_id=stored.public_id, storage=stored.storage, resource_type=stored.resource_type,
                     access=stored.access, filename=filename, content_type=content_type, size=stored.size, sha256=stored.sha256,
                     url=stored.url, entity=entity, entity_id=entity_id, uploaded_by=uploaded_by)
    db.add(rec)
    await db.flush()
    return rec


def url_for(rec: FileRecord, ttl: int = 600) -> str:
    if rec.access == "public" and rec.url:
        return rec.url
    return storage.signed_url(rec.public_id, rec.storage, rec.resource_type, ttl)
