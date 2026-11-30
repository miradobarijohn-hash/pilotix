import { useMemo, useState } from "react";
import {
  BadgeCheck,
  BarChart3,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  Flame,
  Plus,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  UserRound,
} from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import {
  prospects,
  type IdealCustomerProfile,
} from "../data/relationship-demo";
import { currentRep, sales, type Period, type Role } from "../data/demo";
import { scoreProspect } from "../lib/relationship-scoring";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  icpProfiles: IdealCustomerProfile[];
};

type ProspectView =
  "Prospects" | "Qualification" | "Performance commerciale" | "Barème du score";
const qualificationTasks = [
  "Confirmer le besoin métier et le problème à résoudre",
  "Identifier le décideur et les personnes impliquées",
  "Vérifier le budget indicatif et le calendrier",
  "Confirmer le consentement et la source des données",
];

function scoreTone(score: number): "green" | "blue" | "amber" {
  if (score >= 80) return "green";
  if (score >= 60) return "blue";
  return "amber";
}

export default function ProspectsPage({
  role,
  period,
  onDetail,
  icpProfiles,
}: Props) {
  const [view, setView] = useState<ProspectView>("Prospects");
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("Tous les statuts");
  const [selectedId, setSelectedId] = useState(prospects[0]?.id ?? "");
  const salesFrom =
    period === "30 jours"
      ? "2026-10-13"
      : period === "90 jours"
        ? "2026-08-14"
        : "2026-01-01";
  const performanceSales = sales.filter(
    (sale) =>
      sale.status === "Confirmée" &&
      sale.date >= salesFrom &&
      (role === "Responsable" || sale.owner === currentRep),
  );
  const performanceMap = new Map<
    string,
    { transactions: number; revenue: number; products: Map<string, number> }
  >();
  performanceSales.forEach((sale) => {
    const total = performanceMap.get(sale.owner) ?? {
      transactions: 0,
      revenue: 0,
      products: new Map<string, number>(),
    };
    total.transactions += 1;
    total.revenue += sale.amount;
    if (sale.kind === "Produit")
      total.products.set(sale.item, (total.products.get(sale.item) ?? 0) + 1);
    performanceMap.set(sale.owner, total);
  });
  const performanceRows = [...performanceMap.entries()]
    .map(([owner, total]) => {
      const products = [...total.products.entries()]
        .map(([item, transactions]) => ({ item, transactions }))
        .sort(
          (a, b) =>
            b.transactions - a.transactions || a.item.localeCompare(b.item),
        );
      const highest = products[0]?.transactions ?? 0;
      const lowest = products.at(-1)?.transactions ?? 0;
      return {
        owner,
        transactions: total.transactions,
        revenue: total.revenue,
        products,
        topProducts: products.filter((item) => item.transactions === highest),
        leastProducts: products.filter((item) => item.transactions === lowest),
      };
    })
    .sort((a, b) => b.transactions - a.transactions || b.revenue - a.revenue);
  const productSummary = (items: { item: string; transactions: number }[]) =>
    items.length
      ? items
          .map(
            (item) =>
              `${item.item} · ${item.transactions} opération${item.transactions === 1 ? "" : "s"}`,
          )
          .join(" / ")
      : "Aucune vente produit confirmée";
  const [checkedTasks, setCheckedTasks] = useState<Record<string, string[]>>(
    {},
  );
  const [stages, setStages] = useState<Record<string, string>>(
    Object.fromEntries(
      prospects.map((prospect) => [prospect.id, prospect.stage]),
    ),
  );
  const scored = useMemo(
    () =>
      prospects
        .filter(
          (prospect) => role === "Responsable" || prospect.owner === currentRep,
        )
        .map((prospect) => ({
          prospect,
          ...scoreProspect(prospect, icpProfiles),
        }))
        .sort((a, b) => b.total - a.total),
    [role, icpProfiles],
  );
  const visible = scored.filter(({ prospect }) => {
    const text =
      `${prospect.company} ${prospect.contact} ${prospect.sector} ${prospect.expectedOffer}`.toLowerCase();
    return (
      text.includes(query.toLowerCase()) &&
      (stageFilter === "Tous les statuts" ||
        (stages[prospect.id] ?? prospect.stage) === stageFilter)
    );
  });
  const selected =
    scored.find(({ prospect }) => prospect.id === selectedId) ?? scored[0];
  const urgentCount = scored.filter(
    ({ prospect }) => prospect.urgency >= 75,
  ).length;
  const qualifiedCount = scored.filter(
    ({ prospect }) => (stages[prospect.id] ?? prospect.stage) === "Qualifié",
  ).length;
  const toggleTask = (id: string, task: string) =>
    setCheckedTasks((current) => {
      const existing = current[id] ?? [];
      return {
        ...current,
        [id]: existing.includes(task)
          ? existing.filter((item) => item !== task)
          : [...existing, task],
      };
    });
  const showDetails = () => {
    if (!selected) return;
    const { prospect, total, match } = selected;
    onDetail(prospect.company, [
      ["Référence", prospect.id],
      ["Contact fictif", prospect.contact],
      ["Secteur et ville", `${prospect.sector} · ${prospect.city}`],
      ["Offre envisagée", prospect.expectedOffer],
      ["Score total explicable", `${total}/100`],
      ["Adéquation profil idéal", `${match.total}/100`],
      [
        "Engagement, besoin, urgence",
        `${prospect.engagement}% · ${prospect.needIntensity}% · ${prospect.urgency}%`,
      ],
      ["Source", prospect.origin],
      ["Propriétaire", prospect.owner],
      ["Consentement", prospect.consent],
      ["Prochaine action", prospect.nextAction],
    ]);
  };

  return (
    <>
      <PageTitle
        eyebrow="DÉVELOPPEMENT COMMERCIAL"
        title="Prospects"
        subtitle="Repérez les opportunités à qualifier, comprenez leur score et organisez le prochain suivi."
        action={
          <button
            className="button primary"
            onClick={() =>
              onDetail("Nouveau prospect — démonstration", [
                ["Mode", "Prototype local uniquement"],
                [
                  "Champs à confirmer",
                  "Source, consentement, besoin et responsable",
                ],
                ["Enregistrement", "Non persistant avant le backend"],
              ])
            }
          >
            <Plus size={14} /> Nouveau prospect
          </button>
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Prospects suivis"
          value={String(scored.length).padStart(2, "0")}
          change="jeu de démonstration"
          trend="neutral"
          icon={<UserRound size={16} />}
          detail="tous statuts confondus"
        />
        <StatCard
          label="Score élevé · ≥ 80"
          value={String(
            scored.filter((item) => item.total >= 80).length,
          ).padStart(2, "0")}
          change="à prioriser"
          trend="up"
          icon={<Target size={16} />}
          detail="calcul indicatif"
        />
        <StatCard
          label="Urgence détectée"
          value={String(urgentCount).padStart(2, "0")}
          change="à confirmer"
          trend="neutral"
          icon={<Flame size={16} />}
          detail="aucune alerte automatique réelle"
        />
        <StatCard
          label="Déjà qualifiés"
          value={String(qualifiedCount).padStart(2, "0")}
          change="statut local"
          trend="neutral"
          icon={<BadgeCheck size={16} />}
          detail="selon le scénario de démo"
        />
      </div>

      <div
        className="relationship-tabs"
        role="tablist"
        aria-label="Sous-parcours prospects"
      >
        {(
          [
            "Prospects",
            "Qualification",
            "Performance commerciale",
            "Barème du score",
          ] as const
        ).map((item) => (
          <button
            key={item}
            role="tab"
            aria-selected={view === item}
            className={view === item ? "active" : ""}
            onClick={() => setView(item)}
          >
            {item === "Prospects" ? (
              <UserRound size={14} />
            ) : item === "Qualification" ? (
              <ClipboardCheck size={14} />
            ) : item === "Performance commerciale" ? (
              <BarChart3 size={14} />
            ) : (
              <CircleHelp size={14} />
            )}
            {item}
          </button>
        ))}
      </div>

      {view === "Prospects" && (
        <>
          <div className="toolbar">
            <label className="input-wrap">
              <Search size={14} />
              <input
                placeholder="Entreprise, contact, secteur ou besoin…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select
              className="select-control"
              value={stageFilter}
              onChange={(event) => setStageFilter(event.target.value)}
            >
              <option>Tous les statuts</option>
              <option>Nouveau</option>
              <option>À qualifier</option>
              <option>Qualifié</option>
              <option>En nurturing</option>
            </select>
            <span className="toolbar-spacer" />
            <span className="table-count">
              Triés par score · {visible.length} fiches
            </span>
          </div>
          <Panel
            title="Liste priorisée des prospects"
            hint="Le score combine l’adéquation au profil idéal (40 %), l’engagement (25 %), l’intensité du besoin (20 %) et l’urgence (15 %)."
          >
            <div className="table-scroll">
              <table className="data-table prospects-table">
                <thead>
                  <tr>
                    <th>PROSPECT</th>
                    <th>OFFRE / BESOIN</th>
                    <th>SOURCE</th>
                    <th>SCORE</th>
                    <th>STATUT</th>
                    <th>RESPONSABLE</th>
                    <th>DERNIER CONTACT</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ prospect, total, match }) => (
                    <tr
                      key={prospect.id}
                      className={
                        selectedId === prospect.id ? "selected-row" : ""
                      }
                      tabIndex={0}
                      onClick={() => setSelectedId(prospect.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") setSelectedId(prospect.id);
                      }}
                    >
                      <td>
                        <span className="table-entity">
                          <i className="entity-mark">
                            {prospect.company.slice(0, 1)}
                          </i>
                          <span>
                            <b>{prospect.company}</b>
                            <small>
                              {prospect.sector} · {prospect.city}
                            </small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="prospect-offer">
                          {prospect.expectedOffer}
                        </span>
                        <small className="prospect-fit">
                          Adéquation ICP {match.total}%
                        </small>
                      </td>
                      <td>{prospect.origin}</td>
                      <td>
                        <span className={`lead-score ${scoreTone(total)}`}>
                          {total}
                        </span>
                        <small className="prospect-fit">/100</small>
                      </td>
                      <td>
                        <select
                          aria-label={`Statut de ${prospect.company}`}
                          className="inline-stage"
                          value={stages[prospect.id] ?? prospect.stage}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) =>
                            setStages((current) => ({
                              ...current,
                              [prospect.id]: event.target.value,
                            }))
                          }
                        >
                          <option>Nouveau</option>
                          <option>À qualifier</option>
                          <option>Qualifié</option>
                          <option>En nurturing</option>
                        </select>
                      </td>
                      <td>{prospect.owner}</td>
                      <td>{formatDate(prospect.lastContact)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 && (
                <div className="empty-state">
                  Aucun prospect ne correspond à ces filtres.
                </div>
              )}
            </div>
            {selected && (
              <div className="prospect-selection-bar">
                <span>
                  <Sparkles size={13} /> Sélection :{" "}
                  <b>{selected.prospect.company}</b> · prochaine étape :{" "}
                  {selected.prospect.nextAction}
                </span>
                <button
                  className="text-button"
                  onClick={() => setView("Qualification")}
                >
                  Ouvrir la qualification <ChevronRight size={13} />
                </button>
              </div>
            )}
          </Panel>
        </>
      )}

      {view === "Qualification" && selected && (
        <div className="prospect-workspace">
          <Panel
            title={`Qualification · ${selected.prospect.company}`}
            hint="Les critères cochés et changements de statut ne sont conservés que dans cette session de démonstration."
            action={
              <StatusBadge tone={scoreTone(selected.total)}>
                {selected.total}/100 · score
              </StatusBadge>
            }
          >
            <div className="prospect-profile-grid">
              <div>
                <small>Besoin détecté</small>
                <b>{selected.prospect.needSummary}</b>
              </div>
              <div>
                <small>Offre envisagée</small>
                <b>{selected.prospect.expectedOffer}</b>
              </div>
              <div>
                <small>Budget estimatif · démo</small>
                <b>{formatMoney(selected.prospect.estimatedBudget)}</b>
              </div>
              <div>
                <small>Source / consentement</small>
                <b>
                  {selected.prospect.origin} · {selected.prospect.consent}
                </b>
              </div>
            </div>
            <div className="qualification-checklist">
              <h3>Étapes de qualification</h3>
              {qualificationTasks.map((task) => {
                const isChecked = (
                  checkedTasks[selected.prospect.id] ?? []
                ).includes(task);
                return (
                  <label
                    key={task}
                    className={`qualification-task ${isChecked ? "checked" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleTask(selected.prospect.id, task)}
                    />
                    <span className="qualification-checkbox">
                      {isChecked && <Check size={12} />}
                    </span>
                    <span>{task}</span>
                  </label>
                );
              })}
            </div>
            <div className="next-action-card">
              <span className="next-action-icon">
                <TrendingUp size={15} />
              </span>
              <div>
                <small>Prochaine action proposée</small>
                <b>{selected.prospect.nextAction}</b>
                <span>
                  Responsable : {selected.prospect.owner} · échéance à planifier
                </span>
              </div>
              <button
                className="button"
                onClick={() =>
                  onDetail("Tâche de suivi — démonstration", [
                    ["Prospect", selected.prospect.company],
                    ["Action", selected.prospect.nextAction],
                    ["Enregistrement", "Aucun, prototype local"],
                  ])
                }
              >
                Préparer le rappel
              </button>
            </div>
            <div className="qualification-actions">
              <button className="button" onClick={showDetails}>
                Fiche du prospect
              </button>
              <button
                className="button primary"
                onClick={() =>
                  onDetail("Conversion en opportunité — démonstration", [
                    ["Prospect", selected.prospect.company],
                    ["Offre", selected.prospect.expectedOffer],
                    [
                      "Budget indicatif",
                      formatMoney(selected.prospect.estimatedBudget),
                    ],
                    [
                      "Action réelle",
                      "La conversion sera connectée au backend plus tard",
                    ],
                  ])
                }
              >
                Convertir en opportunité
              </button>
            </div>
          </Panel>
          <Panel
            title="Décomposition du score"
            hint="Calcul illustratif, pas une décision automatique."
          >
            <ScoreBreakdown
              total={selected.total}
              match={selected.match}
              prospect={selected.prospect}
            />
            <div className="governance-disclaimer">
              <CircleHelp size={13} />
              <span>
                Vérifier manuellement le besoin, le budget et le consentement
                avant de contacter ou de convertir.
              </span>
            </div>
          </Panel>
        </div>
      )}

      {view === "Barème du score" && (
        <div className="prospect-workspace">
          <Panel
            title="Barème transparent de qualification"
            hint="Les pondérations sont des choix de démonstration à valider avec l’entreprise."
          >
            <div className="score-weight-list">
              {[
                [
                  "Adéquation au profil idéal",
                  "40 %",
                  "Secteur, taille, budget et besoins recherchés.",
                ],
                [
                  "Engagement",
                  "25 %",
                  "Interactions récentes et intérêt exprimé dans les données fictives.",
                ],
                [
                  "Intensité du besoin",
                  "20 %",
                  "Clarté et importance du problème à résoudre.",
                ],
                [
                  "Urgence / calendrier",
                  "15 %",
                  "Échéance annoncée et fenêtre de décision.",
                ],
              ].map(([title, percent, explanation]) => (
                <div key={title} className="score-weight-row">
                  <span className="weight-badge">{percent}</span>
                  <div>
                    <b>{title}</b>
                    <small>{explanation}</small>
                  </div>
                </div>
              ))}
            </div>
            <div className="score-equation">
              Score final = adéquation ICP × 0,40 + engagement × 0,25 + besoin ×
              0,20 + urgence × 0,15
            </div>
            <div className="governance-disclaimer">
              <CircleHelp size={13} />
              <span>
                Le score doit rester explicable, traçable et contrôlé par le
                commercial ; il ne doit jamais exclure seul un prospect.
              </span>
            </div>
          </Panel>
          <Panel
            title="Exemple de calcul"
            hint="Exemple illustratif sur le prospect actuellement sélectionné."
          >
            {selected ? (
              <ScoreBreakdown
                total={selected.total}
                match={selected.match}
                prospect={selected.prospect}
              />
            ) : (
              <div className="empty-state">Aucun prospect disponible.</div>
            )}
          </Panel>
        </div>
      )}

      {view !== "Performance commerciale" && (
        <div className="page-footnote">
          <Sparkles size={13} /> Scores et noms fictifs : aucune intention ou
          capacité d’achat réelle n’est inférée dans ce prototype.
        </div>
      )}
      {view === "Performance commerciale" && (
        <>
          <div className="ai-notice">
            <BarChart3 size={15} />
            <span>
              <b>Classement indicatif.</b> La mesure compte les ventes
              confirmées enregistrées, pas les unités vendues : la quantité par
              ligne n’existe pas dans les données de démonstration.
            </span>
          </div>
          <div className="stat-grid three-stats">
            <StatCard
              label="Commercial le plus actif"
              value={performanceRows[0]?.owner ?? "—"}
              change={`${performanceRows[0]?.transactions ?? 0} ventes confirmées`}
              trend="neutral"
              icon={<TrendingUp size={16} />}
              detail={`période : ${period.toLowerCase()}`}
            />
            <StatCard
              label="Ventes confirmées observées"
              value={String(
                performanceRows.reduce((sum, row) => sum + row.transactions, 0),
              )}
              change="après filtre de rôle"
              trend="neutral"
              icon={<BadgeCheck size={16} />}
              detail="comptage des opérations"
            />
            <StatCard
              label="Transactions produits"
              value={String(
                performanceRows.reduce(
                  (sum, row) =>
                    sum +
                    row.products.reduce(
                      (count, product) => count + product.transactions,
                      0,
                    ),
                  0,
                ),
              )}
              change="produits uniquement"
              trend="neutral"
              icon={<Target size={16} />}
              detail="pas des quantités d’unités"
            />
          </div>
          <Panel
            title="Activité par commercial"
            hint="Tri par nombre de ventes confirmées puis par chiffre d’affaires confirmé ; les égalités partagent le rang."
          >
            <div className="table-scroll">
              <table className="data-table operations-table performance-table">
                <thead>
                  <tr>
                    <th>RANG</th>
                    <th>COMMERCIAL</th>
                    <th>VENTES CONFIRMÉES</th>
                    <th>CA CONFIRMÉ · DÉMO</th>
                    <th>PRODUIT LE PLUS VENDU</th>
                    <th>PRODUIT LE MOINS VENDU</th>
                  </tr>
                </thead>
                <tbody>
                  {performanceRows.map((row, index) => {
                    const tied =
                      index > 0 &&
                      row.transactions ===
                        performanceRows[index - 1].transactions;
                    return (
                      <tr key={row.owner}>
                        <td>
                          <span className="rank-badge">
                            {tied ? index : index + 1}
                          </span>
                        </td>
                        <td>
                          <b>{row.owner}</b>
                          {row.transactions ===
                            performanceRows[0]?.transactions && (
                            <small className="cell-subtitle">
                              Plus actif sur cette période
                            </small>
                          )}
                        </td>
                        <td>
                          <strong>{row.transactions}</strong>
                        </td>
                        <td className="money-cell">
                          {formatMoney(row.revenue, true)}
                        </td>
                        <td>{productSummary(row.topProducts)}</td>
                        <td>
                          {row.products.length === 1 ? (
                            <span className="muted-inline">
                              Comparaison insuffisante ·{" "}
                              {productSummary(row.leastProducts)}
                            </span>
                          ) : (
                            productSummary(row.leastProducts)
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {performanceRows.length === 0 && (
                <div className="empty-state">
                  Aucune vente confirmée pour cette période et ce rôle.
                </div>
              )}
            </div>
          </Panel>
          <div className="governance-disclaimer">
            <CircleHelp size={13} />
            <span>
              Période : {period.toLowerCase()} · source : registre local de
              ventes fictives · vue : {role.toLowerCase()}. Le produit
              plus/moins vendu se base sur le nombre de transactions confirmées
              par libellé ; valider unités, retours et annulations avant tout
              classement réel.
            </span>
          </div>
        </>
      )}
    </>
  );
}

function ScoreBreakdown({
  total,
  match,
  prospect,
}: {
  total: number;
  match: ReturnType<typeof scoreProspect>["match"];
  prospect: (typeof prospects)[number];
}) {
  const rows = [
    ["Adéquation au profil idéal", match.total, "40 %"],
    ["Engagement", prospect.engagement, "25 %"],
    ["Intensité du besoin", prospect.needIntensity, "20 %"],
    ["Urgence / calendrier", prospect.urgency, "15 %"],
  ] as const;
  return (
    <div className="score-breakdown">
      {rows.map(([label, value, weight]) => (
        <div key={label} className="score-factor">
          <span>
            <b>{label}</b>
            <small>Poids {weight}</small>
          </span>
          <div className="score-factor-track">
            <i style={{ width: `${value}%` }} />
          </div>
          <strong>{value}</strong>
        </div>
      ))}
      <div className="score-total-row">
        <span>Score global · démo</span>
        <strong>
          {total}
          <small>/100</small>
        </strong>
      </div>
    </div>
  );
}
