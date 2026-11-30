"""Génère les jeux de données synthétiques du projet (graine fixe : résultats reproductibles).

Sorties dans IA/data/datasets/ :
- prospects_synthetiques.csv : prospects et issue (réponse positive sous 30 jours), pour le scoring ;
- prospects_derive.csv : même structure, marché qui a changé (pour tester la détection de dérive) ;
- prospects_incomplets.csv : 20 % d'effectifs ou de budgets inconnus (robustesse) ;
- reponses_entrainement.csv : réponses de prospects étiquetées (7 classes), pour le classifieur local.

Les jeux de TEST annotés à la main sont dans IA/data/annotations/ et ne sont jamais générés : on évite ainsi
qu'un modèle soit évalué sur des phrases construites comme celles de son entraînement.

Usage : python IA/data/generer_donnees.py
"""

import random
import sys
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd

from commun import GRAINE, JEUX

DEBUTS = ["Bonjour,", "Bonjour Madame,", "Bonjour Monsieur,", "Bonsoir,", "Hello,", "Salut,", "", "", "Madame, Monsieur,", "Merci pour votre message."]
FINS = ["Cordialement.", "Bien à vous.", "Merci.", "Bonne journée.", "", "", "Salutations.", "Cdlt", "Bien cordialement,"]
NOMS = ["M. Rabe", "Mme Rasoa", "Tojo", "notre DSI", "notre directeur", "Haja", "Mialy Randria", "le service achats"]
DATES = ["lundi", "mardi prochain", "jeudi 10h", "vendredi après-midi", "le 12/03", "demain", "la semaine prochaine", "le 3 avril"]
MOIS = ["janvier", "mars", "juin", "septembre", "novembre", "l'an prochain", "trois mois", "quelques semaines", "la rentrée"]
OBJETS = ["l'audit", "la migration cloud", "le support informatique", "les ordinateurs", "le pare-feu", "Microsoft 365", "le câblage", "votre offre"]

COEURS = {
    "intéressé": [
        "Oui, cela nous intéresse. Pouvez-vous m'appeler {date} ?", "Je suis disponible {date} pour en discuter.",
        "Envoyez-moi un devis pour {objet}.", "Volontiers pour un rendez-vous {date}.", "Parlons-en {date}, votre proposition tombe bien.",
        "Pouvez-vous m'envoyer votre documentation sur {objet} ?", "Ok pour un échange, proposez-moi des créneaux.",
        "Nous avons un projet sur {objet}, on peut se voir {date} ?", "Très intéressant, appelez-moi au 034 12 345 67.",
        "Je veux bien une démonstration {date}.", "Faisons un point téléphonique {date}.", "Nous aimerions recevoir une proposition pour {objet}.",
        "Interested, please send more details about {objet}.", "D'accord pour une visio {date}.",
        "Ça nous intéresse, rappelez-moi svp.", "Je souhaite en savoir plus sur {objet}.", "Merci, j'aimerais des précisions sur {objet}.",
    ],
    "objection": [
        "Nous avons déjà un prestataire pour {objet}.", "C'est trop cher pour nous.", "Nous n'avons pas de budget pour {objet}.",
        "Nous sommes déjà équipés, pas de besoin.", "Nous sommes sous contrat avec un autre fournisseur.", "Votre tarif dépasse notre budget.",
        "Nous gérons {objet} en interne.", "Ce n'est pas adapté à notre activité.", "Un concurrent nous a fait une meilleure offre.",
        "Nous ne sommes pas intéressés, tout fonctionne bien.", "We already have a provider for {objet}.", "Pas convaincus par l'intérêt de {objet}.",
        "Nous venons de tout renouveler, aucun besoin.",
    ],
    "pas maintenant": [
        "Pas le moment, recontactez-moi en {mois}.", "Ce n'est pas prioritaire, revenez vers nous dans {mois}.",
        "Relancez-moi après {mois} svp.", "Le budget sera décidé en {mois}, on en reparle à ce moment-là.",
        "Pour l'instant non, peut-être en {mois}.", "Nous verrons cela plus tard, gardons le contact.", "Pas ce trimestre, rappelez-moi en {mois}.",
        "Not right now, maybe in {mois}.", "Trop tôt pour nous, revenez en {mois}.", "Nous sommes débordés, réessayez dans {mois}.",
        "Pas avant {mois}, nous avons d'autres priorités.", "Pouvez-vous me relancer après {mois} ?", "Pas tout de suite, un projet interne est en cours.",
        "Laissons passer {mois}, je reviendrai vers vous.", "Attendons {mois} pour en reparler.",
    ],
    "mauvaise personne": [
        "Je ne suis pas la bonne personne, voyez avec {nom}.", "Je transmets votre message à {nom}.", "Ce n'est pas mon domaine, contactez {nom}.",
        "Je ne m'occupe plus de {objet}, adressez-vous à {nom}.", "Je ne travaille plus dans cette entreprise.",
        "Ce sujet relève de {nom}, je fais suivre.", "Merci d'écrire plutôt à contact@entreprise.example.", "Wrong contact, please reach {nom}.",
        "Je ne suis pas décisionnaire, {nom} pourra vous répondre.",
        "Vous vous trompez de personne, je travaille aux finances.", "Voyez avec notre maison mère, c'est elle qui décide.",
        "Ce n'est pas moi qui gère {objet}, c'est {nom}.", "Je ne suis pas concerné par {objet}, voyez {nom}.",
    ],
    "désinscription": [
        "Merci de ne plus me contacter.", "Retirez-moi de votre liste.", "Je ne souhaite plus recevoir vos messages.", "Stop.",
        "Supprimez mes coordonnées.", "Désinscrivez-moi svp.", "Arrêtez de m'écrire.", "Please unsubscribe me.", "Ne m'envoyez plus rien.",
        "Je m'oppose à la prospection, effacez mes données.", "Cessez vos envois.", "Plus de mails merci.",
        "Je vous prie de cesser tout envoi.", "Veuillez ne plus nous solliciter.", "Je ne veux plus être démarché.",
        "Merci de retirer mon adresse de vos fichiers.", "Ne plus démarcher notre société svp.", "Je refuse d'être contacté par votre société.",
    ],
    "absence": [
        "Je suis absent jusqu'au {date}.", "Réponse automatique : en congés jusqu'en {mois}.", "Out of office, back {date}.",
        "Je suis en déplacement, retour {date}.", "Message automatique : actuellement indisponible.", "En congé, réponse à mon retour le {date}.",
        "Absent du bureau, pour les urgences contactez le standard.", "Automatic reply: on leave.",
    ],
    "autre": [
        "Bien reçu.", "Merci pour ces informations, je garde ça sous le coude.", "Qui êtes-vous ?", "Comment avez-vous eu mes coordonnées ?", "Pouvez-vous préciser ?",
        "Je regarde ça.", "C'est noté.", "Ok merci.", "Où êtes-vous situés ?", "J'en discuterai avec mes collègues.", "Message reçu.",
        "Vous intervenez en province ?",
        "Je n'ai pas compris votre e-mail.", "Le lien de votre e-mail est cassé.", "Thanks for reaching out.", "Combien de temps pour une livraison ?",
        "Je lis votre courrier et je vous dis.", "Avez-vous un site internet ?", "Quels sont vos horaires ?", "Je lirai ça plus tard.",
    ],
}


def sans_accents(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")


def bruiter(t: str, rnd: random.Random) -> str:
    r = rnd.random()
    if r < 0.15:
        t = sans_accents(t)
    elif r < 0.25:
        t = t.lower()
    elif r < 0.28:
        t = t.upper()
    if rnd.random() < 0.1:  # petite faute de frappe
        i = rnd.randrange(max(1, len(t) - 1))
        t = t[:i] + t[i + 1:]
    return t


def corpus_reponses(par_classe: int = 200, graine: int = GRAINE) -> pd.DataFrame:
    rnd = random.Random(graine)
    lignes = []
    for label, coeurs in COEURS.items():
        for _ in range(par_classe):
            coeur = rnd.choice(coeurs).format(date=rnd.choice(DATES), mois=rnd.choice(MOIS), nom=rnd.choice(NOMS), objet=rnd.choice(OBJETS))
            texte = " ".join(p for p in (rnd.choice(DEBUTS), coeur, rnd.choice(FINS)) if p)
            lignes.append({"texte": bruiter(texte, rnd), "label": label})
    df = pd.DataFrame(lignes).drop_duplicates("texte").sample(frac=1, random_state=graine).reset_index(drop=True)
    return df


def main() -> None:
    from app.ai import training

    base = training.generate_synthetic(3000, GRAINE)
    base.to_csv(JEUX / "prospects_synthetiques.csv", index=False)
    derive = training.generate_synthetic(1500, GRAINE + 1, drift=1.0, start=datetime(2026, 6, 1, tzinfo=UTC))
    derive.to_csv(JEUX / "prospects_derive.csv", index=False)
    incomplets = training.generate_synthetic(1500, GRAINE + 2, missing_rate=0.2)
    incomplets.to_csv(JEUX / "prospects_incomplets.csv", index=False)
    rep = corpus_reponses()
    rep.to_csv(JEUX / "reponses_entrainement.csv", index=False)
    print(f"prospects_synthetiques.csv : {len(base)} lignes, {base.label.mean():.1%} de réponses positives")
    print(f"prospects_derive.csv       : {len(derive)} lignes, {derive.label.mean():.1%} de réponses positives")
    print(f"prospects_incomplets.csv   : {len(incomplets)} lignes")
    print(f"reponses_entrainement.csv  : {len(rep)} réponses, {rep.label.nunique()} classes")


if __name__ == "__main__":
    main()
