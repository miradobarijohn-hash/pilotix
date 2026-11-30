"""Jeu de démonstration fictif et cohérent (graine fixe : chiffres identiques à chaque chargement).

Univers : NexaTech Solutions (Antananarivo), produits et services informatiques, montants en ariary.
Tous les e-mails utilisent le domaine réservé .example : aucun message ne peut atteindre une vraie personne.

Usage :
    python -m scripts.seed_demo --reset [--with-model]
Le mot de passe des comptes de démonstration est lu dans DEMO_PASSWORD ou généré et affiché une fois.
"""

import argparse
import asyncio
import os
import random
import secrets
import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import (
    Account,
    BuyingSignal,
    Conversation,
    ConversationMessage,
    Experiment,
    ExperimentVariant,
    IcpProfile,
    KnowledgeDoc,
    Opportunity,
    Organization,
    Product,
    Sale,
    Sequence,
    SequenceStep,
    StockItem,
    Task,
    User,
)

SEED = 42
DOMAIN = "pilotix.demo"
USERS = [
    ("responsable", "Rova Rasoanaivo", f"responsable@{DOMAIN}", 0),
    ("commercial", "Miora Randria", f"miora@{DOMAIN}", 60_000_000),
    ("commercial", "Tiana Rakoto", f"tiana@{DOMAIN}", 60_000_000),
    ("commercial", "Hery Andrianina", f"hery@{DOMAIN}", 60_000_000),
    ("evaluateur", "Jury du master", f"jury@{DOMAIN}", 0),
]
SECTORS = ["Technologie", "Finance", "Banque", "Santé", "Éducation", "Transport", "Logistique", "Hôtellerie", "Agriculture", "Commerce", "Industrie", "ONG"]
CITIES = ["Antananarivo"] * 6 + ["Toamasina", "Antsirabe", "Mahajanga", "Fianarantsoa", "Toliara", "Nosy Be"]
ORIGINS = ["Salon professionnel", "Site web", "Recommandation", "Prospection commerciale", "Partenaire", "Import annuaire"]
PREFIX = ["Mada", "Tsara", "Vola", "Fanilo", "Hasina", "Soa", "Aina", "Mamy", "Lalana", "Rano", "Tany", "Vary", "Kintana", "Ala", "Zava", "Fitia"]
SUFFIX = ["Tech", "Services", "Logistique", "Santé", "Finance", "Conseil", "Distribution", "Industries", "Hôtels", "Formation", "Agro", "Transports"]
FIRST = ["Lova", "Haja", "Fara", "Rindra", "Tojo", "Nirina", "Voahirana", "Andry", "Mialy", "Fenitra", "Ravo", "Sitraka", "Hanta", "Njaka", "Tahina", "Zo"]
LAST = ["Rakotomalala", "Raveloson", "Andriamanana", "Rasolofo", "Randrianarisoa", "Rabe", "Razafindrakoto", "Rakotondrabe", "Ramanantsoa", "Rajaonarison"]
TITLES = ["Directeur général", "DSI", "Responsable informatique", "Directrice administrative et financière", "Responsable achats", "Gérant", "Directeur des opérations"]
NEEDS = ["Renouvellement du parc d'ordinateurs portables", "Migration de la messagerie vers le cloud", "Sécurisation du réseau et pare-feu",
         "Contrat de support informatique annuel", "Licences Microsoft 365 pour l'équipe", "Sauvegarde externalisée des données",
         "Audit de cybersécurité", "Câblage et Wi-Fi des nouveaux bureaux", "Formation des équipes à la cybersécurité", "Site web et hébergement"]
PRODUCTS = [
    ("PR-014", "Lenovo ThinkPad E14", "Ordinateurs", "Produit", 5_700_000, 4_600_000),
    ("PR-015", "HP ProBook 450", "Ordinateurs", "Produit", 5_200_000, 4_150_000),
    ("PR-016", "Dell OptiPlex 7010", "Ordinateurs", "Produit", 4_300_000, 3_400_000),
    ("PR-013", "Firewall FortiGate 60F", "Cybersécurité", "Produit", 8_750_000, 7_000_000),
    ("PR-020", "Switch Cisco 24 ports", "Réseau", "Produit", 3_900_000, 3_000_000),
    ("PR-021", "Borne Wi-Fi Ubiquiti U6", "Réseau", "Produit", 1_150_000, 820_000),
    ("PR-022", "NAS Synology 4 baies", "Stockage", "Produit", 4_800_000, 3_900_000),
    ("PR-023", "Onduleur APC 1500 VA", "Énergie", "Produit", 1_650_000, 1_200_000),
    ("PR-024", "Imprimante laser HP", "Périphériques", "Produit", 1_900_000, 1_450_000),
    ("PR-025", "Serveur Dell PowerEdge T150", "Serveurs", "Produit", 12_500_000, 10_200_000),
    ("LI-001", "Microsoft 365 Business (1 an)", "Licences", "Produit", 620_000, 480_000),
    ("LI-002", "Antivirus ESET (1 an)", "Licences", "Produit", 180_000, 120_000),
    ("SV-001", "Support informatique annuel", "Support", "Service", 9_600_000, 4_800_000),
    ("SV-002", "Migration cloud (forfait)", "Cloud", "Service", 14_800_000, 7_400_000),
    ("SV-003", "Audit de cybersécurité", "Cybersécurité", "Service", 6_500_000, 3_000_000),
    ("SV-004", "Formation cybersécurité (1 jour)", "Formation", "Service", 2_400_000, 900_000),
    ("SV-005", "Maintenance préventive (trimestre)", "Support", "Service", 3_200_000, 1_500_000),
    ("SV-006", "Développement de site web", "Web", "Service", 7_800_000, 3_900_000),
    ("SV-007", "Hébergement et sauvegarde (1 an)", "Cloud", "Service", 2_900_000, 1_300_000),
    ("SV-008", "Installation réseau et câblage", "Réseau", "Service", 5_500_000, 2_700_000),
]
KB = [
    ("Offre migration cloud", "offre", "# Migration cloud\n\nNexaTech Solutions migre la messagerie, les fichiers et les serveurs vers le cloud en quatre semaines en moyenne, "
     "sans interruption de service pendant les heures ouvrées. Le forfait comprend l'audit de départ, la migration, la formation des utilisateurs et un mois de support.\n\n"
     "# Sécurité\n\nLes données sont sauvegardées chaque jour et chiffrées. L'équipe support est basée à Antananarivo et répond en moins de quatre heures ouvrées."),
    ("Argumentaire cybersécurité", "argumentaire", "# Pourquoi un audit\n\nUn audit de cybersécurité de deux jours identifie les failles prioritaires : mots de passe, mises à jour, "
     "sauvegardes et accès distants. Il se termine par un plan d'action classé par urgence.\n\n# Pare-feu\n\nLe pare-feu FortiGate 60F filtre le trafic et protège "
     "jusqu'à 50 postes. Il est installé et configuré par nos techniciens certifiés."),
    ("Cas client (fictif) : clinique privée", "cas client", "# Contexte\n\nUne clinique privée fictive de 120 salariés à Antsirabe utilisait des postes de plus de huit ans. "
     "\n\n# Résultat\n\nAprès le renouvellement de 40 postes et la mise en place du support annuel, le nombre d'incidents mensuels a été divisé par deux (exemple fictif de démonstration)."),
    ("Réponses aux objections", "objection", "# Le prix\n\nLorsque le budget est serré, nous proposons un démarrage par un audit de deux jours, facturé séparément, "
     "puis un plan par étapes.\n\n# Nous avons déjà un prestataire\n\nNous pouvons intervenir en complément, par exemple pour la cybersécurité ou la sauvegarde, sans remplacer votre prestataire actuel."),
    ("FAQ commerciale", "FAQ", "# Délais\n\nLe matériel en stock est livré sous 48 heures à Antananarivo et sous 5 jours en province.\n\n# Paiement\n\n"
     "Les factures sont payables à 30 jours, par virement, chèque ou Mobile Money.\n\n# Garantie\n\nLes ordinateurs portables sont garantis un an pièces et main-d'œuvre."),
    ("Offre équipement des agences", "offre", "# Équipement clé en main\n\nPour l'ouverture d'une agence, nous fournissons postes, imprimante, réseau Wi-Fi et câblage, "
     "installés en une semaine. Un technicien configure les accès et forme l'équipe sur place."),
]
REPLIES = {
    "intéressé": ["Bonjour, volontiers. Je suis disponible jeudi pour un appel.", "Votre proposition nous intéresse, envoyez-moi une documentation.",
                  "D'accord pour échanger, quand êtes-vous disponible la semaine prochaine ?"],
    "objection": ["Merci, mais nous avons déjà un prestataire informatique.", "C'est trop cher pour nous cette année.", "Nous sommes déjà équipés, pas de besoin pour l'instant."],
    "pas maintenant": ["Pas le moment, recontactez-moi dans quelques mois.", "Ce n'est pas prioritaire cette année, revenez vers nous en septembre."],
    "mauvaise personne": ["Je ne suis pas la bonne personne, voyez plutôt avec notre DSI.", "Je ne m'occupe plus de ce sujet, contactez plutôt M. Rabe."],
    "désinscription": ["Merci de ne plus me contacter.", "Retirez-moi de votre liste s'il vous plaît."],
    "absence": ["Je suis absent jusqu'au 15/12, de retour le 15/12. Réponse automatique.", "Out of office : en congés, réponse automatique."],
    "autre": ["Bien reçu.", "Merci pour votre message."],
}
REPLY_WEIGHTS = {"intéressé": 14, "objection": 12, "pas maintenant": 10, "mauvaise personne": 6, "désinscription": 6, "absence": 7, "autre": 5}
SIGNALS = [("recrutement", "recrute un administrateur systèmes et réseaux", 0.8), ("levée de fonds", "annonce un financement de 2 milliards d'ariary", 0.85),
           ("ouverture site", "ouvre une nouvelle agence à Toamasina", 0.75), ("refonte site", "lance la digitalisation de ses services", 0.65),
           ("changement de poste", "nomme un nouveau directeur des systèmes d'information", 0.55), ("appel d'offres", "publie un appel d'offres pour l'équipement informatique", 0.9),
           ("lancement produit", "lance une nouvelle offre de services en ligne", 0.5), ("actualité", "est citée dans la presse économique", 0.3)]
CONVERSATIONS = [
    ("Courriel", ["Bonjour, notre serveur ne fonctionne plus depuis ce matin, pouvez-vous nous aider rapidement ?", "Nous envoyons un technicien dans l'heure."]),
    ("WhatsApp", ["Pouvez-vous nous envoyer un devis pour 10 postes supplémentaires ?", "Bien sûr, je vous le prépare aujourd'hui."]),
    ("Courriel", ["Le contrat de support arrive à échéance, nous souhaitons le renouveler pour l'année prochaine.", "Merci, je prépare la reconduction."]),
    ("WhatsApp", ["Le tarif proposé dépasse notre budget, une remise est-elle possible ?", "Je regarde les options avec mon responsable."]),
]


async def wipe(db: AsyncSession, org_id: uuid.UUID) -> None:
    """Efface les données commerciales de l'organisation (utilisateurs et paramètres conservés)."""
    tables = ["replies", "email_events", "outreach_messages", "sequence_enrollments", "sequence_steps", "sequences", "experiment_variants", "experiments",
              "message_templates", "conversation_messages", "conversations", "payments", "invoice_lines", "invoices", "quote_lines", "quotes", "sales",
              "stock_movements", "stock_items", "price_history", "knowledge_chunks", "knowledge_docs", "products", "tasks", "opportunities",
              "enrichment_results", "buying_signals", "watch_sources", "scores", "consents", "contacts", "accounts", "segments", "segment_runs",
              "suppression_list", "document_counters", "jobs", "notifications", "dsr_requests", "signal_alert_rules", "saved_views"]
    for t in tables:
        await db.execute(text(f"DELETE FROM {t}"))  # instance mono-entreprise : on vide les tables métier
    await db.commit()


async def ensure_org_and_users(db: AsyncSession, password: str) -> tuple[Organization, dict[str, User]]:
    org = (await db.execute(select(Organization).limit(1))).scalar_one_or_none()
    if org is None:
        org = Organization(name="NexaTech Solutions", currency="MGA", tax_rate=20, settings={})
        db.add(org)
    org.nif, org.stat, org.rcs = "3000123456 (fictif)", "62011 11 2018 0 01234 (fictif)", "2018 B 01234 (fictif)"
    org.address, org.email, org.phone = "Lot II M 85, Antanimena, Antananarivo 101", "contact@nexatech.example", "+261 20 22 000 00"
    org.payment_terms = "Paiement à 30 jours, par virement, chèque ou Mobile Money."
    org.footer_note = "NexaTech Solutions — entreprise fictive de démonstration. Mentions légales à valider par le comptable."
    await db.flush()
    users = {}
    for role, name, email, target in USERS:
        u = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if u is None:
            u = User(organization_id=org.id, email=email, full_name=name, role=role, status="active", password_hash=hash_password(password), sales_target=target)
            db.add(u)
        users[email] = u
    await db.flush()
    return org, users


async def seed(db: AsyncSession, password: str, reset: bool = True, with_model: bool = False) -> dict:
    from app.services import accounts as acc_svc
    from app.services import documents, knowledge, replies, scoring

    rnd = random.Random(SEED)
    org, users = await ensure_org_and_users(db, password)
    if reset:
        await wipe(db, org.id)
        org = (await db.execute(select(Organization).limit(1))).scalar_one()
    manager = users[f"responsable@{DOMAIN}"]
    reps = [users[f"{n}@{DOMAIN}"] for n in ("miora", "tiana", "hery")]
    cur_mgr = CurrentUser(user=manager)
    now = datetime.now(UTC)

    db.add_all([
        IcpProfile(organization_id=org.id, name="PME structurée en équipement ou logiciels", offer_type="Produit", sectors=["Finance", "Technologie", "Santé", "Éducation"],
                   min_employees=20, max_employees=600, min_budget=5_000_000, keywords=["matériel", "licence", "réseau", "sécurité", "ordinateur", "parc"]),
        IcpProfile(organization_id=org.id, name="Organisation avec besoin IT récurrent", offer_type="Service", sectors=["Finance", "Technologie", "Santé", "Transport"],
                   min_employees=10, max_employees=450, min_budget=8_000_000, keywords=["cloud", "migration", "support", "cybersécurité", "sauvegarde"]),
    ])
    products = []
    for ref, name, cat, kind, price, cost in PRODUCTS:
        p = Product(organization_id=org.id, reference=ref, name=name, category=cat, kind=kind, price=price, cost=cost,
                    description=f"{name} — offre de démonstration ({cat.lower()}).")
        db.add(p)
        products.append(p)
    await db.flush()
    for p in products:
        if p.kind == "Produit":
            db.add(StockItem(organization_id=org.id, product_id=p.id, on_hand=rnd.randint(25, 60), minimum=rnd.choice([3, 5, 8]), avg_cost=p.cost,
                             location=rnd.choice(["Entrepôt Antanimena", "Magasin Analakely"]), supplier=rnd.choice(["Distri Mada (fictif)", "TechImport (fictif)"]),
                             lead_time_days=rnd.choice([7, 14, 21])))
    for title, kind, content in KB:
        db.add(KnowledgeDoc(organization_id=org.id, title=title, kind=kind, content=content, tags=[kind]))
    await db.flush()
    for d in (await db.execute(select(KnowledgeDoc).where(KnowledgeDoc.organization_id == org.id))).scalars().all():
        await knowledge.index_doc(db, d)
    for p in products:
        await knowledge.sync_product(db, p.id)
    await db.commit()

    def company_name(i: int) -> str:
        return f"{PREFIX[i % len(PREFIX)]} {SUFFIX[(i * 7) % len(SUFFIX)]}" + (f" {i // len(PREFIX)}" if i >= len(PREFIX) else "")

    def person():
        return rnd.choice(FIRST), rnd.choice(LAST)

    # Clients (40) avec historique de ventes
    clients = []
    for i in range(40):
        first, last = person()
        a = Account(organization_id=org.id, owner_id=rnd.choice(reps).id, name=company_name(i), kind="client", sector=rnd.choice(SECTORS),
                    city=rnd.choice(CITIES), employees=rnd.randint(15, 500), estimated_budget=rnd.randint(8, 80) * 1_000_000,
                    offer_type=rnd.choice(["Produit", "Service"]), origin=rnd.choice(ORIGINS), stage="Converti", engagement=rnd.randint(50, 95),
                    need_intensity=rnd.randint(30, 90), urgency=rnd.randint(10, 70), need_summary=rnd.choice(NEEDS), contacts=[],
                    last_contact_at=now - timedelta(days=rnd.randint(1, 60)))
        a.domain = f"{a.name.lower().replace(' ', '')}.example"
        db.add(a)
        await db.flush()
        await acc_svc.add_contact(db, cur_mgr, a, {"first_name": first, "last_name": last, "job_title": rnd.choice(TITLES),
                                                   "email": f"{first.lower()}.{last.lower()}@{a.domain}", "phone": f"034 {rnd.randint(10, 99)} {rnd.randint(100, 999)} {rnd.randint(10, 99)}",
                                                   "is_primary": True, "consent": {"basis": "contrat", "source": "Client existant"}}, "Client existant")
        clients.append(a)
    await db.commit()

    # Devis (60), factures (45) et ventes, via les services : numérotation et stock cohérents.
    counts = {"quotes": 0, "invoices": 0, "sales": 0}
    for i in range(60):
        client = clients[i % len(clients)]
        owner = await db.get(User, client.owner_id)
        cur = CurrentUser(user=owner)
        lines = [{"product_id": p.id, "quantity": rnd.randint(1, 4) if p.kind == "Produit" else 1, "discount_pct": rnd.choice([0, 0, 5, 10])}
                 for p in rnd.sample(products, rnd.randint(1, 3))]
        q = await documents.create_quote(db, cur, {"account_id": client.id, "lines": lines})
        if q.needs_approval:
            await documents.approve_quote(db, cur_mgr, q)
        counts["quotes"] += 1
        back = rnd.randint(5, 170)
        q.issued_at = date.today() - timedelta(days=back)
        q.valid_until = q.issued_at + timedelta(days=30)
        fate = i % 4
        if fate == 3:
            continue  # reste en brouillon ou expirera
        await documents.mark_sent(db, cur, q)
        if fate == 2 and i % 8 == 2:
            await documents.decide_quote(db, cur, q, False)
            continue
        await documents.decide_quote(db, cur, q, True)
        if counts["invoices"] >= 45:
            continue
        inv = await documents.invoice_from_quote(db, cur, q)
        await documents.issue_invoice(db, cur, inv)
        counts["invoices"] += 1
        inv.issued_at = q.issued_at + timedelta(days=rnd.randint(1, 7))
        inv.due_at = inv.issued_at + timedelta(days=30)
        await db.execute(update(Sale).where(Sale.invoice_id == inv.id).values(sold_at=inv.issued_at))
        roll = rnd.random()
        if roll < 0.55:
            await documents.add_payment(db, cur, inv, {"amount": inv.total, "method": rnd.choice(["Virement", "Mobile Money", "Chèque"]), "paid_at": inv.due_at - timedelta(days=5)})
        elif roll < 0.75:
            await documents.add_payment(db, cur, inv, {"amount": inv.total // 2, "method": "Virement"})
        await db.commit()
    for _ in range(30):  # ventes directes de services
        client = rnd.choice(clients)
        p = rnd.choice([x for x in products if x.kind == "Service"])
        s = Sale(organization_id=org.id, owner_id=client.owner_id, account_id=client.id, reference=await documents.next_number(db, org.id, "sale"),
                 item=p.name, product_id=p.id, kind="Service", quantity=1, sold_at=date.today() - timedelta(days=rnd.randint(1, 175)),
                 amount=p.price, status=rnd.choice(["Confirmée"] * 5 + ["En attente", "Annulée"]))
        if s.status == "Annulée":
            s.cancel_reason = "Projet reporté par le client"
        db.add(s)
    await db.commit()
    await documents.flag_overdue(db)
    await documents.expire_quotes(db)
    counts["sales"] = len((await db.execute(select(Sale.id))).all())

    # Prospects (150) dont 4 doublons et 3 e-mails invalides volontaires
    prospects = []
    stages = ["Nouveau"] * 5 + ["À qualifier"] * 4 + ["Qualifié"] * 3 + ["En nurturing"] * 2 + ["Perdu"]
    for i in range(150):
        dup_of = prospects[i - 140] if i >= 146 and i - 140 < len(prospects) else None
        first, last = person()
        name = dup_of.name.replace("Mada", "Mada ") if dup_of else company_name(40 + i)
        a = Account(organization_id=org.id, owner_id=(rnd.choice(reps).id if rnd.random() > 0.08 else None), name=name, kind="prospect",
                    sector=rnd.choice(SECTORS), city=rnd.choice(CITIES), employees=rnd.randint(8, 400), estimated_budget=rnd.randint(2, 60) * 1_000_000,
                    offer_type=rnd.choice(["Produit", "Service"]), origin=rnd.choice(ORIGINS), stage=rnd.choice(stages), engagement=rnd.randint(0, 80),
                    need_intensity=rnd.randint(10, 95), urgency=rnd.randint(0, 80), need_summary=rnd.choice(NEEDS),
                    expected_offer=rnd.choice([p.name for p in products]), tags=rnd.sample(["salon-2026", "province", "grand-compte", "relance"], rnd.randint(0, 2)),
                    contacts=[], last_contact_at=(now - timedelta(days=rnd.randint(1, 120))) if rnd.random() < 0.6 else None)
        a.domain = dup_of.domain if dup_of else f"{name.lower().replace(' ', '')}.example"
        db.add(a)
        await db.flush()
        email = f"{first.lower()}.{last.lower()}@{a.domain}"
        if i in (17, 58, 103):
            email = f"{first.lower()}.{last.lower()}@@{a.domain}"  # e-mails invalides volontaires
        await acc_svc.add_contact(db, cur_mgr, a, {"first_name": first, "last_name": last, "job_title": rnd.choice(TITLES), "email": email,
                                                   "phone": f"03{rnd.randint(2, 4)} {rnd.randint(10, 99)} {rnd.randint(100, 999)} {rnd.randint(10, 99)}" if rnd.random() < 0.7 else None,
                                                   "is_primary": True, "consent": {"basis": "intérêt légitime", "source": a.origin}}, a.origin)
        prospects.append(a)
        if rnd.random() < 0.55:  # signal d'achat dans 55 % des cas
            kind, title, strength = rnd.choice(SIGNALS)
            db.add(BuyingSignal(account_id=a.id, type=kind, title=title, excerpt=f"{a.name} {title}.", source_label="Actualités (démonstration)",
                                strength=strength, confidence=round(rnd.uniform(0.55, 0.95), 2), verified=rnd.choice([True, True, None, False]),
                                detected_at=now - timedelta(days=rnd.randint(0, 55)), method="règles"))
    await db.commit()

    # Opportunités (30) et tâches (40)
    stages_opp = ["Découverte", "Qualification", "Proposition", "Négociation", "Gagnée", "Perdue"]
    prob = {"Découverte": 10, "Qualification": 30, "Proposition": 55, "Négociation": 75, "Gagnée": 100, "Perdue": 0}
    for _ in range(30):
        acc = rnd.choice(prospects[:100] + clients)
        st = rnd.choice(stages_opp)
        db.add(Opportunity(organization_id=org.id, owner_id=acc.owner_id or reps[0].id, account_id=acc.id, name=f"{rnd.choice(NEEDS)}",
                           stage=st, amount=rnd.randint(5, 60) * 1_000_000, probability=prob[st], due_date=date.today() + timedelta(days=rnd.randint(-5, 60)),
                           offer_type=acc.offer_type, source=acc.origin, lost_reason="prix" if st == "Perdue" else None,
                           stage_changed_at=now - timedelta(days=rnd.randint(0, 30)), closed_at=now if st in ("Gagnée", "Perdue") else None))
    for _ in range(40):
        acc = rnd.choice(prospects + clients)
        db.add(Task(organization_id=org.id, owner_id=acc.owner_id or reps[0].id, account_id=acc.id,
                    title=rnd.choice(["Relancer après la proposition", "Appel de découverte", "Envoyer la documentation", "Rendez-vous de cadrage", "Préparer le devis"]),
                    type=rnd.choice(["Appel", "Relance", "Rendez-vous", "Proposition", "E-mail"]), priority=rnd.choice(["Haute", "Normale", "Normale", "Basse"]),
                    due_at=now + timedelta(days=rnd.randint(-5, 15), hours=rnd.randint(0, 8)), done=rnd.random() < 0.3))
    await db.commit()

    # Expériences et séquences
    exp_running = Experiment(organization_id=org.id, owner_id=manager.id, name="Objet court contre objet détaillé", hypothesis="Un objet court augmente le taux de réponse.",
                             metric="taux de réponse", algorithm="bandit Thompson", status="en cours", target_sample=150, started_at=now - timedelta(days=20),
                             variants=[ExperimentVariant(label="A", subject="Une question rapide", body="Bonjour {{prenom}},\n\nUne question rapide sur vos projets informatiques : en avez-vous un en cours ?\n\nCordialement",
                                                         sent=64, replies=5, meetings=1, allocation=0.4),
                                       ExperimentVariant(label="B", subject="{{entreprise}} : sécuriser et moderniser votre informatique",
                                                         body="Bonjour {{prenom}},\n\nNous accompagnons les entreprises du secteur {{secteur}} sur la sécurité et la modernisation de leur informatique. Seriez-vous disponible 20 minutes ?\n\nCordialement",
                                                         sent=71, replies=9, meetings=3, allocation=0.6)])
    exp_done = Experiment(organization_id=org.id, owner_id=manager.id, name="Appel à l'action : appel ou documentation", hypothesis="Proposer une documentation obtient plus de réponses qu'un appel.",
                          metric="taux de réponse", algorithm="A/B classique", status="terminée", target_sample=100, started_at=now - timedelta(days=60),
                          ended_at=now - timedelta(days=15), winner=None,
                          variants=[ExperimentVariant(label="A", body="Seriez-vous disponible pour un appel ?", sent=110, replies=8, allocation=0.5),
                                    ExperimentVariant(label="B", body="Puis-je vous envoyer notre documentation ?", sent=108, replies=12, allocation=0.5)])
    db.add_all([exp_running, exp_done])
    for name, steps, active in (("Relance cloud — 3 étapes", [("email", 0, "toujours"), ("email", 4, "sans réponse"), ("linkedin", 7, "sans réponse")], True),
                                ("Nouveaux prospects salon", [("email", 0, "toujours"), ("appel", 3, "a ouvert")], False)):
        db.add(Sequence(organization_id=org.id, owner_id=reps[0].id, name=name, active=active, tone="direct",
                        steps=[SequenceStep(order=k + 1, channel=ch, delay_days=d, condition=c,
                                            subject_template="Votre projet informatique, {{prenom}}" if ch == "email" else None,
                                            body_template="Bonjour {{prenom}},\n\nAvez-vous un projet informatique en cours chez {{entreprise}} ?\n\nCordialement" if ch != "appel" else "Appeler pour qualifier le besoin.")
                               for k, (ch, d, c) in enumerate(steps)]))
    await db.commit()

    # Scores (règles) avant les messages
    await scoring.rescore_all(db, org.id)

    # Messages (200) et réponses (60)
    from app.services import outreach

    contacted = rnd.sample(prospects, 120)
    statuses = ["envoyé"] * 120 + ["validé"] * 20 + ["à valider"] * 30 + ["brouillon"] * 20 + ["rejeté"] * 10
    sent_msgs = []
    for k, status in enumerate(statuses):
        acc = contacted[k] if k < 120 else rnd.choice(prospects)
        owner = await db.get(User, acc.owner_id or reps[0].id)
        await db.refresh(acc, ["contacts"])
        contact = acc.contacts[0] if acc.contacts else None
        msgs = await outreach.generate(db, CurrentUser(user=owner), acc, contact, channel="email", tone=rnd.choice(["direct", "formel", "chaleureux", "expert"]),
                                       language="fr", length="moyen", variants=["A"], offer_doc_ids=None, offer_text=acc.expected_offer, signal_id=None)
        m = msgs[0]
        m.status = status
        if status in ("envoyé", "validé"):
            m.validated_by, m.validated_at = owner.id, now - timedelta(days=rnd.randint(1, 56))
        if status == "envoyé":
            m.sent_at = m.validated_at + timedelta(hours=rnd.randint(1, 6))
            m.provider_message_id = f"<demo-{uuid.uuid4()}@pilotix.local>"
            m.edited_by_human = rnd.random() < 0.35
            if m.edited_by_human:
                m.body = m.body.replace("Cordialement", "Bien cordialement")
            acc.last_contact_at = m.sent_at
            sent_msgs.append((m, acc, contact))
        if status == "rejeté":
            m.rejected_reason = "Ton inadapté"
        if k % 25 == 0:
            await db.commit()
    await db.commit()
    labels = [lab for lab, w in REPLY_WEIGHTS.items() for _ in range(w)]
    rnd.shuffle(labels)
    for (m, _acc, contact), label in zip(sent_msgs[:60], labels, strict=False):
        if contact is None:
            continue
        r = await replies.ingest(db, body=rnd.choice(REPLIES[label]), from_email=contact.email, subject=f"Re: {m.subject}", message=m,
                                 received_at=m.sent_at + timedelta(hours=rnd.randint(2, 72)))
        if rnd.random() < 0.3:
            r.handled = True
    await db.commit()

    # Conversations clients
    for (channel, texts), client in zip(CONVERSATIONS, clients[:4], strict=False):
        from app.ai import classify

        conv = Conversation(organization_id=org.id, account_id=client.id, channel=channel, messages=[], last_message_at=now - timedelta(days=1))
        for j, body in enumerate(texts):
            analysis = classify.intent_rules(body) if j == 0 else None
            conv.messages.append(ConversationMessage(direction="Entrant" if j == 0 else "Sortant", body=body, sent_at=now - timedelta(days=1, hours=2 - j), analysis=analysis))
        db.add(conv)
    await db.commit()

    model_info = None
    if with_model:
        from app.ai import training
        from app.services import lab

        trained = await asyncio.to_thread(training.train_all)
        best = max(trained, key=lambda t: t.metrics["auc"])
        for t in trained:
            await lab.register(db, t, activate=t is best, actor_label="données de démonstration")
        await scoring.set_config(db, org.id, {"method": "ml"})
        await db.commit()
        model_info = {"active": best.name, "auc": best.metrics["auc"]}

    await scoring.rescore_all(db, org.id)
    # Segments
    from app.ai import segmentation
    from app.models import Segment, SegmentRun

    accts = (await db.execute(select(Account).where(Account.organization_id == org.id, Account.kind == "prospect"))).scalars().all()
    res = segmentation.run(list(accts), segmentation.DEFAULT_FEATURES, 5)
    run = SegmentRun(organization_id=org.id, k=res["k"], features=res["features"], silhouette=res["silhouette"], elbow=res["elbow"], points=res["points"])
    db.add(run)
    await db.flush()
    for c in res["clusters"]:
        name, angle = await segmentation.name_cluster(c)
        seg = Segment(organization_id=org.id, run_id=run.id, label=c["label"], name=name, description=", ".join(c["traits"]), size=c["size"],
                      centroid=c["centroid"], top_traits=c["traits"], response_rate=round(rnd.uniform(0.04, 0.18), 3), recommended_message=angle)
        db.add(seg)
        await db.flush()
        await db.execute(update(Account).where(Account.id.in_([a.id for a in c["members"]])).values(segment_id=seg.id))
    await db.commit()
    await db.execute(delete(Task).where(Task.title.like("Répondre à %"), Task.done.is_(True)))
    await db.commit()
    return {"clients": len(clients), "prospects": len(prospects), **counts, "messages": len(statuses), "replies": min(60, len(sent_msgs)), "model": model_info}


async def main() -> None:
    parser = argparse.ArgumentParser(description="Charge le jeu de démonstration Pilotix.")
    parser.add_argument("--reset", action="store_true", help="efface d'abord les données commerciales")
    parser.add_argument("--with-model", action="store_true", help="entraîne et active aussi les modèles ML (environ 1 minute)")
    args = parser.parse_args()
    password = os.environ.get("DEMO_PASSWORD") or secrets.token_urlsafe(12)
    async with SessionLocal() as db:
        result = await seed(db, password, reset=args.reset, with_model=args.with_model)
    print("Jeu de démonstration chargé :", result)
    print("Comptes :", ", ".join(email for _, _, email, _ in USERS))
    if not os.environ.get("DEMO_PASSWORD"):
        print(f"Mot de passe généré pour les comptes créés (affiché une seule fois) : {password}")


if __name__ == "__main__":
    asyncio.run(main())
