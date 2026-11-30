"""Évaluation de la détection des signaux d'achat (règles, et LLM si une clé est configurée).

Jeu : IA/data/annotations/signaux_textes.jsonl (45 textes annotés, dont 10 sans aucun signal).
Indicateurs : précision, rappel et F1 (micro) sur les types détectés, par type, et fausses détections sur
les textes sans signal.

Usage : python IA/evaluation/evaluer_signaux.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from commun import (
    DONNEES,
    RAPPORTS,
    ecrire_json,
    executer_async,
    lire_jsonl,
    tableau_md,
)


def mesures(attendus: list[set], predits: list[set]) -> dict:
    tp = sum(len(a & p) for a, p in zip(attendus, predits, strict=True))
    fp = sum(len(p - a) for a, p in zip(attendus, predits, strict=True))
    fn = sum(len(a - p) for a, p in zip(attendus, predits, strict=True))
    prec, rec = (tp / (tp + fp) if tp + fp else 0.0), (tp / (tp + fn) if tp + fn else 0.0)
    vides = [p for a, p in zip(attendus, predits, strict=True) if not a]
    return {"precision": round(prec, 3), "rappel": round(rec, 3), "f1": round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0.0,
            "faussesDetectionsSansSignal": sum(1 for p in vides if p), "textesSansSignal": len(vides)}


def main() -> dict:
    from app.ai import gateway
    from app.services import signals

    jeu = lire_jsonl(DONNEES / "annotations" / "signaux_textes.jsonl")
    attendus = [set(r["types_attendus"]) for r in jeu]
    systemes = {"Règles": [{s["type"] for s in signals.detect_rules(r["texte"])["signals"]} for r in jeu]}
    if gateway.is_available():
        systemes["LLM + règles"] = [{s["type"] for s in executer_async(signals.detect(r["texte"]))["signals"]} for r in jeu]
    resultats = {nom: mesures(attendus, p) for nom, p in systemes.items()}
    par_type = []
    for t in signals.TYPES:
        a = [t in x for x in attendus]
        p = [t in x for x in systemes["Règles"]]
        tp = sum(1 for x, y in zip(a, p, strict=True) if x and y)
        par_type.append([t, sum(a), sum(p), round(tp / sum(p), 2) if sum(p) else None, round(tp / sum(a), 2) if sum(a) else None])
    erreurs = [{"texte": r["texte"], "attendu": sorted(a), "detecte": sorted(p)} for r, a, p in zip(jeu, attendus, systemes["Règles"], strict=True) if a != p]
    ecrire_json(RAPPORTS / "signaux.json", {"systemes": resultats, "parType": par_type, "erreurs": erreurs})
    (RAPPORTS / "signaux.md").write_text(
        f"# Évaluation de la détection des signaux d'achat\n\n{len(jeu)} textes annotés.\n\n"
        "**Biais connu** : les textes ont été rédigés par l'auteur des règles, qui en connaissait les formulations ; le score des "
        "règles est donc optimiste. Une validation sur de vrais articles et offres d'emploi (veille RSS) est nécessaire.\n\n"
        + tableau_md(["Système", "Précision", "Rappel", "F1", "Fausses détections (textes sans signal)"],
                     [[n, r["precision"], r["rappel"], r["f1"], f"{r['faussesDetectionsSansSignal']} / {r['textesSansSignal']}"] for n, r in resultats.items()])
        + "\n\n## Par type (règles)\n\n" + tableau_md(["Type", "Attendus", "Détectés", "Précision", "Rappel"], par_type)
        + f"\n\n## Erreurs des règles ({len(erreurs)})\n\n" + "\n".join(f"- attendu {e['attendu']}, détecté {e['detecte']} : {e['texte']}" for e in erreurs) + "\n",
        encoding="utf-8")
    for n, r in resultats.items():
        print(f"{n:<14} précision {r['precision']:.2f}  rappel {r['rappel']:.2f}  F1 {r['f1']:.2f}  fausses détections {r['faussesDetectionsSansSignal']}/{r['textesSansSignal']}")
    return resultats


if __name__ == "__main__":
    main()
