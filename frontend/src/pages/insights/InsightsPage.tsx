import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck,
  CalendarClock,
  Clock3,
  Gauge as GaugeIcon,
  Lightbulb,
  ListChecks,
  Mail,
  MessageSquareText,
  PhoneCall,
  Printer,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { Heatmap } from "../../components/charts";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  Progress,
  Skeleton,
  Stat,
  Tabs,
  Textarea,
  useTabParam,
  type Column,
  type Tone,
} from "../../components/ui";
import { IMAGES } from "../../lib/images";
import { num, pct } from "../../lib/format";
import { AccountPicker, MethodLine, type AccountLite } from "./common";

/* ---------- Types des réponses ---------- */
type Recommendation = {
  id: string;
  title: string;
  category: string;
  priority: string;
  confidence: number;
  period: string;
  reason: string;
  data: string;
  action: string;
  link?: string;
};
type InsightsRes = {
  recommendations: Recommendation[];
  factors: { atRisk: number; servicesShare: number | null; averageDataQuality: number | null };
  notice: string;
};
type ToolData = { columns: string[]; rows: (string | number | null)[][]; basis: string; filters?: Record<string, unknown> };
type CopilotAnswer = {
  question?: string;
  answer: string;
  tool: string | null;
  params?: Record<string, unknown>;
  data?: ToolData;
  method: string;
  confidence?: string;
  notice?: string;
  suggestions?: string[];
};
type QuickQuestion = { question: string; tool: string; params: Record<string, unknown> };
type NextAction = { kind: string; accountId: string; accountName: string; priority: number; reason: string; expectedGain: string; link: string };
type NextActionsRes = {
  actions: NextAction[];
  overSolicited: { contactId: string; accountName: string; messages: number; rule: string }[];
  rule: string;
};
type BestTime = {
  days: string[];
  hours: number[];
  matrix: number[][];
  counts: number[][];
  best: { day: string; hour: number; probability: number };
  sample: number;
  scope: string;
  method: string;
  warning: string | null;
};
type Forecast = { expectedMeetings30d: number; interval90: [number, number]; basis: string; method: string; reliable: boolean };

const TOOL_LABELS: Record<string, string> = {
  sales_summary: "Synthèse des ventes",
  top_products: "Produits les plus vendus",
  top_prospects: "Meilleurs prospects",
  commercial_performance: "Performance des commerciaux",
  stock_alerts: "Alertes de stock",
  overdue_invoices: "Factures en retard",
  pipeline_at_risk: "Affaires à risque",
};
const METHOD_LABELS: Record<string, string> = {
  llm: "Modèle de langage (choix de l'outil et rédaction)",
  "mots-clés": "Mots-clés (repli local, sans IA générative)",
  règles: "Requête prédéfinie (déterministe)",
};
const CATEGORY_TONE: Record<string, Tone> = {
  Opportunité: "success",
  Risque: "danger",
  Tendance: "info",
  "Qualité des données": "warning",
  Stock: "accent",
};
const ACTION_ICON: Record<string, React.ReactNode> = { appeler: <PhoneCall size={16} />, relancer: <Mail size={16} />, écrire: <Mail size={16} /> };

const fmtRate = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")} %`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function InsightsPage() {
  const { canWrite } = useAuth();
  const [tab, setTab] = useTabParam("recommandations");
  const tabs = [
    { key: "recommandations", label: "Recommandations", icon: <Lightbulb size={15} /> },
    { key: "copilote", label: "Copilote", icon: <Bot size={15} /> },
    { key: "actions", label: "Prochaines actions", icon: <ListChecks size={15} />, hidden: !canWrite },
    { key: "moment", label: "Moment d'envoi", icon: <CalendarClock size={15} /> },
  ];
  const active = tabs.find((t) => t.key === tab && !t.hidden)?.key ?? "recommandations";

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Analyses & copilote"
        subtitle="Recommandations expliquées, questions en langage naturel sur vos données et aide au choix des prochaines actions. Tout reste à valider par un humain."
        actions={
          <Button variant="ghost" icon={<Printer />} className="no-print" onClick={() => window.print()} title="Ouvre l'impression : choisissez « Enregistrer au format PDF » comme imprimante">
            Rapport PDF
          </Button>
        }
      />
      <p className="print-only small" style={{ margin: 0 }}>
        Rapport d'analyse Pilotix · {new Date().toLocaleDateString("fr-FR")} · Les recommandations sont des aides à la décision à valider par un humain.
      </p>
      <Tabs items={tabs} value={active} onChange={setTab} className="no-shrink no-print" />
      {active === "recommandations" && <RecommendationsTab />}
      {active === "copilote" && <CopilotTab />}
      {active === "actions" && <NextActionsTab />}
      {active === "moment" && <BestTimeTab />}
    </div>
  );
}

/* ================================================================== Recommandations */
function RecommendationsTab() {
  const q = useApi<InsightsRes>("/insights");
  const forecast = useApi<Forecast>("/actions/forecast");
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="grid-4">
        <Stat loading={!d} label="Recommandations à examiner" icon={<Lightbulb />} value={num(d?.recommendations.length ?? 0)} foot="calculées à l'ouverture" />
        <Stat loading={!d} label="Affaires à sécuriser" icon={<AlertTriangle />} value={num(d?.factors.atRisk ?? 0)} foot="échéance sous 10 jours" />
        <Stat
          loading={!d}
          label="Part des services"
          icon={<TrendingUp />}
          value={d?.factors.servicesShare != null ? pct(d.factors.servicesShare, 0, true) : "—"}
          foot="du CA sur 3 mois"
        />
        <Stat
          loading={!d}
          label="Qualité moyenne des fiches"
          icon={<ShieldCheck />}
          value={d?.factors.averageDataQuality != null ? `${num(d.factors.averageDataQuality, 0)}/100` : "—"}
          foot="champs, e-mail, base légale"
        />
      </div>

      <div className="grid-3">
        <div className="span-2 stack">
          {q.isLoading && (
            <div className="grid-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} height={210} />
              ))}
            </div>
          )}
          {d && d.recommendations.length === 0 && (
            <Card>
              <EmptyState image={IMAGES.analytics} title="Aucune recommandation pour l'instant">
                Rien d'urgent ne ressort de vos données : pas de prospect chaud délaissé, pas d'affaire en retard ni de fiche incomplète.
              </EmptyState>
            </Card>
          )}
          {d && d.recommendations.length > 0 && (
            <div className="grid-2">
              {d.recommendations.map((r, i) => (
                <RecommendationCard key={r.id} r={r} index={i} />
              ))}
            </div>
          )}
          {d && (
            <Callout tone="ai" title="Comment lire ces recommandations">
              {d.notice} Chaque carte précise les données prises en compte, la période et une confiance indicative (règle explicite, pas un modèle
              statistique).
            </Callout>
          )}
        </div>
        <div className="stack">
          <ForecastCard forecast={forecast.data} loading={forecast.isLoading} />
          <Card title="Aller plus loin">
            <div className="stack-sm">
              <ButtonLink to="/analyses?onglet=copilote" variant="soft" icon={<Bot size={16} />}>
                Poser une question au copilote
              </ButtonLink>
              <ButtonLink to="/labo" variant="ghost" icon={<Sparkles size={16} />}>
                Comprendre le scoring (laboratoire IA)
              </ButtonLink>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function RecommendationCard({ r, index }: { r: Recommendation; index: number }) {
  const urgent = r.priority === "À traiter";
  return (
    <Card className="animate-in" style={{ animationDelay: `${index * 50}ms` }} bodyClassName="reco">
      <div className="row-wrap" style={{ gap: 6 }}>
        <Badge tone={CATEGORY_TONE[r.category] ?? "default"}>{r.category}</Badge>
        <Badge tone={urgent ? "danger" : "outline"} dot={urgent}>
          {r.priority}
        </Badge>
      </div>
      <h3 style={{ fontSize: "var(--text-base)", lineHeight: 1.35 }}>{r.title}</h3>
      <p className="small" style={{ margin: 0 }}>
        {r.reason}
      </p>
      <dl>
        <dt>Données</dt>
        <dd>{r.data}</dd>
        <dt>Période</dt>
        <dd>{r.period}</dd>
        <dt>Action proposée</dt>
        <dd>{r.action}</dd>
      </dl>
      <div className="reco-foot">
        <div style={{ minWidth: 120, flex: 1 }}>
          <div className="spread xs muted">
            <span>Confiance indicative</span>
            <b className="num" style={{ color: "var(--text)" }}>
              {r.confidence} %
            </b>
          </div>
          <Progress value={r.confidence} label="Confiance indicative" />
        </div>
        {r.link && (
          <ButtonLink to={r.link} size="sm" variant="ghost">
            Ouvrir <ArrowRight size={14} />
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}

function ForecastCard({ forecast, loading }: { forecast?: Forecast; loading: boolean }) {
  return (
    <Card title={<span className="row"><CalendarCheck size={16} color="var(--primary)" /> Rendez-vous attendus (30 jours)</span>}>
      {loading || !forecast ? (
        <Skeleton height={90} />
      ) : (
        <>
          <div className="stat-value" style={{ marginTop: 0 }}>
            {num(forecast.expectedMeetings30d, 1)}
          </div>
          <div className="muted small">
            Intervalle à 90 % : entre {forecast.interval90[0]} et {forecast.interval90[1]} rendez-vous
          </div>
          <MethodLine>
            Base : {forecast.basis}. Méthode : {forecast.method}
          </MethodLine>
          {!forecast.reliable && (
            <Badge tone="warning" icon={<AlertTriangle size={12} />}>
              Historique insuffisant, prévision fragile
            </Badge>
          )}
        </>
      )}
    </Card>
  );
}

/* ================================================================== Copilote */
type Turn = { id: number; question: string; answer?: CopilotAnswer; error?: string };

function CopilotTab() {
  const quick = useApi<QuickQuestion[]>("/copilot/quick-questions");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const seq = useRef(1);
  const scroller = useRef<HTMLDivElement>(null);

  const update = (id: number, patch: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const ask = useApiMutation<CopilotAnswer, { id: number; body: { question: string } }>("post", "/copilot/ask", {
    silentError: true,
    onSuccess: (res, v) => update(v.id, { answer: res }),
    onError: (err, v) => update(v.id, { error: err.userMessage }),
  });
  const runQuick = useApiMutation<CopilotAnswer, { id: number; index: number }>("post", (v) => `/copilot/quick/${v.index}`, {
    silentError: true,
    onSuccess: (res, v) => update(v.id, { answer: res }),
    onError: (err, v) => update(v.id, { error: err.userMessage }),
  });
  const busy = ask.isPending || runQuick.isPending;

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns]);

  const send = (question: string) => {
    const qn = question.trim();
    if (qn.length < 3 || busy) return;
    const id = seq.current++;
    setTurns((ts) => [...ts, { id, question: qn }]);
    // Une question rapide connue passe par la requête prédéfinie (déterministe).
    const idx = quick.data?.findIndex((x) => x.question === qn) ?? -1;
    if (idx >= 0) runQuick.mutate({ id, index: idx });
    else ask.mutate({ id, body: { question: qn } });
    setText("");
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(text);
  };

  return (
    <div className="grid-3">
      <Card
        className="span-2"
        title={<span className="row"><Bot size={17} color="var(--primary)" /> Copilote d'analyse</span>}
        subtitle="Il choisit un outil d'analyse (ventes, prospects, stock, factures, pipeline), l'exécute sur vos données puis résume le résultat."
        actions={turns.length > 0 ? <Button size="sm" variant="ghost" onClick={() => setTurns([])}>Effacer</Button> : undefined}
      >
        <div className="chat" ref={scroller} aria-live="polite">
          {turns.length === 0 && (
            <EmptyState icon={<MessageSquareText />} title="Posez une question sur votre activité">
              Par exemple : « Quels prospects chauds relancer à Toamasina ? » ou « Quelles factures sont en retard ? ». Les réponses citent l'outil
              utilisé et les données consultées.
            </EmptyState>
          )}
          {turns.map((t) => (
            <div key={t.id} className="stack-sm">
              <div className="chat-q">{t.question}</div>
              {!t.answer && !t.error && (
                <div className="chat-a">
                  <div className="row muted small">
                    <span className="spinner" aria-hidden /> Analyse des données…
                  </div>
                </div>
              )}
              {t.error && (
                <div className="chat-a">
                  <Callout tone="danger" title="La question n'a pas pu être traitée">
                    {t.error}
                  </Callout>
                </div>
              )}
              {t.answer && <AnswerBubble a={t.answer} onSuggest={send} />}
            </div>
          ))}
        </div>
        <form className="chat-compose" onSubmit={onSubmit}>
          <Textarea
            aria-label="Votre question"
            placeholder="Votre question…"
            value={text}
            maxLength={500}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
          />
          <Button type="submit" variant="primary" icon={<Send size={16} />} loading={busy} disabled={text.trim().length < 3}>
            Envoyer
          </Button>
        </form>
      </Card>
      <div className="stack">
        <Card title="Questions rapides" subtitle="Requêtes prédéfinies, sans modèle de langage : résultat reproductible.">
          {quick.isLoading && <Skeleton height={160} />}
          {quick.error && <ErrorState error={quick.error} onRetry={() => quick.refetch()} />}
          <div className="stack-sm">
            {quick.data?.map((qq) => (
              <button key={qq.question} type="button" className="chip" style={{ justifyContent: "flex-start", height: "auto", minHeight: 32, padding: "6px 12px", textAlign: "left" }} disabled={busy} onClick={() => send(qq.question)}>
                <Sparkles size={13} color="var(--primary)" />
                {qq.question}
              </button>
            ))}
          </div>
        </Card>
        <Callout tone="info" title="Validation humaine">
          Le copilote lit les données sans rien modifier. Ses réponses sont indicatives : vérifiez les chiffres et le contexte avant toute décision.
        </Callout>
      </div>
    </div>
  );
}

function AnswerBubble({ a, onSuggest }: { a: CopilotAnswer; onSuggest: (q: string) => void }) {
  const [showTable, setShowTable] = useState(true);
  const data = a.data;
  const isMoneyCol = (c: string) => /\(Ar\)|montant|CA/i.test(c);
  return (
    <div className="chat-a">
      <p style={{ margin: 0 }}>{a.answer}</p>
      <div className="row-wrap" style={{ gap: 6, marginTop: 10 }}>
        {a.tool ? (
          <Badge tone="primary" icon={<GaugeIcon size={12} />}>
            Outil : {TOOL_LABELS[a.tool] ?? a.tool}
          </Badge>
        ) : (
          <Badge tone="warning">Aucun outil adapté</Badge>
        )}
        <Badge tone="outline">Méthode : {METHOD_LABELS[a.method] ?? a.method}</Badge>
        {a.confidence && <Badge tone="outline">Confiance {a.confidence}</Badge>}
      </div>
      {data && data.rows.length > 0 && (
        <>
          <Button size="sm" variant="ghost" style={{ marginTop: 6, paddingLeft: 0 }} onClick={() => setShowTable((s) => !s)}>
            {showTable ? "Masquer" : "Afficher"} les données ({data.rows.length} ligne{data.rows.length > 1 ? "s" : ""})
          </Button>
          {showTable && (
            <div className="table-wrap">
              <table className="table table-compact">
                <thead>
                  <tr>
                    {data.columns.map((c) => (
                      <th key={c} className={typeof data.rows[0]?.[data.columns.indexOf(c)] === "number" ? "right" : undefined}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((cell, j) => (
                        <td key={j} className={typeof cell === "number" ? "right num" : undefined}>
                          {typeof cell === "number" ? (isMoneyCol(data.columns[j] ?? "") ? num(cell) : num(cell, 1)) : String(cell ?? "—")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {data && data.rows.length === 0 && <p className="muted small" style={{ marginTop: 8 }}>L'outil n'a renvoyé aucune ligne.</p>}
      {a.suggestions && a.suggestions.length > 0 && (
        <div className="row-wrap" style={{ marginTop: 10 }}>
          {a.suggestions.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => onSuggest(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <MethodLine>
        {data?.basis ? <>Données : {data.basis}. </> : null}
        {a.params && Object.keys(a.params).length > 0 && (
          <>
            Paramètres : {Object.entries(a.params).map(([k, v]) => `${k} = ${String(v)}`).join(", ")}.{" "}
          </>
        )}
        <b>{a.notice ?? "Résultat à vérifier par un humain avant toute décision."}</b>
      </MethodLine>
    </div>
  );
}

/* ================================================================== Prochaines actions */
function NextActionsTab() {
  const navigate = useNavigate();
  const q = useApi<NextActionsRes>("/actions/next", { limit: 50 });
  const cols: Column<NextAction>[] = [
    {
      key: "rank",
      header: "#",
      width: 44,
      render: (r) => <span className="num muted">{(q.data?.actions.indexOf(r) ?? 0) + 1}</span>,
    },
    {
      key: "kind",
      header: "Action",
      render: (r) => (
        <span className="row" style={{ gap: 6 }}>
          {ACTION_ICON[r.kind] ?? <Sparkles size={16} />}
          {cap(r.kind)}
        </span>
      ),
      sortValue: (r) => r.kind,
    },
    { key: "accountName", header: "Compte", render: (r) => <span className="cell-main">{r.accountName}</span>, sortValue: (r) => r.accountName },
    { key: "reason", header: "Pourquoi", hideBelow: 900, render: (r) => <span className="small">{r.reason}</span> },
    { key: "expectedGain", header: "Gain attendu", hideBelow: 1100, render: (r) => <span className="small muted">{r.expectedGain}</span> },
    {
      key: "priority",
      header: "Priorité",
      align: "right",
      sortValue: (r) => r.priority,
      render: (r) => (
        <div style={{ minWidth: 90 }}>
          <b className="num">{num(r.priority, 1)}</b>
          <Progress value={r.priority} label="Priorité" />
        </div>
      ),
    },
  ];
  return (
    <div className="stack" style={{ gap: 20 }}>
      <Card
        flush
        title="Prochaines meilleures actions"
        subtitle={q.data?.rule ?? "Classement par probabilité de conversion, valeur potentielle et urgence."}
      >
        <div style={{ marginTop: 12 }}>
          <DataTable
            columns={cols}
            rows={q.data?.actions}
            rowKey={(r) => r.accountId + r.kind}
            loading={q.isLoading}
            error={q.error}
            onRetry={() => q.refetch()}
            onRowClick={(r) => navigate(r.link)}
            empty={<EmptyState icon={<ListChecks />} title="Aucune action prioritaire">Vos prospects sont à jour : aucune relance urgente.</EmptyState>}
          />
        </div>
      </Card>
      {q.data && (
        <Card
          title={<span className="row"><AlertTriangle size={16} color="var(--warning)" /> Contacts trop sollicités</span>}
          subtitle="Contacts ayant reçu le nombre maximal de messages sur la période : à laisser respirer."
        >
          {q.data.overSolicited.length === 0 ? (
            <p className="muted small">Aucun contact n'a atteint la limite de sollicitation.</p>
          ) : (
            <div className="stack-sm">
              {q.data.overSolicited.map((o) => (
                <div key={o.contactId} className="spread small">
                  <span className="strong">{o.accountName}</span>
                  <span className="muted">
                    {o.messages} messages · {o.rule}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/* ================================================================== Meilleur moment d'envoi */
function BestTimeTab() {
  const [account, setAccount] = useState<AccountLite | null>(null);
  const q = useApi<BestTime>("/actions/best-time", { accountId: account?.id });
  const forecast = useApi<Forecast>("/actions/forecast");
  const d = q.data;
  const rows = useMemo(() => (d ? d.days.map(cap) : []), [d]);
  const cols = useMemo(() => (d ? d.hours.map((h) => `${h} h`) : []), [d]);
  const matrix = d?.matrix;
  const value = useMemo(() => (r: number, c: number) => matrix?.[r]?.[c] ?? null, [matrix]);

  return (
    <div className="grid-3">
      <Card
        className="span-2"
        title={<span className="row"><Clock3 size={16} color="var(--primary)" /> Meilleur moment pour envoyer</span>}
        subtitle="Taux de réponse estimé par jour et par heure (heure de votre fuseau)."
        actions={
          <div style={{ width: 280, maxWidth: "100%" }}>
            <AccountPicker value={account} onChange={setAccount} placeholder="Affiner pour un prospect…" kind="prospect" />
          </div>
        }
      >
        {q.error && !d && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {!d && !q.error && <Skeleton height={260} />}
        {d && (
          <>
            {account && (
              <div className="row" style={{ marginBottom: 10 }}>
                <Badge tone="info">Portée : {d.scope}</Badge>
                <Button size="sm" variant="ghost" onClick={() => setAccount(null)}>
                  Revenir à tous les envois
                </Button>
              </div>
            )}
            <Heatmap key={`${account?.id ?? "all"}-${d.sample}`} rows={rows} cols={cols} value={value} format={fmtRate} />
            <MethodLine>
              {d.method} Échantillon : {num(d.sample)} envoi{d.sample > 1 ? "s" : ""} ({d.scope}).
            </MethodLine>
            {d.warning && (
              <Callout tone="warning" title="Échantillon trop faible">
                {d.warning}
                {d.sample === 0 && " Aucun envoi n'a eu lieu entre 7 h et 18 h : toutes les cases affichent la moyenne par défaut."}
              </Callout>
            )}
          </>
        )}
      </Card>
      <div className="stack">
        <Card title="Créneau conseillé">
          {d && d.sample === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              Pas encore de créneau à recommander : aucun envoi n'a été mesuré sur la plage 7 h – 18 h. Le premier créneau de la carte n'est qu'un
              ex æquo.
            </p>
          ) : d ? (
            <>
              <div className="stat-value" style={{ marginTop: 0 }}>
                {cap(d.best.day)} · {d.best.hour} h
              </div>
              <div className="muted small">Taux de réponse estimé : {fmtRate(d.best.probability)}</div>
              {d.sample < 100 && (
                <p className="xs muted" style={{ marginTop: 8 }}>
                  Peu de données : le créneau reste proche de la moyenne. À confirmer avec un test A/B sur vos séquences.
                </p>
              )}
            </>
          ) : (
            <Skeleton height={70} />
          )}
        </Card>
        <ForecastCard forecast={forecast.data} loading={forecast.isLoading} />
        <Link to="/sequences" className="small row" style={{ gap: 4 }}>
          Programmer une séquence <ArrowRight size={13} />
        </Link>
      </div>
    </div>
  );
}
