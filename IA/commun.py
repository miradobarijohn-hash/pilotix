"""Outils communs aux scripts du dossier IA : chemins, accès au code du backend, figures et rapports.

Les scripts réutilisent directement le code du backend (variables, entraînement, RAG, qualité…) :
il n'y a qu'une seule implémentation, celle qui tourne en production."""

import json
import os
import sys
from pathlib import Path

IA = Path(__file__).resolve().parent
RACINE = IA.parent
BACKEND = RACINE / "backend"
DONNEES = IA / "data"
JEUX = DONNEES / "datasets"
RAPPORTS = IA / "evaluation" / "rapports"
FIGURES = RAPPORTS / "figures"
FICHES = IA / "model_cards"
ASSETS_BACKEND = BACKEND / "app" / "ai" / "assets"
MODELES = IA / "models"
MANIFESTE = MODELES / "manifeste.json"

for chemin in (str(BACKEND), str(IA)):
    if chemin not in sys.path:
        sys.path.insert(0, chemin)

# Aucun service externe n'est nécessaire pour les évaluations hors ligne.
os.environ.setdefault("ENV", "test")
os.environ.setdefault("TASKS_EAGER", "true")
os.environ.setdefault("EMAIL_PROVIDER", "console")

for d in (JEUX, RAPPORTS, FIGURES, FICHES, ASSETS_BACKEND, MODELES):
    d.mkdir(parents=True, exist_ok=True)

GRAINE = 42


def ecrire_json(chemin: Path, donnees) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(json.dumps(donnees, ensure_ascii=False, indent=2, default=str), encoding="utf-8")


def lire_jsonl(chemin: Path) -> list[dict]:
    return [json.loads(ligne) for ligne in chemin.read_text(encoding="utf-8").splitlines() if ligne.strip()]


def tableau_md(entetes: list[str], lignes: list[list]) -> str:
    def fmt(v):
        if isinstance(v, float):
            return f"{v:.3f}"
        return "" if v is None else str(v)

    out = ["| " + " | ".join(entetes) + " |", "|" + "---|" * len(entetes)]
    out += ["| " + " | ".join(fmt(v) for v in ligne) + " |" for ligne in lignes]
    return "\n".join(out)


def figure(nom: str):
    """Crée une figure matplotlib sobre (noir et nuances de gris, pas de couleur imposée)."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update({"figure.dpi": 110, "axes.grid": True, "grid.alpha": 0.3, "font.size": 9,
                         "axes.spines.top": False, "axes.spines.right": False})
    fig, ax = plt.subplots(figsize=(6, 4))

    def enregistrer():
        fig.tight_layout()
        chemin = FIGURES / f"{nom}.png"
        fig.savefig(chemin)
        plt.close(fig)
        return chemin

    return fig, ax, enregistrer


def executer_async(coro):
    """Exécute une coroutine depuis un script ou depuis un notebook (où une boucle asyncio tourne déjà)."""
    import asyncio
    import concurrent.futures

    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with concurrent.futures.ThreadPoolExecutor(1) as pool:
        return pool.submit(asyncio.run, coro).result()


def empreinte(chemin_ou_octets) -> str:
    import hashlib

    donnees = chemin_ou_octets if isinstance(chemin_ou_octets, bytes) else Path(chemin_ou_octets).read_bytes()
    return hashlib.sha256(donnees).hexdigest()


def environnement() -> dict:
    """Versions nécessaires pour recharger un fichier joblib (scikit-learn doit être identique)."""
    import platform

    import joblib
    import numpy
    import sklearn

    return {"python": platform.python_version(), "scikit-learn": sklearn.__version__, "numpy": numpy.__version__, "joblib": joblib.__version__}


def lire_manifeste() -> dict:
    return json.loads(MANIFESTE.read_text(encoding="utf-8")) if MANIFESTE.exists() else {"modeles": {}}


def enregistrer_modele(fichier: str, contenu: bytes, meta: dict) -> Path:
    """Écrit un modèle sérialisé (joblib) dans IA/models et met à jour le manifeste (empreinte, taille, versions)."""
    from datetime import UTC, datetime

    chemin = MODELES / fichier
    chemin.write_bytes(contenu)
    manifeste = lire_manifeste()
    manifeste["avertissement"] = ("Fichiers joblib (format pickle) : leur chargement peut exécuter du code. Ne charger que des "
                                  "fichiers dont l'empreinte SHA-256 correspond à ce manifeste (voir charger_modele).")
    manifeste["modeles"][fichier] = {"sha256": empreinte(contenu), "tailleOctets": len(contenu),
                                     "exporteLe": datetime.now(UTC).isoformat(timespec="seconds"), "environnement": environnement(), **meta}
    manifeste["modeles"] = dict(sorted(manifeste["modeles"].items()))
    ecrire_json(MANIFESTE, manifeste)
    return chemin


def charger_modele(fichier: str) -> dict:
    """Recharge un modèle de IA/models après vérification de son empreinte et de la version de scikit-learn."""
    import io
    import warnings

    import joblib
    import sklearn

    entree = lire_manifeste()["modeles"].get(fichier)
    if entree is None:
        raise FileNotFoundError(f"{fichier} absent du manifeste : relancer l'entraînement correspondant.")
    contenu = (MODELES / fichier).read_bytes()
    if empreinte(contenu) != entree["sha256"]:
        raise ValueError(f"Empreinte de {fichier} différente du manifeste : chargement refusé.")
    attendu = entree["environnement"]["scikit-learn"]
    if attendu != sklearn.__version__:
        warnings.warn(f"{fichier} a été entraîné avec scikit-learn {attendu} (installé : {sklearn.__version__}) : "
                      "réentraîner plutôt que de se fier aux prédictions.", stacklevel=2)
    return joblib.load(io.BytesIO(contenu))
