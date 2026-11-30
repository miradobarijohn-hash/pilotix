# Évaluation de la recherche RAG

32 questions annotées, 32 morceaux issus de 26 documents.

| Embeddings | Méthode | hit@1 | hit@3 | MRR |
|---|---|---|---|---|
| local-hash-768 | vecteurs seuls | 0.812 | 0.938 | 0.891 |
| local-hash-768 | mots-clés seuls | 0.875 | 0.969 | 0.917 |
| local-hash-768 | hybride (production) | 0.844 | 0.938 | 0.905 |

Gemini non évalué : aucune clé configurée. Avec de vrais embeddings, la part « vecteurs » devrait nettement progresser.


## Questions où l'hybride échoue (hors des 3 premiers)

- Quel est le délai de réponse du support ?
- Que répondre quand le client trouve que c'est trop cher ?

![Méthodes](figures/rag_methodes.png)
