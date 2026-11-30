"""Évaluation du contrôle qualité des messages (app/ai/quality.py) : détecte-t-il les bonnes alertes ?

Jeu : IA/data/annotations/messages_cas_test.jsonl (30 messages avec sources et alertes attendues : affirmation
non sourcée, promesse chiffrée, mot de spam, champ non rempli). On regroupe « hallucination » et « promesse chiffrée »
sous « affirmation non sourcée » pour le calcul principal (les deux bloquent ou pénalisent l'envoi).
Indicateurs : précision et rappel par type d'alerte, et justesse de la décision « envoyable » attendue.

Usage : python IA/evaluation/evaluer_qualite_messages.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from commun import DONNEES, RAPPORTS, ecrire_json, lire_jsonl, tableau_md

GROUPES = {"hallucination": "affirmation non sourcée", "promesse chiffrée": "affirmation non sourcée", "mot spam": "mot spam",
           "donnée manquante": "donnée manquante"}


def main() -> dict:
    from app.ai import quality

    cas = lire_jsonl(DONNEES / "annotations" / "messages_cas_test.jsonl")
    lignes_cas, attendus, predits = [], [], []
    for c in cas:
        r = quality.evaluate(c["corps"], None, tone="direct", length="court", sources=c["sources"], expected={})
        a = {GROUPES[f] for f in c["alertes_attendues"]}
        p = {GROUPES[f["kind"]] for f in r["flags"] if f["kind"] in GROUPES}
        attendus.append(a)
        predits.append(p)
        lignes_cas.append({"corps": c["corps"].replace("\n", " ")[:90], "attendu": sorted(a), "detecte": sorted(p), "score": r["globalScore"]})
    par_type, resultats = [], {}
    for g in sorted(set(GROUPES.values())):
        tp = sum(1 for a, p in zip(attendus, predits, strict=True) if g in a and g in p)
        fp = sum(1 for a, p in zip(attendus, predits, strict=True) if g not in a and g in p)
        fn = sum(1 for a, p in zip(attendus, predits, strict=True) if g in a and g not in p)
        prec, rec = (tp / (tp + fp) if tp + fp else 1.0), (tp / (tp + fn) if tp + fn else 1.0)
        resultats[g] = {"precision": round(prec, 3), "rappel": round(rec, 3), "attendus": tp + fn}
        par_type.append([g, tp + fn, tp, fp, fn, round(prec, 3), round(rec, 3)])
    exacts = sum(1 for a, p in zip(attendus, predits, strict=True) if a == p)
    resultats["casEntierementCorrects"] = round(exacts / len(cas), 3)
    erreurs = [x for x in lignes_cas if x["attendu"] != x["detecte"]]
    ecrire_json(RAPPORTS / "qualite_messages.json", {"resultats": resultats, "cas": lignes_cas})
    (RAPPORTS / "qualite_messages.md").write_text(
        f"# Évaluation du contrôle qualité des messages\n\n{len(cas)} messages annotés ; {exacts} entièrement corrects ({exacts / len(cas):.0%}).\n\n"
        "Après une première passe, 2 annotations ont été corrigées (« garanti » est aussi un mot à risque de spam) et deux défauts "
        "du détecteur ont été corrigés (jetons [CONTACT_n] pris pour des chiffres ; slogan « gagnez du temps » pris pour une "
        "affirmation). Le jeu a donc servi à améliorer le détecteur : un nouveau jeu indépendant est souhaitable.\n\n"
        + tableau_md(["Alerte", "Cas attendus", "Vrais positifs", "Faux positifs", "Oubliés", "Précision", "Rappel"], par_type)
        + f"\n\n## Écarts ({len(erreurs)})\n\n" + "\n".join(f"- attendu {e['attendu']}, détecté {e['detecte']} : {e['corps']}" for e in erreurs) + "\n",
        encoding="utf-8")
    for ligne in par_type:
        print(f"{ligne[0]:<26} précision {ligne[5]:.2f}  rappel {ligne[6]:.2f}  ({ligne[1]} cas)")
    print("cas entièrement corrects :", resultats["casEntierementCorrects"])
    return resultats


if __name__ == "__main__":
    main()
