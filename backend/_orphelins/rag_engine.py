import re
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.knowledge import KnowledgeChunk, KnowledgeDoc


def chunk_text_with_overlap(
    raw_text: str, target_words: int = 500, overlap_ratio: float = 0.15
) -> list[str]:
    """
    4.8.2 (étape 2) : Découpe un document en morceaux d'environ 500 mots
    avec un chevauchement de 15 % pour préserver le contexte entre paragraphes.
    """
    cleaned = re.sub(r"\n{3,}", "\n\n", raw_text.strip())
    words = cleaned.split()
    if not words:
        return []

    overlap_words = max(1, int(target_words * overlap_ratio))
    step = max(1, target_words - overlap_words)
    chunks: list[str] = []

    for start in range(0, len(words), step):
        segment = " ".join(words[start : start + target_words])
        chunks.append(segment)
        if start + target_words >= len(words):
            break

    return chunks


async def index_knowledge_document(
    db: AsyncSession,
    *,
    doc: KnowledgeDoc,
    embed_fn: Any,
) -> int:
    """
    KB-03 : Découpe le document, calcule les embeddings (768 dimensions)
    et les stocke dans PostgreSQL (pgvector).
    """
    # Supprimer les anciens morceaux si réindexation
    await db.execute(
        text("DELETE FROM knowledge_chunks WHERE document_id = :doc_id"),
        {"doc_id": str(doc.id)},
    )

    chunks = chunk_text_with_overlap(doc.content or "")
    for idx, chunk_text in enumerate(chunks):
        vector_768 = await embed_fn(chunk_text, task_type="RETRIEVAL_DOCUMENT")
        db.add(
            KnowledgeChunk(
                organization_id=doc.organization_id,
                document_id=doc.id,
                chunk_index=idx,
                content=chunk_text,
                embedding=vector_768,
            )
        )

    doc.chunk_count = len(chunks)
    await db.flush()
    return len(chunks)


async def hybrid_rag_search(
    db: AsyncSession,
    *,
    organization_id: UUID,
    query: str,
    query_embedding: list[float],
    top_k: int = 5,
    rrf_k: int = 60,
) -> list[dict[str, Any]]:
    """
    KB-04 & 4.8.2 (étape 5) : Recherche hybride combinant 20 résultats vectoriels (pgvector)
    et 20 résultats plein texte français (tsvector), fusionnés par rang réciproque (RRF).
    """
    vec_literal = "[" + ",".join(f"{x:.6f}" for x in query_embedding) + "]"

    # 1. Top 20 par distance cosinus (pgvector)
    vec_sql = text(
        """
        SELECT kc.id, kc.document_id, kd.title AS doc_title, kc.content,
               1 - (kc.embedding <=> CAST(:vec AS vector)) AS cosine_sim
        FROM knowledge_chunks kc
        JOIN knowledge_docs kd ON kd.id = kc.document_id
        WHERE kc.organization_id = :org_id
        ORDER BY kc.embedding <=> CAST(:vec AS vector) ASC
        LIMIT 20
        """
    )
    vec_rows = (
        await db.execute(vec_sql, {"vec": vec_literal, "org_id": str(organization_id)})
    ).mappings().all()

    # 2. Top 20 par recherche plein texte français (ts_rank_cd)
    fts_sql = text(
        """
        SELECT kc.id, kc.document_id, kd.title AS doc_title, kc.content,
               ts_rank_cd(to_tsvector('french', kc.content), plainto_tsquery('french', :q)) AS text_rank
        FROM knowledge_chunks kc
        JOIN knowledge_docs kd ON kd.id = kc.document_id
        WHERE kc.organization_id = :org_id
          AND to_tsvector('french', kc.content) @@ plainto_tsquery('french', :q)
        ORDER BY text_rank DESC
        LIMIT 20
        """
    )
    fts_rows = (
        await db.execute(fts_sql, {"q": query, "org_id": str(organization_id)})
    ).mappings().all()

    # 3. Fusion par Reciprocal Rank Fusion (RRF)
    scores: dict[str, dict[str, Any]] = {}
    for rank, row in enumerate(vec_rows, start=1):
        cid = str(row["id"])
        scores[cid] = {
            "chunkId": cid,
            "documentId": str(row["document_id"]),
            "docTitle": row["doc_title"],
            "content": row["content"],
            "cosineSim": round(float(row["cosine_sim"]), 4),
            "rrfScore": 1.0 / (rrf_k + rank),
        }

    for rank, row in enumerate(fts_rows, start=1):
        cid = str(row["id"])
        if cid not in scores:
            scores[cid] = {
                "chunkId": cid,
                "documentId": str(row["document_id"]),
                "docTitle": row["doc_title"],
                "content": row["content"],
                "cosineSim": 0.0,
                "rrfScore": 0.0,
            }
        scores[cid]["rrfScore"] += 1.0 / (rrf_k + rank)

    ranked = sorted(scores.values(), key=lambda x: x["rrfScore"], reverse=True)
    return ranked[:top_k]


def verify_generated_citations(
    generated_body: str,
    citations: list[dict[str, Any]],
    retrieved_chunks: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    4.8.2 (étape 7) & Scénario R7 :
    - Vérifie que chaque passage cité existe réellement dans le morceau source.
    - Détecte toute phrase contenant un chiffre ou une promesse commerciale sans citation [n].
    """
    chunk_map = {str(c["chunkId"]): c["content"].lower() for c in retrieved_chunks}
    verified_citations = []
    blocking_alerts: list[str] = []

    for cit in citations:
        n = cit.get("n")
        cid = str(cit.get("chunkId", ""))
        excerpt = (cit.get("excerpt") or "").strip()
        source_text = chunk_map.get(cid, "")
        is_valid = bool(excerpt) and (excerpt.lower() in source_text)
        if not is_valid:
            blocking_alerts.append(f"Citation [{n}] introuvable ou altérée par rapport à la source.")
        verified_citations.append({**cit, "verified": is_valid})

    # Détection de promesses chiffrées non sourcées (R7)
    sentences = re.split(r"(?<=[.!?])\s+", generated_body.strip())
    for sentence in sentences:
        has_number_or_promise = bool(re.search(r"\b\d+(?:[.,]\d+)?\s*(?:%|ar|ariary|jours?|heures?|mois|ans?)\b", sentence, re.I))
        has_citation_tag = bool(re.search(r"\[\d+\]", sentence))
        if has_number_or_promise and not has_citation_tag:
            blocking_alerts.append(
                f"Affirmation chiffrée non sourcée détectée : « {sentence.strip()} »"
            )

    return {
        "citations": verified_citations,
        "blockingAlerts": blocking_alerts,
        "isGrounded": len(blocking_alerts) == 0,
    }