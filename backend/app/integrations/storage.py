"""Stockage des fichiers : Cloudinary si configuré, sinon disque local (développement).

Fichiers privés (PDF, documents, modèles) : type « authenticated » sur Cloudinary et liens signés
à durée limitée, générés seulement après vérification des droits par l'API.
"""

import asyncio
import hashlib
import time
from dataclasses import dataclass
from pathlib import Path

from app.core.config import settings
from app.core.security import make_signed_token, read_signed_token

_cloudinary_ready = False


def _cloudinary():
    global _cloudinary_ready
    import cloudinary

    if not _cloudinary_ready:
        cloudinary.config(cloudinary_url=settings.cloudinary_url, secure=True)
        _cloudinary_ready = True
    return cloudinary


def using_cloudinary() -> bool:
    return bool(settings.cloudinary_url)


@dataclass
class Stored:
    public_id: str
    storage: str
    resource_type: str
    access: str
    size: int
    sha256: str
    url: str | None


def folder(kind: str) -> str:
    return f"pilotix/{settings.env}/{kind}"


async def put(data: bytes, kind: str, filename: str, private: bool = True, resource_type: str = "raw") -> Stored:
    digest = hashlib.sha256(data).hexdigest()
    safe = "".join(c if c.isalnum() or c in "-_." else "_" for c in filename)[:120]
    public_id = f"{folder(kind)}/{int(time.time())}_{digest[:10]}_{safe}"
    if using_cloudinary():
        cld = _cloudinary()

        def _upload():
            return cld.uploader.upload(
                data, public_id=public_id, resource_type=resource_type,
                type="authenticated" if private else "upload", overwrite=False,
            )

        res = await asyncio.to_thread(_upload)
        return Stored(res["public_id"], "cloudinary", resource_type, "private" if private else "public",
                      len(data), digest, None if private else res.get("secure_url"))
    path = Path(settings.local_storage_dir) / public_id
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    url = None if private else f"{settings.public_api_url}/api/v1/files/local/{make_signed_token(public_id, 'file')}"
    return Stored(public_id, "local", resource_type, "private" if private else "public", len(data), digest, url)


def signed_url(public_id: str, storage: str, resource_type: str = "raw", ttl: int = 600) -> str:
    if storage == "cloudinary":
        _cloudinary()
        from cloudinary.utils import private_download_url

        return private_download_url(public_id, "", resource_type=resource_type, type="authenticated",
                                    expires_at=int(time.time()) + ttl, attachment=False)
    expires = int(time.time()) + ttl
    return f"{settings.public_api_url}/api/v1/files/local/{make_signed_token(f'{public_id}|{expires}', 'file')}"


def resolve_local_token(token: str) -> Path | None:
    value = read_signed_token(token, "file")
    if not value:
        return None
    public_id, _, expires = value.partition("|")
    if expires and int(expires) < time.time():
        return None
    path = (Path(settings.local_storage_dir) / public_id).resolve()
    if not str(path).startswith(str(Path(settings.local_storage_dir).resolve())):
        return None
    return path if path.exists() else None


async def get_bytes(public_id: str, storage: str, resource_type: str = "raw") -> bytes:
    if storage == "local":
        return (Path(settings.local_storage_dir) / public_id).read_bytes()
    import httpx

    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.get(signed_url(public_id, storage, resource_type, ttl=120))
        resp.raise_for_status()
        return resp.content


def upload_signature(kind: str, allowed_formats: list[str]) -> dict:
    """Signature pour un envoi direct du navigateur vers Cloudinary (sans passer par le serveur)."""
    if not using_cloudinary():
        return {"mode": "api", "uploadUrl": f"{settings.public_api_url}/api/v1/files"}
    cld = _cloudinary()
    from cloudinary.utils import api_sign_request

    params = {"timestamp": int(time.time()), "folder": folder(kind), "allowed_formats": ",".join(allowed_formats)}
    cfg = cld.config()
    params["signature"] = api_sign_request(params, cfg.api_secret)
    return {"mode": "cloudinary", "cloudName": cfg.cloud_name, "apiKey": cfg.api_key,
            "uploadUrl": f"https://api.cloudinary.com/v1_1/{cfg.cloud_name}/auto/upload", "params": params}


async def delete(public_id: str, storage: str, resource_type: str = "raw") -> None:
    if storage == "cloudinary":
        cld = _cloudinary()
        await asyncio.to_thread(cld.uploader.destroy, public_id, resource_type=resource_type, type="authenticated")
    else:
        p = Path(settings.local_storage_dir) / public_id
        if p.exists():
            p.unlink()


MAGIC = {
    b"%PDF": "application/pdf",
    b"\x89PNG": "image/png",
    b"\xff\xd8\xff": "image/jpeg",
    b"GIF8": "image/gif",
    b"RIFF": "image/webp",
    b"PK\x03\x04": "application/zip",  # docx
}


def sniff(data: bytes, filename: str) -> str | None:
    for sig, mime in MAGIC.items():
        if data.startswith(sig):
            if mime == "application/zip" and filename.lower().endswith(".docx"):
                return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            return mime
    try:
        data[:4096].decode("utf-8")
        if filename.lower().endswith((".txt", ".md", ".csv")):
            return "text/plain"
    except UnicodeDecodeError:
        return None
    return None
