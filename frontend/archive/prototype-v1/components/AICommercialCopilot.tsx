import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  BrainCircuit,
  PackageSearch,
  Send,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { currentRep, sales, type Period, type Role } from "../data/demo";
import {
  prospects,
  type IdealCustomerProfile,
} from "../data/relationship-demo";
import type { StockItem } from "../data/operations-demo";
import { scoreProspect } from "../lib/relationship-scoring";
import {
  summarizeCommercialSales,
  summarizeProductSales,
} from "../lib/sales-metrics";
import { formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  inventory: StockItem[];
  icpProfiles: IdealCustomerProfile[];
};
type CopilotAnswer = {
  title: string;
  summary: string;
  basis: string;
  next: string;
  confidence: number;
};
const prompts = [
  "Quel commercial est le plus actif ?",
  "Quel produit se vend le mieux ?",
  "Quel prospect relancer en premier ?",
  "Que faut-il réapprovisionner ?",
];

function periodStart(period: Period) {
  if (period === "30 jours") return "2026-10-13";
  if (period === "90 jours") return "2026-08-14";
  return "2026-01-01";
}
function available(item: StockItem) {
  return Math.max(0, item.onHand - item.reserved);
}

export default function AICommercialCopilot({
  role,
  period,
  inventory,
  icpProfiles,
}: Props) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<CopilotAnswer | null>(null);
  const demoSales = sales.filter(
    (sale) =>
      sale.date >= periodStart(period) &&
      (role === "Responsable" || sale.owner === currentRep),
  );
  const ranking = summarizeCommercialSales(demoSales);
  const products = summarizeProductSales(demoSales);
  const scoredProspects = prospects
    .filter(
      (prospect) => role === "Responsable" || prospect.owner === currentRep,
    )
    .map((prospect) => ({
      prospect,
      score: scoreProspect(prospect, icpProfiles).total,
    }))
    .sort((a, b) => b.score - a.score);
  const lowStock = inventory
    .filter((item) => available(item) <= item.minimum)
    .sort((a, b) => available(a) - available(b));

  const respond = (rawQuestion: string) => {
    const normalized = rawQuestion.toLocaleLowerCase("fr");
    let result: Omit<CopilotAnswer, "confidence">;
    let evidenceCount = 0;
    if (
      normalized.includes("stock") ||
      normalized.includes("réappro") ||
      normalized.includes("rupture")
    ) {
      evidenceCount = lowStock.length;
      result = lowStock.length
        ? {
            title: "Réapprovisionnement à examiner",
            summary: lowStock
              .slice(0, 3)
              .map(
                (item) =>
                  `${item.name} : ${available(item)} disponible(s), seuil ${item.minimum}`,
              )
              .join(" · "),
            basis: `${lowStock.length} référence(s) ont un stock disponible inférieur ou égal au seuil minimum. Les réservations sont déduites du stock physique.`,
            next: "Vérifier les commandes entrantes et les réservations avant de lancer un achat.",
          }
        : {
            title: "Aucune alerte de seuil dans le jeu",
            summary:
              "Aucun article de démonstration n’est sous son seuil minimum.",
            basis:
              "Comparaison locale entre stock physique moins réservations et seuil minimum.",
            next: "Mettre à jour les seuils avec les règles réelles de l’entreprise.",
          };
    } else if (
      normalized.includes("prospect") ||
      normalized.includes("relancer") ||
      normalized.includes("priorit")
    ) {
      const best = scoredProspects[0];
      evidenceCount = scoredProspects.length;
      result = best
        ? {
            title: `Piste à examiner : ${best.prospect.company}`,
            summary: `Score illustratif ${best.score}/100 · ${best.prospect.expectedOffer} · commercial ${best.prospect.owner}.`,
            basis: `Score déterministe du prototype : adéquation ICP, engagement, intensité du besoin et urgence ; calculé sur ${scoredProspects.length} prospect(s) fictif(s).`,
            next: `Vérifier le besoin et le consentement avant : ${best.prospect.nextAction}`,
          }
        : {
            title: "Aucun prospect dans ce périmètre",
            summary: "La vue ne contient pas de donnée exploitable.",
            basis: "Filtre de rôle et données locales de démonstration.",
            next: "Charger des prospects validés dans la future base.",
          };
    } else if (
      normalized.includes("commercial") ||
      normalized.includes("vendeur") ||
      normalized.includes("actif")
    ) {
      const best = ranking[0];
      evidenceCount = demoSales.filter(
        (sale) => sale.status === "Confirmée",
      ).length;
      result = best
        ? {
            title: `Activité la plus élevée : ${best.owner}`,
            summary: `${best.transactions} vente(s) confirmée(s), pour ${formatMoney(best.revenue, true)} sur la période.`,
            basis: `Agrégation du registre de vente local sur ${period.toLowerCase()} ; les lignes de facture ne représentent pas des unités de produit.`,
            next: "Comparer portefeuille, marge, objectifs et qualité des données avant toute décision managériale.",
          }
        : {
            title: "Pas assez d’opérations",
            summary:
              "Aucune vente confirmée n’est disponible dans cette période.",
            basis: `Filtre actuel : ${period.toLowerCase()} et rôle ${role.toLowerCase()}.`,
            next: "Choisir une période plus longue ou vérifier l’import des ventes.",
          };
    } else if (normalized.includes("produit") || normalized.includes("vend")) {
      const top = products[0];
      const bottom = products.at(-1);
      evidenceCount = products.reduce(
        (sum, item) => sum + item.transactions,
        0,
      );
      result = top
        ? {
            title: "Produits par nombre de transactions",
            summary: `Plus fréquent : ${top.item} (${top.transactions}).${bottom ? ` Moins fréquent parmi les produits observés : ${bottom.item} (${bottom.transactions}).` : ""}`,
            basis: `Nombre d’opérations confirmées par libellé sur ${period.toLowerCase()}, sans quantité unitaire dans le jeu de démonstration.`,
            next: "Valider les quantités, retours et références normalisées avant d’interpréter les volumes.",
          }
        : {
            title: "Aucune vente de produit observée",
            summary:
              "La période sélectionnée ne contient pas de ligne de produit confirmée.",
            basis: `Filtre local sur ${period.toLowerCase()}.`,
            next: "Vérifier la classification Produit/Service des lignes commerciales.",
          };
    } else {
      evidenceCount = ranking.length + scoredProspects.length + lowStock.length;
      result = {
        title: "Je peux analyser les signaux commerciaux",
        summary:
          "Essayez une question sur les commerciaux, les produits, les prospects ou le stock.",
        basis:
          "Réponses de démonstration déterministes ; aucune API ni aucun modèle IA n’est connecté.",
        next: "Les suggestions ci-dessous relancent des analyses locales explicables.",
      };
    }
    const confidence = Math.round(Math.min(82, 48 + evidenceCount * 6));
    setQuestion(rawQuestion);
    setAnswer({ ...result, confidence });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (question.trim()) respond(question.trim());
  };

  return (
    <section className="copilot-panel" aria-labelledby="copilot-title">
      <div className="copilot-heading">
        <span className="copilot-icon">
          <BrainCircuit size={17} />
        </span>
        <div>
          <p className="eyebrow">ASSISTANT COMMERCIAL · DÉMO</p>
          <h2 id="copilot-title">Poser une question aux données</h2>
          <p>Explorez des pistes, puis vérifiez les chiffres et le contexte.</p>
        </div>
      </div>
      <form className="copilot-form" onSubmit={submit}>
        <label htmlFor="copilot-question" className="visually-hidden">
          Question sur les ventes
        </label>
        <input
          id="copilot-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ex. Quel prospect relancer en premier ?"
        />
        <button
          type="submit"
          className="copilot-send"
          aria-label="Analyser la question"
        >
          <Send size={15} />
        </button>
      </form>
      <div className="copilot-prompts">
        {prompts.map((prompt, index) => (
          <button key={prompt} onClick={() => respond(prompt)}>
            <span>
              {index === 0 ? (
                <TrendingUp size={12} />
              ) : index === 1 ? (
                <Sparkles size={12} />
              ) : index === 2 ? (
                <Target size={12} />
              ) : (
                <PackageSearch size={12} />
              )}
            </span>
            {prompt}
          </button>
        ))}
      </div>
      {answer && (
        <div className="copilot-answer">
          <div className="copilot-answer-title">
            <Sparkles size={14} />
            <b>{answer.title}</b>
          </div>
          <p>{answer.summary}</p>
          <div className="copilot-evidence">
            <b>Base / hypothèse</b>
            <span>{answer.basis}</span>
          </div>
          <div className="copilot-evidence">
            <b>Prochaine action</b>
            <span>{answer.next}</span>
          </div>
          <div className="copilot-answer-foot">
            <span>
              Source : ventes, prospects ou inventaire de démonstration ·{" "}
              {period.toLowerCase()}
            </span>
            <span>
              Confiance illustrative non calibrée : {answer.confidence}%{" "}
              <ArrowRight size={11} />
            </span>
          </div>
        </div>
      )}
      <div className="copilot-caveat">
        Réponses par règles locales préétablies, et non par un modèle d’IA réel.
        Elles ne remplacent pas la validation humaine.
      </div>
    </section>
  );
}
