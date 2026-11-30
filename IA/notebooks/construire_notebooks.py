"""Construit et exécute les notebooks d'analyse du dossier IA (sorties et graphiques inclus).

Les notebooks importent le code de production (backend/app/ai) et les jeux de IA/data : ils restent cohérents avec
ce que fait réellement l'application. Pour les régénérer après une modification :

    python IA/notebooks/construire_notebooks.py            # construit et exécute
    python IA/notebooks/construire_notebooks.py --sans-execution
"""

import argparse
from pathlib import Path

import nbformat
from nbclient import NotebookClient
from nbformat.v4 import new_code_cell, new_markdown_cell, new_notebook

ICI = Path(__file__).resolve().parent

ENTETE = """%matplotlib inline
import sys, warnings
sys.path.insert(0, "..")
warnings.filterwarnings("ignore")
import commun  # chemins, accès au backend
import numpy as np, pandas as pd, matplotlib.pyplot as plt
plt.rcParams.update({"figure.dpi": 100, "axes.grid": True, "grid.alpha": .3, "axes.spines.top": False, "axes.spines.right": False})
pd.set_option("display.precision", 3)"""


def md(t: str):
    return new_markdown_cell(t.strip())


def code(t: str):
    return new_code_cell(t.strip())


NOTEBOOKS = {
    "01_exploration_donnees.ipynb": [
        md("""# 1. Exploration des données de prospection

Objectif : comprendre le jeu d'entraînement du scoring avant de modéliser. Les données sont **synthétiques**
(générateur `app/ai/training.py`, graine 42) : NexaTech n'a pas encore d'historique réel. Ce notebook décrit leur
structure, l'équilibre des classes et les relations attendues, pour vérifier que le générateur est plausible."""),
        code(ENTETE),
        code("""from commun import JEUX
df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"])
print(df.shape)
df.head()"""),
        md("## Équilibre des classes\nLa cible est rare (environ 16 % de réponses positives) : l'exactitude seule serait trompeuse, on suivra l'AUC, la précision-rappel et le gain."),
        code("""df["label"].value_counts(normalize=True).rename({0: "pas de réponse positive", 1: "réponse positive"})"""),
        md("## Variables numériques selon l'issue"),
        code("""from app.ai import features as feat
df.groupby("label")[feat.NUMERIC].mean().T.rename(columns={0: "sans réponse", 1: "avec réponse"})"""),
        code("""fig, axes = plt.subplots(1, 3, figsize=(12, 3.2))
for ax, col, titre in zip(axes, ["engagement", "max_signal_strength", "days_since_contact"], ["Engagement", "Force du meilleur signal", "Jours depuis le dernier contact"]):
    for lab, style in ((0, "0.7"), (1, "0.2")):
        ax.hist(df.loc[df.label == lab, col], bins=25, alpha=.7, color=style, density=True, label=["sans réponse", "avec réponse"][lab])
    ax.set_title(titre); ax.legend()
plt.tight_layout()"""),
        md("## Taux de réponse par secteur et par origine\nLe générateur favorise la Technologie, la Finance et les recommandations : on doit le retrouver."),
        code("""pd.concat([df.groupby("sector")["label"].mean().sort_values(ascending=False).rename("taux par secteur"),
           df.groupby("origin")["label"].mean().sort_values(ascending=False).rename("taux par origine")], axis=1).dropna(how="all")"""),
        md("## Corrélations entre variables numériques\nDes variables très corrélées rendraient l'explication instable (la contribution se répartit entre elles)."),
        code("""corr = df[feat.NUMERIC].corr()
fig, ax = plt.subplots(figsize=(7, 6))
im = ax.imshow(corr, cmap="Greys", vmin=-1, vmax=1); ax.grid(False)
ax.set_xticks(range(len(corr)), [feat.LABELS[c] for c in corr], rotation=90); ax.set_yticks(range(len(corr)), [feat.LABELS[c] for c in corr])
plt.colorbar(im); plt.tight_layout()
corr.where(np.triu(np.ones(corr.shape), 1).astype(bool)).stack().sort_values(key=abs, ascending=False).head(5)"""),
        md("## Jeux de contrôle : dérive et fiches incomplètes"),
        code("""derive = pd.read_csv(JEUX / "prospects_derive.csv"); incomplets = pd.read_csv(JEUX / "prospects_incomplets.csv")
pd.DataFrame({"base": [df.label.mean(), (df.log_employees == 0).mean(), df.engagement.mean()],
              "marché changé": [derive.label.mean(), (derive.log_employees == 0).mean(), derive.engagement.mean()],
              "fiches incomplètes": [incomplets.label.mean(), (incomplets.log_employees == 0).mean(), incomplets.engagement.mean()]},
             index=["taux de réponse", "effectif inconnu", "engagement moyen"])"""),
        md("""## À retenir
- Cible rare : métriques adaptées (AUC, AUC-PR, gain, calibration).
- Les relations attendues (engagement, signaux, ancienneté du contact) sont présentes mais bruitées.
- Le générateur est logistique : il avantage mécaniquement la régression logistique (biais à mentionner dans le mémoire)."""),
    ],
    "02_scoring_entrainement_evaluation.ipynb": [
        md("""# 2. Scoring : entraînement et évaluation

On entraîne les trois modèles **avec le code de production** (`app/ai/training.py`) : séparation temporelle,
validation croisée à 5 plis, calibration isotonique, intervalle de confiance par bootstrap. On les compare à trois
références sans IA : le hasard, l'ancienneté du contact et le scoring par règles de Pilotix."""),
        code(ENTETE),
        code("""from commun import JEUX
from app.ai import training
df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"])
modeles = training.train_all(df)
pd.DataFrame([{"modèle": t.kind, "AUC": t.metrics["auc"], "AUC-PR": t.metrics["prAuc"], "Brier": t.metrics["brierScore"],
               "CV moyenne": t.cv["mean"], "CV écart-type": t.cv["std"], "précision top 20": t.metrics["precisionAtK"]["20"],
               "rappel (top 30 %)": t.metrics["recall"]} for t in modeles]).set_index("modèle")"""),
        code("""modeles[0].metrics["baselines"]"""),
        md("## Courbes ROC et calibration"),
        code("""fig, (a, b) = plt.subplots(1, 2, figsize=(11, 4))
for t, s in zip(modeles, ["-", "--", "-."]):
    a.plot([p["x"] for p in t.curves["roc"]], [p["y"] for p in t.curves["roc"]], s, color="k", label=f'{t.kind} ({t.metrics["auc"]:.3f})')
    b.plot([p["predicted"] for p in t.curves["calibration"]], [p["observed"] for p in t.curves["calibration"]], s + "o", color="k", label=t.kind)
a.plot([0, 1], [0, 1], ":", color=".6"); b.plot([0, 1], [0, 1], ":", color=".6")
a.set(title="ROC", xlabel="faux positifs", ylabel="vrais positifs"); b.set(title="Calibration", xlabel="prédit", ylabel="observé")
a.legend(); b.legend(); plt.tight_layout()"""),
        md("## Seuil de décision\nLe seuil fixe le compromis précision / rappel. Tableau sur l'échantillon de test conservé par le modèle."),
        code("""meilleur = max(modeles, key=lambda t: t.metrics["auc"])
y, p = np.array(meilleur.curves["testSample"]["y"]), np.array(meilleur.curves["testSample"]["p"])
pd.DataFrame([training.threshold_metrics(y, p, s) for s in [0.1, 0.15, 0.2, 0.25, 0.3, 0.4]]).drop(columns="confusion").set_index("threshold")"""),
        md("## Gain cumulé : lecture métier"),
        code("""g = meilleur.curves["gain"]
plt.plot([x["contacted"] for x in g], [x["responses"] for x in g], "k-", label=meilleur.kind); plt.plot([0, 100], [0, 100], ":", color=".6", label="hasard")
plt.xlabel("% de prospects contactés (les mieux notés d'abord)"); plt.ylabel("% des réponses positives"); plt.legend()
print("En contactant 20 % des prospects :", next(x["responses"] for x in g if x["contacted"] == 20), "% des réponses positives")"""),
        md("## Équité\nÉcarts de taux de sélection et d'égalité des chances par secteur, taille et ville (groupes ≥ 20 prospects ; alerte au-delà de 0,1)."),
        code("""f = meilleur.fairness
print({k: f[k] for k in ("demographicParityGap", "equalOpportunityGap", "alert")})
pd.DataFrame(f["groups"]).query("count >= 20").sort_values(["attribute", "selectionRate"])"""),
        md("""## À retenir
- Les modèles battent le hasard et l'ancienneté ; l'écart avec les règles est faible sur 3 000 lignes (voir la courbe d'apprentissage).
- Le choix final se fait sur la validation, jamais sur le test (voir `IA/evaluation/rapports/optimisation_hyperparametres.md`)."""),
    ],
    "03_explicabilite_shap.ipynb": [
        md("""# 3. Explicabilité : pourquoi ce prospect a-t-il ce score ?

En production, chaque score ML est décomposé en contributions (SHAP pour les arbres, contributions exactes pour la
régression logistique), converties en points dont **la somme égale exactement le score**. Ce notebook le vérifie et
montre les explications globales, locales et la dépendance."""),
        code(ENTETE),
        code("""from commun import JEUX
from app.ai import training, ml, features as feat
df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"])
t = training.train_one("gradient boosting", df, "notebook")
modele = ml.LoadedModel(t.name, t.sha256, t.bundle)
exemples = df.sort_values("created_at").iloc[-5:][feat.FEATURES].to_dict("records")
res = ml.predict(modele, exemples)
pd.DataFrame([{"score": r["value"], "probabilité": r["probability"], "IC bas": r["ciLow"], "IC haut": r["ciHigh"], "score de base": round(r["baseValue"], 1),
               "base + contributions": round(r["baseValue"] + sum(c["impact"] for c in r["contributions"]), 1)} for r in res])"""),
        md("## Cascade d'un prospect\nChaque barre ajoute ou retire des points, du score de base au score final."),
        code("""r = res[0]
contrib = r["contributions"][:8]
valeurs = [r["baseValue"]] + [c["impact"] for c in contrib]
cumul = np.cumsum(valeurs)
fig, ax = plt.subplots(figsize=(8, 4))
ax.bar(0, r["baseValue"], color=".6")
for i, c in enumerate(contrib, start=1):
    ax.bar(i, c["impact"], bottom=cumul[i - 1], color="0.2" if c["impact"] > 0 else "0.75")
ax.set_xticks(range(len(contrib) + 1), ["base"] + [c["label"] for c in contrib], rotation=45, ha="right")
ax.set_title(f"Score final {r['value']}"); plt.tight_layout()
for c in contrib[:4]:
    print("-", c["explanation"])"""),
        md("## Importance globale et dépendance"),
        code("""imp = pd.DataFrame(t.curves["importance"]).set_index("label")["importance"].head(10)
imp[::-1].plot.barh(color=".4", figsize=(6, 4), title="Importance moyenne |contribution|")"""),
        code("""dep = pd.DataFrame(t.curves["dependence"]["engagement"])
plt.scatter(dep["value"], dep["impact"], s=8, color="k"); plt.axhline(0, color=".6")
plt.xlabel("Engagement"); plt.ylabel("Effet sur le score (log-odds)"); plt.title("Dépendance : engagement")"""),
        md("## Et si… ? (simulateur)\nOn augmente l'engagement du premier prospect : le score doit monter, sans rien enregistrer."),
        code("""base = dict(exemples[0])
lignes = []
for e in [0, 20, 40, 60, 80, 100]:
    x = dict(base, engagement=e)
    lignes.append({"engagement": e, "score": ml.predict(modele, [x])[0]["value"]})
pd.DataFrame(lignes).set_index("engagement").T"""),
    ],
    "04_classification_reponses.ipynb": [
        md("""# 4. Classification des réponses de prospects

Comparaison des règles (expressions régulières) et du classifieur local entraîné (TF-IDF + régression logistique),
sur 140 réponses **écrites à la main**, jamais vues à l'entraînement. Le LLM s'ajoute en production quand il est
disponible ; ce classifieur est le repli robuste."""),
        code(ENTETE),
        code("""from commun import JEUX, DONNEES, lire_jsonl
from app.ai import classify
train = pd.read_csv(JEUX / "reponses_entrainement.csv")
test = pd.DataFrame(lire_jsonl(DONNEES / "annotations" / "reponses_test_manuelles.jsonl"))
print(len(train), "réponses d'entraînement générées ;", len(test), "réponses de test manuelles")
train.label.value_counts()"""),
        code("""from sklearn.metrics import classification_report
regles = [classify.classify_rules(t).label for t in test.texte]
local = [classify.classify_local(t).label for t in test.texte]
print("RÈGLES\\n", classification_report(test.label, regles, zero_division=0))
print("MODÈLE LOCAL + GARDE-FOUS\\n", classification_report(test.label, local, zero_division=0))"""),
        md("## Ce que le modèle a appris\nLes n-grammes de mots les plus associés à chaque classe (coefficients de la régression logistique)."),
        code("""m = classify.local_model()["pipeline"]
vec = m.named_steps["vecteurs"].transformer_list[0][1]
coef = m.named_steps["clf"].coef_[:, : len(vec.vocabulary_)]
noms = np.array(vec.get_feature_names_out())
pd.DataFrame({lab: noms[np.argsort(-coef[i])[:6]] for i, lab in enumerate(m.named_steps["clf"].classes_)})"""),
        md("## Erreurs restantes"),
        code("""pd.DataFrame({"texte": test.texte, "attendu": test.label, "prédit": local}).query("attendu != prédit")"""),
        md("""## Garde-fous en production
1. Une désinscription **explicite** détectée par les règles l'emporte toujours.
2. Une désinscription proposée par le modèle sans formulation explicite est plafonnée à 0,79 : relecture humaine, envois suspendus,
   jamais de désinscription automatique à tort."""),
    ],
    "05_rag_recherche.ipynb": [
        md("""# 5. RAG : découpage, embeddings et recherche hybride

La qualité des citations dépend d'abord de la recherche. On reproduit l'algorithme de production : découpage
(~500 mots, chevauchement 15 %), embeddings (ici locaux, sans clé d'API), recherche hybride vecteurs + mots-clés
fusionnés par rang réciproque."""),
        code(ENTETE),
        code("""sys.path.insert(0, "../evaluation")
import evaluer_rag
morceaux = evaluer_rag.corpus()
print(len(morceaux), "morceaux")
pd.DataFrame(morceaux)[["doc", "titre_section"]].head(8)"""),
        code("""from commun import DONNEES, lire_jsonl
questions = lire_jsonl(DONNEES / "annotations" / "rag_questions.jsonl")
res = evaluer_rag.evaluer(morceaux, questions, local=True)
pd.DataFrame({k: v for k, v in res.items() if isinstance(v, dict)}).T"""),
        md("## Un exemple de recherche"),
        code("""from commun import executer_async
from app.ai import gateway
q = "Quel est le délai de livraison en province ?"
textes = [f"{m['doc']}\\n{m['titre_section'] or ''}\\n{m['texte']}" for m in morceaux]
E = np.array(executer_async(gateway.embed(textes, prefer_local=True))[0]); Q = np.array(executer_async(gateway.embed([q], prefer_local=True))[0][0])
sim = E @ Q
pd.DataFrame([{"similarité": round(float(sim[i]), 3), "document": morceaux[i]["doc"], "extrait": morceaux[i]["texte"][:90]} for i in np.argsort(-sim)[:5]])"""),
        md("""## À retenir
- Avec des embeddings locaux (hachage), la recherche par mots-clés porte l'essentiel du résultat ; l'hybride ne la dépasse pas.
- Avec de vrais embeddings (Gemini, 768 dimensions), la partie vectorielle doit gérer les reformulations (synonymes, paraphrases).
- Une recherche qui échoue produit des messages sans source : le contrôle qualité les signale alors comme « non sourcés »."""),
    ],
    "06_segmentation.ipynb": [
        md("""# 6. Segmentation des prospects

k-means sur les variables standardisées, choix de k par la silhouette, projection ACP en 2D. On vérifie aussi la
**stabilité** : des segments qui changent à chaque tirage ne doivent pas être présentés comme des « types » de clients."""),
        code(ENTETE),
        code("""sys.path.insert(0, "../evaluation")
from commun import JEUX
from app.ai import segmentation
import evaluer_segmentation as ev
df = pd.read_csv(JEUX / "prospects_synthetiques.csv").sample(1500, random_state=42).reset_index(drop=True)
comptes = ev.comptes(df)
res = segmentation.run(comptes, segmentation.DEFAULT_FEATURES, None)
print("k proposé :", res["k"], "— silhouette :", res["silhouette"])
pd.DataFrame([{"segment": c["label"], "taille": c["size"], "traits": ", ".join(c["traits"])} for c in res["clusters"]])"""),
        code("""pts = pd.DataFrame(res["points"])
fig, ax = plt.subplots(figsize=(6, 5))
for s, marqueur in zip(sorted(pts.segment.unique()), "os^Dv*P"):
    p = pts[pts.segment == s]; ax.scatter(p.x, p.y, s=8, marker=marqueur, color=str(.15 + .25 * s), label=f"segment {s}")
ax.set(title="Projection ACP", xlabel="composante 1", ylabel="composante 2"); ax.legend()"""),
        code("""lab = {a.id: c["label"] for c in res["clusters"] for a in c["members"]}
df["segment"] = [lab[i] for i in range(len(df))]
df.groupby("segment").agg(taille=("label", "size"), taux_reponse=("label", "mean"), engagement=("engagement", "mean"), score=("rules_score", "mean"))"""),
        md("""## À retenir
- Silhouette faible : les prospects forment un continuum, pas des groupes nets.
- Les segments séparent pourtant des taux de réponse différents : utiles pour adapter le message, à présenter avec prudence."""),
    ],
    "07_tests_ab_bandit.ipynb": [
        md("""# 7. Tests A/B et bandit de Thompson

Le bandit envoie progressivement plus de messages à la variante qui semble la meilleure. On visualise une
simulation, puis on rappelle le compromis mesuré par `IA/evaluation/simuler_bandit.py`."""),
        code(ENTETE),
        code("""from app.ai import bandit
rng = np.random.default_rng(7); vrais = {"A": .06, "B": .09}
v = [{"label": "A", "sent": 0, "replies": 0}, {"label": "B", "sent": 0, "replies": 0}]
part_b, prob_b = [], []
for k in range(1, 1501):
    lab = bandit.choose_variant(v, "bandit Thompson", "replies", rng)
    x = next(i for i in v if i["label"] == lab); x["sent"] += 1; x["replies"] += int(rng.random() < vrais[lab])
    if k % 50 == 0:
        part_b.append(v[1]["sent"] / k); prob_b.append(bandit.prob_best(v)["B"])
fig, ax = plt.subplots(figsize=(7, 3.5))
xs = range(50, 1501, 50); ax.plot(xs, part_b, "k-", label="part des envois vers B"); ax.plot(xs, prob_b, "k--", label="probabilité que B soit la meilleure")
ax.set(xlabel="envois", ylim=(0, 1.05)); ax.legend(); v"""),
        code("""pd.DataFrame(bandit.results(v, "replies", 300, "bandit Thompson")["variants"]).set_index("label")[["sent", "replies", "rate", "ciLow", "ciHigh", "probabilityToBeBest"]]"""),
        md("## Taille d'échantillon nécessaire en A/B classique"),
        code("""pd.DataFrame([{"taux de base": b, "écart à détecter": d, "envois par variante": bandit.sample_size(b, d), "jours à 200 envois/jour": round(2 * bandit.sample_size(b, d) / 200, 1)}
              for b in (.05, .08) for d in (.02, .03, .05)])"""),
        code("""import json
from commun import RAPPORTS
print(open(RAPPORTS / "bandit.md", encoding="utf-8").read().split("## Sensibilité")[0])"""),
    ],
}


def main(executer: bool = True) -> None:
    for nom, cellules in NOTEBOOKS.items():
        nb = new_notebook(cells=cellules, metadata={"kernelspec": {"name": "pilotix", "display_name": "Pilotix (Python 3)", "language": "python"},
                                                    "language_info": {"name": "python"}})
        if executer:
            NotebookClient(nb, timeout=900, kernel_name="pilotix", resources={"metadata": {"path": str(ICI)}}).execute()
        nbformat.write(nb, ICI / nom)
        print("✓", nom)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sans-execution", action="store_true")
    main(not parser.parse_args().sans_execution)
