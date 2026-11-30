"""Remplace toutes les données par celles du dossier IA (IA/data/datasets) et crée les trois comptes de départ.

Ce que fait le script, dans l'ordre :
1. Efface TOUT le contenu de la base (comptes de test, ventes, messages, journal d'audit…) et les anciens fichiers
   de modèles. Seul le schéma (migrations Alembic) est conservé.
2. Crée l'organisation et trois comptes — Responsable, Commercial, Évaluateur — avec des mots de passe provisoires
   affichés une seule fois et à changer obligatoirement à la première connexion.
3. Installe le référentiel de l'entreprise : catalogue (20 offres), stock, profils de client idéal, base de connaissances.
4. Charge les 3 000 prospects de `prospects_synthetiques.csv` — exactement ceux sur lesquels les modèles du dossier IA
   sont entraînés et évalués — avec leurs contacts, consentements et signaux d'achat. Les dates sont décalées pour que
   le prospect le plus récent date d'il y a trois jours (l'ordre et les écarts sont conservés).
5. Rejoue l'historique de prospection à partir de l'étiquette du jeu (« réponse positive sous 30 jours ») :
   premier message pour chaque prospect, réponses tirées de `reponses_entrainement.csv` (classées par le classifieur
   du backend), conversions en clients avec devis, factures, paiements et ventes (calculés par les services métier),
   opportunités en cours ou perdues, tâches de suivi.
6. Entraîne les modèles de scoring sur le même jeu, active le meilleur, note tous les comptes et calcule les segments
   avec leur taux de réponse observé.

Les données restent synthétiques (générées par IA/data/generer_donnees.py, graine fixe) : elles sont réalistes et
cohérentes avec les évaluations du dossier IA, mais ne décrivent pas de vraies entreprises. Les e-mails utilisent le
domaine réservé .example : aucun message ne peut atteindre une vraie personne.

Usage (depuis backend/) :
    python -m scripts.charger_donnees --confirmer [--donnees ../IA/data/datasets] [--prefixe-email nexatech.example]
Dans Docker : docker compose exec api python -m scripts.charger_donnees --confirmer   (jeux montés dans /app/datasets)
"""

import argparse
import asyncio
import csv
import math
import random
import shutil
import uuid
from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import CurrentUser
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import (
    Account,
    BuyingSignal,
    IcpProfile,
    KnowledgeDoc,
    Notification,
    Opportunity,
    Organization,
    Product,
    StockItem,
    Task,
    User,
)
from scripts.seed_demo import NEEDS, PRODUCTS, SIGNALS

GRAINE = 2026
ORG_NAME = "NexaTech Solutions"

ACCOUNTS = [  # rôle, nom affiché, partie locale de l'e-mail, objectif de ventes (Ar sur la période)
    ("responsable", "Responsable commercial", "responsable", None),
    ("commercial", "Commercial terrain", "commercial", 180_000_000),
    ("evaluateur", "Évaluateur", "evaluateur", None),
]

DESCRIPTIONS = {
    "PR-014": "Portable 14 pouces professionnel, Intel Core i5, 16 Go, SSD 512 Go. Garantie un an pièces et main-d'œuvre.",
    "PR-015": "Portable 15,6 pouces pour la bureautique intensive, Intel Core i5, 16 Go, SSD 512 Go.",
    "PR-016": "Poste fixe compact pour l'accueil et la comptabilité, Intel Core i5, 8 Go, SSD 256 Go.",
    "PR-013": "Pare-feu nouvelle génération pour 50 postes : filtrage, VPN, protection contre les intrusions.",
    "PR-020": "Commutateur administrable 24 ports Gigabit pour réseau d'entreprise.",
    "PR-021": "Borne Wi-Fi 6 professionnelle, gestion centralisée, jusqu'à 100 appareils.",
    "PR-022": "Serveur de fichiers et de sauvegarde 4 disques, synchronisation et instantanés.",
    "PR-023": "Onduleur 1500 VA : protège un serveur ou trois postes contre les coupures.",
    "PR-024": "Imprimante laser monochrome réseau, recto verso automatique.",
    "PR-025": "Serveur tour pour PME : virtualisation, fichiers, applications métier.",
    "LI-001": "Licence annuelle par utilisateur : messagerie, Office en ligne et sur poste, Teams, 1 To de stockage.",
    "LI-002": "Protection antivirus et anti-rançongiciel, licence annuelle par poste.",
    "SV-001": "Assistance illimitée par téléphone et à distance, interventions sur site, délai de réponse quatre heures ouvrées.",
    "SV-002": "Migration de la messagerie, des fichiers et des serveurs vers le cloud en quatre semaines, formation incluse.",
    "SV-003": "Audit de deux jours : failles prioritaires, sauvegardes, accès distants, plan d'action classé par urgence.",
    "SV-004": "Journée de formation des équipes : hameçonnage, mots de passe, bonnes pratiques.",
    "SV-005": "Visite trimestrielle : mises à jour, nettoyage, vérification des sauvegardes et du réseau.",
    "SV-006": "Site vitrine responsive, référencement de base, formation à la mise à jour des contenus.",
    "SV-007": "Hébergement du site et sauvegarde externalisée quotidienne des données pendant un an.",
    "SV-008": "Câblage, baies, Wi-Fi et configuration réseau des locaux, recette et documentation.",
}

KB = [
    ("Offre migration cloud", "offre", "# Migration cloud\n\nNexaTech Solutions migre la messagerie, les fichiers et les serveurs vers le cloud en quatre semaines en moyenne, "
     "sans interruption de service pendant les heures ouvrées. Le forfait comprend l'audit de départ, la migration, la formation des utilisateurs et un mois de support.\n\n"
     "# Sécurité\n\nLes données sont sauvegardées chaque jour et chiffrées. L'équipe support est basée à Antananarivo et répond en moins de quatre heures ouvrées."),
    ("Argumentaire cybersécurité", "argumentaire", "# Pourquoi un audit\n\nUn audit de cybersécurité de deux jours identifie les failles prioritaires : mots de passe, mises à jour, "
     "sauvegardes et accès distants. Il se termine par un plan d'action classé par urgence.\n\n# Pare-feu\n\nLe pare-feu FortiGate 60F filtre le trafic et protège "
     "jusqu'à 50 postes. Il est installé et configuré par nos techniciens certifiés."),
    ("Cas type : renouvellement d'un parc", "cas client", "# Situation de départ\n\nUne structure de santé de 120 salariés utilise des postes de plus de huit ans : "
     "lenteurs, pannes fréquentes, mises à jour impossibles.\n\n# Démarche\n\nRemplacement progressif de 40 postes, mise en place du support annuel et d'une "
     "maintenance trimestrielle. Ce cas type illustre la démarche ; les résultats chiffrés d'un client réel ne sont cités qu'avec son accord."),
    ("Réponses aux objections", "objection", "# Le prix\n\nLorsque le budget est serré, nous proposons un démarrage par un audit de deux jours, facturé séparément, "
     "puis un plan par étapes.\n\n# Nous avons déjà un prestataire\n\nNous pouvons intervenir en complément, par exemple pour la cybersécurité ou la sauvegarde, sans remplacer votre prestataire actuel."),
    ("FAQ commerciale", "FAQ", "# Délais\n\nLe matériel en stock est livré sous 48 heures à Antananarivo et sous 5 jours en province.\n\n# Paiement\n\n"
     "Les factures sont payables à 30 jours, par virement, chèque ou Mobile Money.\n\n# Garantie\n\nLes ordinateurs portables sont garantis un an pièces et main-d'œuvre."),
    ("Offre équipement des agences", "offre", "# Équipement clé en main\n\nPour l'ouverture d'une agence, nous fournissons postes, imprimante, réseau Wi-Fi et câblage, "
     "installés en une semaine. Un technicien configure les accès et forme l'équipe sur place."),
]

# Noms d'entreprises : racine malgache + activité du secteur (déterministe, unique grâce au numéro d'ordre).
RACINES = ["Mada", "Tsara", "Vola", "Fanilo", "Hasina", "Soa", "Aina", "Mamy", "Lalana", "Rano", "Tany", "Vary", "Kintana", "Ala", "Zava", "Fitia",
           "Feno", "Hery", "Mahery", "Sambatra", "Tiana", "Voninkazo", "Ravinala", "Lanto"]
ACTIVITE = {"Technologie": "Tech", "Finance": "Finance", "Banque": "Crédit", "Santé": "Santé", "Éducation": "Formation", "Transport": "Transports",
            "Logistique": "Logistique", "Hôtellerie": "Hôtels", "Agriculture": "Agro", "Commerce": "Distribution", "Industrie": "Industries", "ONG": "Développement"}
PRENOMS = ["Lova", "Haja", "Fara", "Rindra", "Tojo", "Nirina", "Voahirana", "Andry", "Mialy", "Fenitra", "Ravo", "Sitraka", "Hanta", "Njaka", "Tahina", "Zo",
           "Hery", "Mamisoa", "Onja", "Tsiry", "Fanja", "Mahefa", "Volatiana", "Rado"]
NOMS = ["Rakotomalala", "Raveloson", "Andriamanana", "Rasolofo", "Randrianarisoa", "Rabe", "Razafindrakoto", "Rakotondrabe", "Ramanantsoa",
        "Rajaonarison", "Andrianjafy", "Ratsimbazafy", "Rasoanaivo", "Rabemananjara", "Rafanomezantsoa"]
FONCTIONS = ["Directeur général", "DSI", "Responsable informatique", "Directrice administrative et financière", "Responsable achats", "Gérant",
             "Directeur des opérations"]
REPARTITION_NEGATIVE = {"objection": 0.34, "pas maintenant": 0.28, "mauvaise personne": 0.12, "désinscription": 0.09, "absence": 0.11, "autre": 0.06}
STAGES_OUVERTS = [("Découverte", 10), ("Qualification", 30), ("Proposition", 55), ("Négociation", 75)]
RAISONS_PERTE = ["prix", "concurrent", "pas de budget", "pas de réponse", "autre"]


def lire_csv(chemin: Path) -> list[dict]:
    with chemin.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def dossier_donnees(option: str | None) -> Path:
    candidats = [Path(option)] if option else [Path("/app/datasets"), Path(__file__).resolve().parents[2] / "IA" / "data" / "datasets"]
    for c in candidats:
        if (c / "prospects_synthetiques.csv").exists():
            return c
    raise SystemExit("Jeux de données introuvables : lancez python IA/data/generer_donnees.py ou précisez --donnees.")


async def tout_effacer(db: AsyncSession) -> int:
    """Vide toutes les tables (sauf l'historique des migrations) et les fichiers de modèles locaux."""
    tables = [r[0] for r in (await db.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'alembic_version'"))).all()]
    for essai in range(5):
        # L'API et le worker peuvent tenir des verrous : leurs connexions sont fermées (elles se rouvrent seules).
        await db.execute(text("SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                              "WHERE datname = current_database() AND pid <> pg_backend_pid()"))
        await db.commit()
        try:
            await db.execute(text("SET LOCAL lock_timeout = '10s'"))
            await db.execute(text("TRUNCATE " + ", ".join(f'"{t}"' for t in tables) + " RESTART IDENTITY CASCADE"))
            await db.commit()
            break
        except DBAPIError:
            await db.rollback()
            if essai == 4:
                raise
            await asyncio.sleep(2)
    for dossier in (Path(settings.model_dir), Path(settings.local_storage_dir)):
        if dossier.exists():
            for f in dossier.iterdir():
                shutil.rmtree(f) if f.is_dir() else f.unlink()
    return len(tables)


async def creer_organisation_et_comptes(db: AsyncSession, domaine: str) -> tuple[Organization, dict[str, User], dict[str, str]]:
    from app.services.auth import temporary_password

    org = Organization(name=ORG_NAME, currency="MGA", tax_rate=20, settings={})
    org.address, org.email, org.phone = "Antananarivo, Madagascar", f"contact@{domaine}", None
    org.nif = org.stat = org.rcs = None  # à renseigner dans Paramètres avant d'émettre de vraies factures
    org.payment_terms = "Paiement à 30 jours, par virement, chèque ou Mobile Money."
    org.footer_note = f"{ORG_NAME} — mentions légales (NIF, STAT, RCS) à compléter dans les paramètres."
    db.add(org)
    await db.flush()
    users, mots_de_passe = {}, {}
    for role, nom, local, objectif in ACCOUNTS:
        mdp = temporary_password()
        u = User(organization_id=org.id, email=f"{local}@{domaine}", full_name=nom, role=role, status="active",
                 password_hash=hash_password(mdp), must_change_password=True, sales_target=objectif)
        db.add(u)
        users[role], mots_de_passe[u.email] = u, mdp
    await db.flush()
    return org, users, mots_de_passe


async def installer_referentiel(db: AsyncSession, org: Organization, rnd: random.Random) -> list[Product]:
    from app.services import knowledge

    db.add_all([
        IcpProfile(organization_id=org.id, name="PME structurée en équipement ou logiciels", offer_type="Produit", sectors=["Finance", "Technologie", "Santé", "Éducation"],
                   min_employees=20, max_employees=600, min_budget=5_000_000, keywords=["matériel", "licence", "réseau", "sécurité", "ordinateur", "parc"]),
        IcpProfile(organization_id=org.id, name="Organisation avec besoin IT récurrent", offer_type="Service", sectors=["Finance", "Technologie", "Santé", "Transport"],
                   min_employees=10, max_employees=450, min_budget=8_000_000, keywords=["cloud", "migration", "support", "cybersécurité", "sauvegarde"]),
    ])
    produits = []
    for ref, name, cat, kind, price, cost in PRODUCTS:
        p = Product(organization_id=org.id, reference=ref, name=name, category=cat, kind=kind, price=price, cost=cost, description=DESCRIPTIONS[ref])
        db.add(p)
        produits.append(p)
    await db.flush()
    for p in produits:
        if p.kind == "Produit":
            # Stock dimensionné pour l'historique de ventes rejoué (plusieurs centaines de factures).
            db.add(StockItem(organization_id=org.id, product_id=p.id, on_hand=rnd.randint(260, 420), minimum=rnd.choice([8, 10, 15]), avg_cost=p.cost,
                             location=rnd.choice(["Entrepôt Antanimena", "Magasin Analakely"]), supplier=rnd.choice(["Distri Mada", "TechImport"]),
                             lead_time_days=rnd.choice([7, 14, 21])))
    for title, kind, content in KB:
        db.add(KnowledgeDoc(organization_id=org.id, title=title, kind=kind, content=content, tags=[kind]))
    await db.flush()
    for d in (await db.execute(select(KnowledgeDoc).where(KnowledgeDoc.organization_id == org.id))).scalars().all():
        await knowledge.index_doc(db, d)
    for p in produits:
        await knowledge.sync_product(db, p.id)
    await db.commit()
    return produits


def nom_entreprise(i: int, secteur: str) -> str:
    return f"{RACINES[i % len(RACINES)]} {ACTIVITE.get(secteur, 'Services')} {i // len(RACINES) + 1}"


def besoin(row: dict, rnd: random.Random) -> str:
    services = [n for n in NEEDS if any(k in n.lower() for k in ("migration", "support", "audit", "formation", "sauvegarde", "site"))]
    produits = [n for n in NEEDS if n not in services]
    return rnd.choice(services if row["offer_type"] == "Service" else produits)


async def charger(db: AsyncSession, donnees: Path, domaine: str) -> dict:
    from app.ai import segmentation, training
    from app.models import Segment, SegmentRun
    from app.services import accounts as acc_svc
    from app.services import documents, lab, outreach, replies, scoring

    rnd = random.Random(GRAINE)
    stats: Counter = Counter()
    tables = await tout_effacer(db)
    org, users, mots_de_passe = await creer_organisation_et_comptes(db, domaine)
    produits = await installer_referentiel(db, org, rnd)
    responsable, commercial = users["responsable"], users["commercial"]
    cur_mgr = CurrentUser(user=responsable)

    lignes = lire_csv(donnees / "prospects_synthetiques.csv")
    reponses = defaultdict(list)
    for r in lire_csv(donnees / "reponses_entrainement.csv"):
        reponses[r["label"]].append(r["texte"])

    now = datetime.now(UTC).replace(microsecond=0)
    dates = [datetime.fromisoformat(r["created_at"]) for r in lignes]
    decalage = (now - timedelta(days=3)) - max(dates)

    # --- Prospects, contacts, consentements, signaux ---
    comptes: list[tuple[Account, dict, datetime]] = []
    for i, row in enumerate(lignes):
        cree = dates[i] + decalage
        secteur = row["sector"]
        prenom, nom = rnd.choice(PRENOMS), rnd.choice(NOMS)
        a = Account(organization_id=org.id, owner_id=(commercial.id if rnd.random() < 0.7 else responsable.id), name=nom_entreprise(i, secteur),
                    kind="prospect", sector=secteur, city=row["city"], employees=max(1, round(math.expm1(float(row["log_employees"])))),
                    estimated_budget=round(math.expm1(float(row["log_budget"])) * 1_000_000, -5), offer_type=row["offer_type"], origin=row["origin"],
                    stage="Nouveau", engagement=int(float(row["engagement"])), need_intensity=int(float(row["need_intensity"])),
                    urgency=int(float(row["urgency"])), need_summary=besoin(row, rnd), contacts=[],
                    expected_offer=rnd.choice([p.name for p in produits if p.kind == row["offer_type"]]))
        a.domain = f"{a.name.lower().replace(' ', '')}.example"  # domaine réservé : aucun envoi réel possible
        a.created_at = cree
        db.add(a)
        await db.flush()
        await acc_svc.add_contact(db, cur_mgr, a, {
            "first_name": prenom, "last_name": nom, "job_title": rnd.choice(FONCTIONS), "email": f"{prenom.lower()}.{nom.lower()}@{a.domain}",
            "phone": f"03{rnd.randint(2, 4)} {rnd.randint(10, 99)} {rnd.randint(100, 999)} {rnd.randint(10, 99)}" if rnd.random() < 0.7 else None,
            "is_primary": True, "consent": {"basis": "intérêt légitime", "source": a.origin}}, a.origin)
        a.data_quality = int(float(row["data_quality"]))  # qualité observée dans le jeu (la saisie l'a recalculée)
        n = int(float(row["n_signals"]))
        for k in range(n):
            kind, titre, force = rnd.choice(SIGNALS)
            meilleur = k == 0
            age = int(float(row["days_since_signal"])) if meilleur else rnd.randint(int(float(row["days_since_signal"])), 180)
            db.add(BuyingSignal(account_id=a.id, type=kind, title=titre, excerpt=f"{a.name} {titre}.", source_label="Veille presse et web",
                                strength=round(float(row["max_signal_strength"]), 2) if meilleur else round(min(force, float(row["max_signal_strength"])), 2),
                                confidence=round(rnd.uniform(0.6, 0.95), 2), verified=True if meilleur else rnd.choice([True, None]),
                                detected_at=max(cree, now - timedelta(days=age)), method="règles"))
            stats["signaux"] += 1
        comptes.append((a, row, cree))
        if i % 300 == 299:
            await db.commit()
            print(f"  prospects : {i + 1}/{len(lignes)}", flush=True)
    await db.commit()
    stats["prospects"] = len(comptes)

    # --- Historique de prospection : premier message, réponses, issues ---
    poids_neg = list(REPARTITION_NEGATIVE.items())
    for i, (a, row, cree) in enumerate(comptes):
        await db.refresh(a, ["contacts"])
        contact = a.contacts[0] if a.contacts else None
        owner = commercial if a.owner_id == commercial.id else responsable
        cur = CurrentUser(user=owner)
        envoi = cree + timedelta(days=rnd.uniform(0.2, 3))
        if envoi > now - timedelta(hours=2):
            a.stage = "Nouveau"
            continue
        msgs = await outreach.generate(db, cur, a, contact, channel="email", tone=rnd.choice(["direct", "formel", "chaleureux", "expert"]), language="fr",
                                       length="moyen", variants=["A"], offer_doc_ids=None, offer_text=a.expected_offer, signal_id=None)
        m = msgs[0]
        m.status, m.validated_by, m.validated_at = "envoyé", owner.id, envoi - timedelta(hours=1)
        m.sent_at, m.provider_message_id = envoi, f"<{uuid.uuid4()}@pilotix.local>"
        m.created_at = envoi - timedelta(hours=2)
        a.last_contact_at = envoi
        stats["messages"] += 1
        positif = row["label"] == "1"
        if positif:
            label = "intéressé"
        elif rnd.random() < 0.30:
            label = rnd.choices([k for k, _ in poids_neg], weights=[w for _, w in poids_neg])[0]
        else:
            label = None
        recu = envoi + timedelta(days=rnd.uniform(0.3, 12 if positif else 20))
        age_jours = (now - envoi).days
        if label and recu < now and contact:
            r = await replies.ingest(db, body=rnd.choice(reponses[label]), from_email=contact.email, subject=f"Re: {m.subject}", message=m, received_at=recu)
            r.handled = (now - recu).days > 7
            stats[f"réponses {r.label}"] += 1
            stats["réponses"] += 1
            a.last_contact_at = max(a.last_contact_at, recu)
        # Étape commerciale et suite donnée
        if positif and recu < now:
            if age_jours > 45 and rnd.random() < 0.45:
                await convertir(db, cur, cur_mgr, a, row, produits, envoi, now, rnd, stats)
            elif age_jours > 90 and rnd.random() < 0.5:
                a.stage = "Perdu"
                db.add(Opportunity(organization_id=org.id, owner_id=owner.id, account_id=a.id, name=a.need_summary, stage="Perdue", amount=montant_vise(a, rnd),
                                   probability=0, due_date=(envoi + timedelta(days=40)).date(), offer_type=a.offer_type, source=a.origin,
                                   lost_reason=rnd.choice(RAISONS_PERTE), stage_changed_at=envoi + timedelta(days=35), closed_at=envoi + timedelta(days=35)))
                stats["opportunités perdues"] += 1
            else:
                a.stage = "Qualifié"
                etape, proba = STAGES_OUVERTS[min(3, age_jours // 20)] if age_jours < 80 else rnd.choice(STAGES_OUVERTS[2:])
                db.add(Opportunity(organization_id=org.id, owner_id=owner.id, account_id=a.id, name=a.need_summary, stage=etape, amount=montant_vise(a, rnd),
                                   probability=proba, due_date=(now + timedelta(days=rnd.randint(5, 60))).date(), offer_type=a.offer_type, source=a.origin,
                                   stage_changed_at=now - timedelta(days=rnd.randint(1, 20))))
                db.add(Task(organization_id=org.id, owner_id=owner.id, account_id=a.id, title=f"Faire avancer « {a.need_summary} »", type="Rendez-vous",
                            priority="Haute" if proba >= 55 else "Normale", due_at=now + timedelta(days=rnd.randint(0, 10), hours=rnd.randint(1, 8))))
                stats["opportunités ouvertes"] += 1
        elif label == "désinscription":
            a.stage = "Perdu"
        elif age_jours > 45:
            a.stage = "En nurturing" if rnd.random() < 0.6 else "Perdu"
        else:
            a.stage = "À qualifier" if label or rnd.random() < 0.5 else "Nouveau"
        if i % 100 == 99:
            await db.commit()
            print(f"  historique : {i + 1}/{len(comptes)}", flush=True)
    await db.commit()
    # Les notifications et tâches automatiques de l'historique ne concernent que les 7 derniers jours.
    await db.execute(delete(Notification).where(Notification.created_at < now - timedelta(days=7)))
    await db.execute(delete(Task).where(Task.title.like("Répondre à %"), Task.created_at < now - timedelta(days=7)))
    await db.commit()
    await documents.flag_overdue(db)
    await documents.expire_quotes(db)
    await db.commit()

    # --- Modèles : entraînement sur le même jeu que le dossier IA, puis notation de tous les comptes ---
    import pandas as pd

    df = pd.read_csv(donnees / "prospects_synthetiques.csv", parse_dates=["created_at"])
    entraines = await asyncio.to_thread(training.train_all, df)
    meilleur = max(entraines, key=lambda t: t.metrics["auc"])
    for t in entraines:
        await lab.register(db, t, activate=t is meilleur, actor_label="scripts/charger_donnees.py")
    await scoring.set_config(db, org.id, {"method": "ml"})
    await db.commit()
    stats["comptes notés"] = await scoring.rescore_all(db, org.id)
    await db.commit()

    # --- Segments, avec le taux de réponse positive réellement observé ---
    prospects = (await db.execute(select(Account).where(Account.organization_id == org.id, Account.kind == "prospect"))).scalars().all()
    issue = {a.id: row["label"] == "1" for a, row, _ in comptes}
    res = segmentation.run(list(prospects), segmentation.DEFAULT_FEATURES, None)
    run = SegmentRun(organization_id=org.id, k=res["k"], features=res["features"], silhouette=res["silhouette"], elbow=res["elbow"], points=res["points"])
    db.add(run)
    await db.flush()
    for c in res["clusters"]:
        nom, angle = await segmentation.name_cluster(c)
        membres = [a.id for a in c["members"]]
        taux = sum(issue.get(x, False) for x in membres) / max(1, len(membres))
        seg = Segment(organization_id=org.id, run_id=run.id, label=c["label"], name=nom, description=", ".join(c["traits"]), size=c["size"],
                      centroid=c["centroid"], top_traits=c["traits"], response_rate=round(taux, 3), recommended_message=angle)
        db.add(seg)
        await db.flush()
        await db.execute(update(Account).where(Account.id.in_(membres)).values(segment_id=seg.id))
    await db.commit()
    stats["segments"] = len(res["clusters"])
    clients = (await db.execute(select(Account.id).where(Account.organization_id == org.id, Account.kind == "client"))).all()
    return {"tables vidées": tables, "clients": len(clients), "modèle actif": f"{meilleur.name} (AUC {meilleur.metrics['auc']})",
            **dict(stats), "comptes": mots_de_passe}


def montant_vise(a: Account, rnd: random.Random) -> int:
    budget = a.estimated_budget or 10_000_000
    return int(round(min(max(budget * rnd.uniform(0.3, 0.8), 2_000_000), 80_000_000), -5))


async def convertir(db, cur, cur_mgr, a: Account, row: dict, produits: list[Product], envoi: datetime, now: datetime, rnd: random.Random, stats: Counter) -> None:
    """Prospect gagné : devis accepté → facture émise (vente confirmée, sortie de stock) → paiement selon l'ancienneté."""
    from app.services import documents

    budget = a.estimated_budget or 10_000_000
    candidats = [p for p in produits if p.kind == a.offer_type] or produits
    lignes, total = [], 0
    for p in rnd.sample(candidats, k=min(len(candidats), rnd.randint(1, 3))):
        qte = 1 if p.kind == "Service" else max(1, min(25, int(budget * 0.25 // p.price) or 1))
        if total + p.price * qte > budget * 1.2 and lignes:
            continue
        lignes.append({"product_id": p.id, "quantity": qte, "discount_pct": rnd.choice([0, 0, 0, 5, 10])})
        total += p.price * qte
    q = await documents.create_quote(db, cur, {"account_id": a.id, "lines": lignes})
    if q.needs_approval:
        await documents.approve_quote(db, cur_mgr, q)
    jour_devis = (envoi + timedelta(days=rnd.randint(8, 25))).date()
    q.issued_at, q.valid_until = jour_devis, jour_devis + timedelta(days=30)
    await documents.mark_sent(db, cur, q)
    await documents.decide_quote(db, cur, q, True)
    inv = await documents.invoice_from_quote(db, cur, q)
    await documents.issue_invoice(db, cur, inv)
    inv.issued_at = min(date.today(), jour_devis + timedelta(days=rnd.randint(2, 10)))
    inv.due_at = inv.issued_at + timedelta(days=30)
    from app.models import Sale

    await db.execute(update(Sale).where(Sale.invoice_id == inv.id).values(sold_at=inv.issued_at))
    retard = (date.today() - inv.due_at).days
    tirage = rnd.random()
    if retard > 0 and tirage < 0.8 or retard <= 0 and tirage < 0.35:
        await documents.add_payment(db, cur, inv, {"amount": inv.total, "method": rnd.choice(["Virement", "Mobile Money", "Chèque"]),
                                                    "paid_at": min(date.today(), inv.due_at - timedelta(days=rnd.randint(-10, 15)))})
    elif retard > 0 and tirage < 0.9:
        await documents.add_payment(db, cur, inv, {"amount": inv.total // 2, "method": "Virement", "paid_at": inv.due_at})
    a.kind, a.stage = "client", "Converti"
    db.add(Opportunity(organization_id=a.organization_id, owner_id=cur.id, account_id=a.id, name=a.need_summary, stage="Gagnée", amount=q.total,
                       probability=100, due_date=jour_devis, offer_type=a.offer_type, source=a.origin,
                       stage_changed_at=datetime.combine(jour_devis, datetime.min.time(), UTC), closed_at=datetime.combine(jour_devis, datetime.min.time(), UTC)))
    stats["clients gagnés"] += 1
    stats["factures"] += 1


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--confirmer", action="store_true", help="obligatoire : toutes les données actuelles seront effacées")
    parser.add_argument("--donnees", help="dossier des jeux (par défaut /app/datasets ou ../IA/data/datasets)")
    parser.add_argument("--prefixe-email", default="nexatech.example", help="domaine des trois comptes créés")
    args = parser.parse_args()
    if not args.confirmer:
        raise SystemExit("Ce script efface TOUTES les données. Relancez avec --confirmer.")
    donnees = dossier_donnees(args.donnees)
    print(f"Jeux utilisés : {donnees}")
    async with SessionLocal() as db:
        resultat = await charger(db, donnees, args.prefixe_email)
    comptes = resultat.pop("comptes")
    print("\nDonnées chargées :")
    for k, v in resultat.items():
        print(f"  {k} : {v}")
    print("\nComptes créés (mots de passe PROVISOIRES, affichés une seule fois, à changer à la première connexion) :")
    for (role, _, _, _), (email, mdp) in zip(ACCOUNTS, comptes.items(), strict=True):
        print(f"  {role:<12} {email:<34} {mdp}")


if __name__ == "__main__":
    asyncio.run(main())
