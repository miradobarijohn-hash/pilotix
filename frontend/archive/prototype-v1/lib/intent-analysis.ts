export type IntentAnalysis = {
  intent: string;
  sentiment: "Positif" | "Neutre" | "À surveiller";
  urgency: "Élevée" | "Normale" | "Faible";
  confidence: number;
  evidence: string;
  nextAction: string;
};

const rules: {
  pattern: RegExp;
  intent: string;
  sentiment: IntentAnalysis["sentiment"];
  nextAction: string;
  confidence: number;
}[] = [
  {
    pattern:
      /panne|ne fonctionne|incident|erreur|impossible de|aider rapidement/i,
    intent: "Demande de support",
    sentiment: "À surveiller",
    nextAction: "Accuser réception et créer une tâche de support prioritaire.",
    confidence: 89,
  },
  {
    pattern: /résilier|arrêter|mécontent|insatisf|déçu|problème récurrent/i,
    intent: "Risque relationnel",
    sentiment: "À surveiller",
    nextAction: "Faire vérifier la situation par le responsable de compte.",
    confidence: 87,
  },
  {
    pattern: /trop cher|dépasse.*budget|remise|réduction|tarif|prix/i,
    intent: "Objection sur le budget",
    sentiment: "Neutre",
    nextAction:
      "Clarifier le budget et proposer des options sans engagement automatique.",
    confidence: 84,
  },
  {
    pattern:
      /devis|commander|acheter|nous intéresse|souhaitons démarrer|envoyez-nous.*options/i,
    intent: "Intention d’achat ou de renouvellement",
    sentiment: "Positif",
    nextAction:
      "Qualifier le périmètre et préparer une proposition à valider par le commercial.",
    confidence: 88,
  },
  {
    pattern: /renouvel|échéance|contrat pour l’année prochaine/i,
    intent: "Intention de renouvellement",
    sentiment: "Positif",
    nextAction:
      "Confirmer la date d’échéance et les besoins pour le nouveau cycle.",
    confidence: 85,
  },
];

export function analyzeDemoIntent(text: string): IntentAnalysis {
  const matched = rules.find((rule) => rule.pattern.test(text));
  const urgent =
    /rapidement|urgent|aujourd’hui|cette semaine|avant la fin/i.test(text);
  if (!matched) {
    return {
      intent: "Besoin à clarifier",
      sentiment: "Neutre",
      urgency: urgent ? "Élevée" : "Normale",
      confidence: 52,
      evidence: text.trim().slice(0, 130) || "Aucun extrait fourni.",
      nextAction:
        "Poser une question ouverte et confirmer le contexte avec le client.",
    };
  }
  const evidence =
    text.match(matched.pattern)?.[0] ?? text.trim().slice(0, 130);
  return {
    intent: matched.intent,
    sentiment: matched.sentiment,
    urgency: urgent ? "Élevée" : "Normale",
    confidence: matched.confidence + (urgent ? 3 : 0),
    evidence: `« ${evidence} »`,
    nextAction: matched.nextAction,
  };
}
