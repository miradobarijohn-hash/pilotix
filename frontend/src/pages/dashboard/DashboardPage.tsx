import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarCheck,
  Clock3,
  Flame,
  Mail,
  MessageSquareReply,
  PhoneCall,
  ShoppingCart,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { useApi } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart, DonutChart, FunnelChart, Gauge, Sparkline } from "../../components/charts";
import { Badge, Button, Callout, Card, DataTable, ErrorState, PageHeader, Progress, Segmented, Skeleton, Stat, StatusBadge, type Column } from "../../components/ui";
import { date, money, moneyShort, monthLabel, num, pct } from "../../lib/format";

type Kpi = { key: string; label: string; value: number; variation: number | null };
type Dashboard = {
  period: { start: string; end: string; previousStart: string; previousEnd: string };
  kpis: Kpi[];
  target: { amount: number; achieved: number; rate: number } | null;
  monthlyTrend: { month: string; products: number; services: number }[];
  revenueByKind: Record<string, number>;
  recentSales: { id: string; reference: string; account: string; item: string; amount: number; status: string; date: string; kind: string }[];
  funnel: { step: string; value: number; conversion: number | null }[];
  timeSaved: { manualMinutes: number; assistedMinutes: number; messages: number; minutesSaved: number; gainPct: number };
  segments: { id: string; name: string; size: number; responseRate: number }[];
  alerts: { kind: string; level: string; title: string; link: string }[];
};
type NextAction = { kind: string; accountId: string; accountName: string; priority: number; reason: string; expectedGain: string; link: string };
type Forecast = { expectedMeetings30d: number; interval90: [number, number]; basis: string; method: string; reliable: boolean };

const PERIODS = [
  { value: "30j", label: "30 jours" },
  { value: "90j", label: "90 jours" },
  { value: "annee", label: "Année" },
] as const;

const KPI_META: Record<string, { icon: React.ReactNode; money?: boolean; pct?: boolean; to?: string }> = {
  revenue: { icon: <Banknote />, money: true, to: "/ventes" },
  weightedPipeline: { icon: <TrendingUp />, money: true, to: "/pipeline" },
  confirmedSales: { icon: <ShoppingCart />, to: "/ventes" },
  activeProspects: { icon: <Target />, to: "/prospects" },
  hotLeads: { icon: <Flame />, to: "/prospects?tier=chaud" },
  messagesSent: { icon: <Mail />, to: "/messages" },
  replyRate: { icon: <MessageSquareReply />, pct: true, to: "/inbox" },
  meetings: { icon: <CalendarCheck />, to: "/activites" },
};

const ACTION_ICON: Record<string, React.ReactNode> = { appeler: <PhoneCall size={16} />, relancer: <Mail size={16} />, écrire: <Mail size={16} /> };

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["value"]>("90j");
  const q = useApi<Dashboard>("/dashboard", { period });
  const actions = useApi<{ actions: NextAction[] }>("/actions/next", { limit: 5 });
  const forecast = useApi<Forecast>("/actions/forecast");
  const d = q.data;
  const firstName = user?.fullName.split(" ")[0] ?? "";

  const trend = useMemo(
    () =>
      (d?.monthlyTrend ?? []).map((m) => ({
        label: monthLabel(m.month),
        values: { products: m.products, services: m.services },
      })),
    [d?.monthlyTrend],
  );
  const revenueSpark = (d?.monthlyTrend ?? []).map((m) => m.products + m.services);

  const saleCols: Column<Dashboard["recentSales"][number]>[] = [
    { key: "reference", header: "Référence", render: (r) => <span className="mono small">{r.reference}</span> },
    { key: "account", header: "Client", render: (r) => <span className="cell-main">{r.account}</span> },
    { key: "item", header: "Offre", hideBelow: 900, render: (r) => <span className="truncate" style={{ maxWidth: 220, display: "inline-block" }}>{r.item}</span> },
    { key: "amount", header: "Montant", align: "right", render: (r) => money(r.amount), sortValue: (r) => r.amount },
    { key: "status", header: "Statut", render: (r) => <StatusBadge status={r.status} /> },
    { key: "date", header: "Date", hideBelow: 700, className: "nowrap", render: (r) => date(r.date), sortValue: (r) => r.date },
  ];

  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title={
          <>
            <span className="script gradient-text" style={{ fontSize: "1.15em", marginRight: 8 }}>
              Bonjour
            </span>
            {firstName}
          </>
        }
        subtitle={
          d
            ? `${user?.role === "commercial" ? "Votre activité" : "Activité de l'équipe"} du ${date(d.period.start)} au ${date(d.period.end)}, comparée à la période précédente.`
            : "Chargement des indicateurs…"
        }
        actions={<Segmented label="Période" options={[...PERIODS]} value={period} onChange={setPeriod} />}
      />

      {d && d.alerts.length > 0 && (
        <div className="row-wrap">
          {d.alerts.map((a) => (
            <Link key={a.kind} to={a.link} className="chip" style={{ textDecoration: "none" }}>
              <AlertTriangle size={14} color={a.level === "haute" ? "var(--danger)" : a.level === "moyenne" ? "var(--warning)" : "var(--info)"} />
              {a.title}
              <ArrowRight size={13} />
            </Link>
          ))}
        </div>
      )}

      <div className="grid-4">
        {(d?.kpis ?? Array.from({ length: 8 }, (_, i) => ({ key: `k${i}`, label: "…", value: 0, variation: null }))).map((k) => {
          const meta = KPI_META[k.key] ?? { icon: <Sparkles /> };
          return (
            <Stat
              key={k.key}
              loading={!d}
              label={k.label}
              icon={meta.icon}
              value={meta.money ? moneyShort(k.value) : meta.pct ? pct(k.value) : num(k.value)}
              delta={k.variation}
              foot={k.variation !== null ? "vs période précédente" : undefined}
              spark={k.key === "revenue" && revenueSpark.length > 1 ? <Sparkline values={revenueSpark} /> : undefined}
              onClick={meta.to ? () => navigate(meta.to!) : undefined}
            />
          );
        })}
      </div>

      <div className="grid-3">
        <Card className="span-2" title="Chiffre d'affaires mensuel" subtitle="Ventes confirmées, produits et services (6 derniers mois)">
          {d ? (
            <BarChart
              data={trend}
              stacked
              series={[
                { key: "products", label: "Produits" },
                { key: "services", label: "Services" },
              ]}
              valueFormat={(v) => moneyShort(v, "")}
              height={300}
            />
          ) : (
            <Skeleton height={260} />
          )}
        </Card>
        <Card title="Objectif de la période" subtitle={d?.target ? `${moneyShort(d.target.achieved)} sur ${moneyShort(d.target.amount)}` : "Aucun objectif défini"}>
          {d?.target ? (
            <div className="stack" style={{ alignItems: "center" }}>
              <Gauge value={Math.min(d.target.rate, 100)} valueLabel={pct(d.target.rate, 0)} label="atteint" />
              {d.target.rate >= 100 && <Badge tone="success">Objectif dépassé</Badge>}
            </div>
          ) : (
            <p className="muted small">Le responsable peut fixer un objectif par commercial dans Utilisateurs.</p>
          )}
          {d && (
            <>
              <hr />
              <DonutChart
                size={130}
                data={Object.entries(d.revenueByKind).map(([label, value]) => ({ label, value }))}
                centerValue={moneyShort(Object.values(d.revenueByKind).reduce((a, b) => a + b, 0), "")}
                centerLabel="Ar"
                valueFormat={(v) => money(v)}
              />
            </>
          )}
        </Card>
      </div>

      <div className="grid-3">
        <Card
          className="span-2"
          title={
            <span className="row">
              <Sparkles size={16} color="var(--primary)" /> Prochaines meilleures actions
            </span>
          }
          subtitle="Classées par priorité : score, signaux d'achat, délai depuis le dernier contact."
          actions={
            <Button size="sm" variant="ghost" iconRight={<ArrowRight />} onClick={() => navigate("/analyses")}>
              Toutes les recommandations
            </Button>
          }
        >
          {actions.isLoading && <Skeleton height={180} />}
          {actions.data && actions.data.actions.length === 0 && <p className="muted small">Aucune action prioritaire : tout est à jour.</p>}
          <div className="stack-sm">
            {actions.data?.actions.map((a, i) => (
              <Link key={a.accountId + i} to={a.link} className="card card-interactive animate-in" style={{ padding: "10px 14px", textDecoration: "none", color: "inherit", animationDelay: `${i * 40}ms` }}>
                <div className="spread">
                  <div className="row" style={{ minWidth: 0 }}>
                    <span className="empty-icon" style={{ width: 32, height: 32, borderRadius: 10 }}>
                      {ACTION_ICON[a.kind] ?? <Sparkles size={16} />}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="strong truncate">
                        {a.kind.charAt(0).toUpperCase() + a.kind.slice(1)} · {a.accountName}
                      </div>
                      <div className="muted xs truncate">{a.reason}</div>
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flex: "none" }}>
                    <div className="num strong">{Math.round(a.priority)}</div>
                    <div className="muted xs">priorité</div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </Card>
        <div className="stack">
          <Card title="Rendez-vous attendus (30 jours)">
            {forecast.data ? (
              <>
                <div className="stat-value" style={{ marginTop: 0 }}>
                  {num(forecast.data.expectedMeetings30d, 1)}
                </div>
                <div className="muted small">
                  Intervalle à 90 % : {forecast.data.interval90[0]} à {forecast.data.interval90[1]}
                </div>
                <p className="muted xs" style={{ marginTop: 8 }}>
                  {forecast.data.basis}. {forecast.data.method}
                </p>
                {!forecast.data.reliable && <Badge tone="warning">Historique insuffisant</Badge>}
              </>
            ) : (
              <Skeleton height={70} />
            )}
          </Card>
          <Card title="Temps gagné grâce à l'IA">
            {d ? (
              <>
                <div className="spread">
                  <div>
                    <div className="stat-value" style={{ marginTop: 0 }}>
                      {num(Math.round(d.timeSaved.minutesSaved / 60))} h
                    </div>
                    <div className="muted xs">sur {num(d.timeSaved.messages)} messages rédigés</div>
                  </div>
                  <Clock3 size={28} color="var(--primary)" />
                </div>
                <div style={{ marginTop: 10 }}>
                  <Progress value={d.timeSaved.gainPct} gradient label="Gain de temps" />
                  <div className="muted xs" style={{ marginTop: 4 }}>
                    {d.timeSaved.assistedMinutes} min au lieu de {d.timeSaved.manualMinutes} min par message (−{d.timeSaved.gainPct} %), hypothèse paramétrable.
                  </div>
                </div>
              </>
            ) : (
              <Skeleton height={70} />
            )}
          </Card>
        </div>
      </div>

      <div className="grid-3">
        <Card title="Entonnoir de prospection" subtitle="Chaque étape est comptée séparément sur la période.">
          {d ? <FunnelChart stages={d.funnel.map((f) => ({ label: f.step, value: f.value }))} valueFormat={(v) => num(v)} /> : <Skeleton height={260} />}
        </Card>
        <Card className="span-2" title="Dernières ventes" flush actions={<Button size="sm" variant="ghost" iconRight={<ArrowRight />} onClick={() => navigate("/ventes")}>Toutes les ventes</Button>}>
          <div style={{ marginTop: 12 }}>
            <DataTable columns={saleCols} rows={d?.recentSales} rowKey={(r) => r.id} loading={q.isLoading} compact onRowClick={(r) => navigate(`/ventes/${r.id}`)} />
          </div>
        </Card>
      </div>

      {d && d.segments.length > 0 && (
        <Card title="Segments de prospects" subtitle="Taux de réponse observé par segment (k-means sur les caractéristiques des comptes)." actions={<Button size="sm" variant="ghost" iconRight={<ArrowRight />} onClick={() => navigate("/signaux?onglet=segments")}>Explorer</Button>}>
          <div className="grid-auto">
            {d.segments.map((s) => (
              <Link key={s.id} to={`/prospects?segmentId=${s.id}`} className="card card-interactive" style={{ padding: 14, textDecoration: "none", color: "inherit" }}>
                <div className="small strong" style={{ minHeight: 38 }}>{s.name}</div>
                <div className="spread" style={{ marginTop: 8 }}>
                  <span className="muted xs">{num(s.size)} comptes</span>
                  <b className="num">{pct(s.responseRate, 0, true)}</b>
                </div>
                <div style={{ marginTop: 6 }}>
                  <Progress value={s.responseRate * 100} max={40} />
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {user?.role === "evaluateur" && (
        <Callout tone="info" title="Mode évaluateur">
          Vous consultez Pilotix en lecture seule ; les noms, e-mails et téléphones des contacts sont pseudonymisés.
        </Callout>
      )}
    </div>
  );
}
