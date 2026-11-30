"""Import de prospects en 4 étapes : lecture, association des colonnes, aperçu avec erreurs ligne par
ligne (doublons, e-mails invalides, exclusions), puis création en tâche de fond."""

import csv
import io
import re
import uuid
from datetime import UTC, datetime

from rapidfuzz import fuzz
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import email_hash
from app.models import Account, Contact, Job, SuppressionEntry
from app.services import normalize

TARGETS = {
    "name": ["entreprise", "société", "societe", "company", "raison sociale", "organisation", "compte"],
    "first_name": ["prénom", "prenom", "first name", "firstname"],
    "last_name": ["nom de famille", "last name", "lastname", "nom"],
    "full_name": ["contact", "nom complet", "full name", "interlocuteur"],
    "job_title": ["poste", "fonction", "titre", "job title", "rôle", "role"],
    "email": ["e-mail", "email", "mail", "courriel", "adresse e-mail"],
    "phone": ["téléphone", "telephone", "tél", "tel", "mobile", "phone"],
    "sector": ["secteur", "industrie", "activité", "activite", "sector", "industry"],
    "city": ["ville", "city", "localité", "localite"],
    "employees": ["effectif", "salariés", "salaries", "employés", "employes", "taille", "employees", "headcount"],
    "estimated_budget": ["budget", "budget estimé", "budget estime"],
    "website": ["site", "site web", "website", "url", "domaine"],
    "need_summary": ["besoin", "besoins", "need", "commentaire", "notes"],
    "expected_offer": ["offre", "offre envisagée", "produit", "service"],
    "linkedin_url": ["linkedin", "profil linkedin"],
    "tags": ["tags", "étiquettes", "etiquettes"],
}
MAX_ROWS = 5000


def parse(content: str) -> tuple[list[str], list[list[str]]]:
    content = content.lstrip("﻿").strip()
    if not content:
        return [], []
    sample = content[:5000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=";,\t|")
    except csv.Error:
        dialect = csv.excel
        dialect.delimiter = ";" if sample.count(";") > sample.count(",") else ","
    reader = csv.reader(io.StringIO(content), dialect)
    rows = [r for r in reader if any(c.strip() for c in r)]
    if not rows:
        return [], []
    return [h.strip() for h in rows[0]], rows[1:MAX_ROWS + 1]


def auto_mapping(headers: list[str]) -> dict[str, str | None]:
    """Associe chaque colonne à un champ. « nom » devient le nom de famille seulement si une
    colonne entreprise existe ailleurs."""
    mapping: dict[str, str | None] = {}
    used: set[str] = set()
    lowered = [normalize.strip_accents(h.lower().strip()) for h in headers]
    for target, syns in TARGETS.items():
        for i, h in enumerate(lowered):
            if headers[i] in mapping:
                continue
            if any(h == normalize.strip_accents(s) for s in syns):
                mapping[headers[i]] = target
                used.add(target)
                break
    for i, h in enumerate(lowered):  # correspondances partielles
        if headers[i] in mapping:
            continue
        for target, syns in TARGETS.items():
            if target not in used and any(normalize.strip_accents(s) in h for s in syns if len(s) > 3):
                mapping[headers[i]] = target
                used.add(target)
                break
    if "name" not in used:
        for col, tgt in mapping.items():
            if tgt == "last_name":
                mapping[col] = "name"
                break
    for h in headers:
        mapping.setdefault(h, None)
    return mapping


def _to_int(value: str) -> int | None:
    digits = re.sub(r"[^\d]", "", value or "")
    return int(digits) if digits else None


def row_to_record(headers: list[str], row: list[str], mapping: dict) -> dict:
    rec: dict = {}
    for i, h in enumerate(headers):
        target = mapping.get(h)
        if target and i < len(row) and row[i].strip():
            rec[target] = row[i].strip()
    if "full_name" in rec and not rec.get("first_name"):
        parts = rec.pop("full_name").split(" ", 1)
        rec["first_name"], rec["last_name"] = parts[0], parts[1] if len(parts) > 1 else None
    rec.pop("full_name", None)
    for f in ("employees", "estimated_budget"):
        if f in rec:
            rec[f] = _to_int(rec[f])
    if "email" in rec:
        rec["email"] = rec["email"].lower()
    if "sector" in rec:
        rec["sector"] = normalize.normalize_sector(rec["sector"])
    if "phone" in rec:
        rec["phone"] = normalize.normalize_phone(rec["phone"])
    for f in ("name", "first_name", "last_name", "city"):
        if f in rec:
            rec[f] = normalize.normalize_name(rec[f])
    if "tags" in rec:
        rec["tags"] = [t.strip() for t in re.split(r"[,|]", rec["tags"]) if t.strip()]
    return rec


async def analyze(db: AsyncSession, org_id: uuid.UUID, content: str, mapping: dict | None = None) -> dict:
    headers, rows = parse(content)
    if not headers:
        return {"columns": [], "mapping": {}, "rows": [], "stats": {"total": 0}}
    mapping = mapping or auto_mapping(headers)
    existing = (await db.execute(select(Account.id, Account.name, Account.domain).where(Account.organization_id == org_id))).all()
    existing_emails = {e for (e,) in (await db.execute(
        select(func.lower(Contact.email)).join(Account, Account.id == Contact.account_id)
        .where(Account.organization_id == org_id, Contact.email.isnot(None)))).all()}
    suppressed = {h for (h,) in (await db.execute(select(SuppressionEntry.value_hash).where(SuppressionEntry.organization_id == org_id))).all()}
    seen_emails: dict[str, int] = {}
    seen_names: dict[str, int] = {}
    out, stats = [], {"total": len(rows), "valid": 0, "errors": 0, "invalidEmails": 0, "duplicates": 0, "suppressed": 0}
    for idx, row in enumerate(rows, start=2):
        rec = row_to_record(headers, row, mapping)
        errors, warnings, duplicate_of = [], [], None
        if not rec.get("name"):
            errors.append("Nom d'entreprise manquant.")
        email = rec.get("email")
        if email:
            ok, _ = normalize.check_syntax(email)
            if not ok:
                errors.append(f"E-mail invalide : {email}")
                stats["invalidEmails"] += 1
            elif email_hash(email) in suppressed:
                errors.append("Contact présent dans la liste d'exclusion.")
                stats["suppressed"] += 1
        key = normalize.strip_accents((rec.get("name") or "").lower())
        if email and email in seen_emails:
            duplicate_of = f"ligne {seen_emails[email]}"
        elif key and key in seen_names and not email:
            duplicate_of = f"ligne {seen_names[key]}"
        elif email and email in existing_emails:
            duplicate_of = "fiche existante (même e-mail)"
        else:
            domain = normalize.domain_of(rec.get("website") or email)
            for _eid, ename, edomain in existing:
                if (domain and edomain == domain and domain not in ("gmail.com", "yahoo.fr", "yahoo.com", "hotmail.com")) or \
                        (key and fuzz.token_set_ratio(key, normalize.strip_accents(ename.lower())) >= 92):
                    duplicate_of = f"fiche existante : {ename}"
                    break
        if duplicate_of:
            errors.append(f"Doublon probable ({duplicate_of}).")
            stats["duplicates"] += 1
        if not email:
            warnings.append("Pas d'e-mail : le prospect ne pourra pas recevoir de séquence.")
        if email:
            seen_emails.setdefault(email, idx)
        if key:
            seen_names.setdefault(key, idx)
        stats["errors" if errors else "valid"] += 1
        out.append({"line": idx, "values": rec, "errors": errors, "warnings": warnings, "duplicateOf": duplicate_of})
    return {"columns": headers, "mapping": mapping, "rows": out, "stats": stats}


async def run(db: AsyncSession, job_id: uuid.UUID, org_id: uuid.UUID, user_id: uuid.UUID, user_role: str, content: str,
              mapping: dict | None, source: str, basis: str, owner_id: uuid.UUID | None, include_errors: bool = False) -> dict:
    from app.core.deps import CurrentUser
    from app.models import User
    from app.services import accounts as acc_svc
    from app.services import audit, scoring

    job = await db.get(Job, job_id)
    user = await db.get(User, user_id)
    current = CurrentUser(user=user)
    analysis = await analyze(db, org_id, content, mapping)
    rows = [r for r in analysis["rows"] if include_errors or not r["errors"]]
    job.status, job.total = "running", len(rows)
    await db.commit()
    created: list[Account] = []
    owner = user_id if user_role == "commercial" else (owner_id or user_id)
    for i, r in enumerate(rows, start=1):
        v = r["values"]
        account = Account(
            organization_id=org_id, owner_id=owner, contacts=[], name=v.get("name") or "Sans nom", kind="prospect",
            sector=v.get("sector"), city=v.get("city"), website=v.get("website"), employees=v.get("employees"),
            estimated_budget=v.get("estimated_budget"), need_summary=v.get("need_summary"), expected_offer=v.get("expected_offer"),
            origin=source, tags=v.get("tags") or [], domain=normalize.domain_of(v.get("website") or v.get("email")), stage="Nouveau",
        )
        db.add(account)
        await db.flush()
        if v.get("email") or v.get("first_name") or v.get("last_name"):
            try:
                await acc_svc.add_contact(db, current, account, {
                    "first_name": v.get("first_name"), "last_name": v.get("last_name"), "job_title": v.get("job_title"),
                    "email": v.get("email"), "phone": v.get("phone"), "linkedin_url": v.get("linkedin_url"), "is_primary": True,
                    "consent": {"basis": basis, "source": source},
                }, source)
            except Exception:
                pass  # contact exclu : on garde l'entreprise sans le contact
        created.append(account)
        if i % 50 == 0:
            job.progress = i
            await db.commit()
    for start in range(0, len(created), 200):
        await scoring.score_accounts(db, created[start:start + 200])
    job.progress, job.status = len(rows), "done"
    job.result = {"created": len(created), "skipped": analysis["stats"]["total"] - len(rows), "stats": analysis["stats"],
                  "accountIds": [str(a.id) for a in created[:500]]}
    await audit.record(db, "account.imported", "account", None, actor_label=user.full_name, org_id=org_id,
                       after={"created": len(created), "source": source, "at": datetime.now(UTC).isoformat()})
    await db.commit()
    return job.result
