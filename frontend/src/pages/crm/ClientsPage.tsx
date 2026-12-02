import { useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, Banknote, Building2, Crown, FileText, Plus, Receipt, Users } from "lucide-react";
import { useApi } from "../../api/hooks";
import type { Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart, DonutChart } from "../../components/charts";
import { Badge, ButtonLink, Button, Card, DataTable, EmptyState, PageHeader, Pagination, SearchInput, Select, Skeleton, Stat, type Column } from "../../components/ui";
import { money, moneyShort, num, pct, relative } from "../../lib/format";
import { AccountDrawer } from "./AccountDrawer";
import { AccountForm } from "./AccountForm";
import { OwnerChip, SECTORS, useDebounced, useTeam, type Account } from "./shared";
import "./crm.css";

const PAGE_SIZE = 200;

type ChurnItem = { accountId: string; name: string; sector: string | null; lifetimeRevenue: number; score: number; level: "Faible" | "Moyen" | "Élevé"; reasons: string[] };

/** CLI-07 : clients à risque de départ (inactivité, messages négatifs, factures en retard), avec la raison de chaque alerte. */
function ChurnRiskCard({ onOpen }: { onOpen: (id: string) => void }) {
  const risk = useApi<{ items: ChurnItem[]; total: number }>("/accounts/churn-risk", { limit: 8 });
  const items = risk.data?.items ?? [];
  return (
    <Card title="Clients à risque de départ" subtitle="Indicateur d'aide : à vérifier avant d'agir, jamais une décision automatique.">
      {!risk.data ? (
        <Skeleton height={80} />
      ) : items.length === 0 ? (
        <p className="muted small">Aucun client à risque détecté : commandes récentes, pas de message négatif, factures à jour.</p>
      ) : (
        <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 8 }}>
          {items.map((c) => (
            <li key={c.accountId} className="spread" style={{ alignItems: "flex-start", gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <Button size="sm" variant="ghost" onClick={() => onOpen(c.accountId)} style={{ fontWeight: 600, paddingLeft: 0 }}>{c.name}</Button>
                <div className="muted xs">{c.reasons.join(" ")}</div>
              </div>
              <Badge tone={c.level === "Élevé" ? "danger" : "warning"} icon={<AlertTriangle size={12} />} title={`Score de risque : ${c.score} sur 100`}>
                {c.level} · {c.score}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function ClientsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { canWrite, isManager } = useAuth();
  const team = useTeam();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const [sector, setSector] = useState("");
  const [owner, setOwner] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);

  // Le portefeuille clients reste de taille modeste : une page large permet de trier et d'agréger le CA côté navigateur.
  const list = useApi<Page<Account>>("/accounts", { kind: "client", q: q || undefined, sector: sector || undefined, ownerId: owner || undefined, sort: "name", page, pageSize: PAGE_SIZE });
  const rows = list.data?.items;

  const stats = useMemo(() => {
    const items = rows ?? [];
    const total = items.reduce((s, a) => s + a.lifetimeRevenue, 0);
    const sorted = [...items].sort((a, b) => b.lifetimeRevenue - a.lifetimeRevenue);
    const top5 = sorted.slice(0, 5).reduce((s, a) => s + a.lifetimeRevenue, 0);
    const active = items.filter((a) => a.lifetimeRevenue > 0).length;
    const bySector = new Map<string, number>();
    items.forEach((a) => bySector.set(a.sector ?? "Non renseigné", (bySector.get(a.sector ?? "Non renseigné") ?? 0) + a.lifetimeRevenue));
    const sectors = [...bySector.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const donut = sectors.slice(0, 5).map(([label, value]) => ({ label, value }));
    const rest = sectors.slice(5).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) donut.push({ label: "Autres secteurs", value: rest });
    return { total, top5Share: total ? top5 / total : 0, active, avg: active ? total / active : 0, top: sorted.slice(0, 10), donut, max: sorted[0]?.lifetimeRevenue ?? 0 };
  }, [rows]);

  const open = (accId: string) => navigate({ pathname: `/clients/${accId}`, search: location.search });
  const close = () => navigate({ pathname: "/clients", search: location.search });

  const columns: Column<Account>[] = [
    {
      key: "name",
      header: "Client",
      sortValue: (r) => r.name,
      render: (r) => (
        <div style={{ minWidth: 160 }}>
          <div className="cell-main">{r.name}</div>
          <div className="cell-sub">{[r.sector, r.city].filter(Boolean).join(" · ") || "—"}</div>
        </div>
      ),
    },
    {
      key: "revenue",
      header: "CA cumulé",
      align: "right",
      sortValue: (r) => r.lifetimeRevenue,
      render: (r) => (
        <div className="stack-sm" style={{ gap: 4, alignItems: "flex-end" }}>
          <span className="num strong">{money(r.lifetimeRevenue)}</span>
          <span className="crm-meter" style={{ width: 90 }}>
            <span style={{ width: `${stats.max ? (r.lifetimeRevenue / stats.max) * 100 : 0}%`, background: "var(--primary)" }} />
          </span>
        </div>
      ),
    },
    {
      key: "share",
      header: "Part du CA",
      align: "right",
      hideBelow: 900,
      sortValue: (r) => r.lifetimeRevenue,
      render: (r) => <span className="num small">{stats.total ? pct(r.lifetimeRevenue / stats.total, 1, true) : "—"}</span>,
    },
    {
      key: "contact",
      header: "Contact principal",
      hideBelow: 1000,
      render: (r) =>
        r.primaryContact ? (
          <div>
            <div className="small">{r.primaryContact.fullName}</div>
            <div className="cell-sub">{r.primaryContact.jobTitle ?? ""}</div>
          </div>
        ) : (
          <span className="faint small">Aucun</span>
        ),
    },
    { key: "owner", header: "Propriétaire", hideBelow: 1200, sortValue: (r) => team.name(r.ownerId), render: (r) => <OwnerChip name={team.name(r.ownerId)} /> },
    {
      key: "last",
      header: "Dernier contact",
      hideBelow: 800,
      className: "nowrap",
      sortValue: (r) => r.lastContactAt,
      render: (r) => <span className="small muted">{r.lastContactAt ? relative(r.lastContactAt) : "Jamais"}</span>,
    },
  ];

  const filtered = !!(q || sector || owner);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <PageHeader
        title="Clients"
        subtitle="Portefeuille des comptes ayant déjà acheté : chiffre d'affaires cumulé, devis et factures."
        actions={
          <>
            <ButtonLink to="/devis" icon={<FileText />}>Devis</ButtonLink>
            <ButtonLink to="/facturation" icon={<Receipt />}>Factures</ButtonLink>
            {canWrite && (
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Nouveau client
              </Button>
            )}
          </>
        }
      />

      <div className="grid-4">
        <Stat loading={!list.data} label="Clients" icon={<Users />} value={num(list.data?.total)} foot={`${stats.active} avec au moins une vente`} />
        <Stat loading={!list.data} label="CA cumulé" icon={<Banknote />} value={moneyShort(stats.total)} foot={filtered ? "sur la sélection" : "tout le portefeuille"} />
        <Stat loading={!list.data} label="CA moyen par client actif" icon={<Building2 />} value={moneyShort(stats.avg)} />
        <Stat
          loading={!list.data}
          label="Poids des 5 premiers"
          icon={<Crown />}
          value={pct(stats.top5Share, 0, true)}
          foot={stats.top5Share > 0.6 ? "portefeuille concentré" : "portefeuille diversifié"}
        />
      </div>

      <div className="grid-3">
        <Card className="span-2" title="Premiers clients" subtitle="Classement par chiffre d'affaires cumulé (cliquez pour ouvrir la fiche).">
          {!list.data ? (
            <Skeleton height={280} />
          ) : stats.top.some((a) => a.lifetimeRevenue > 0) ? (
            <BarChart
              horizontal
              showLegend={false}
              showValues
              data={stats.top.filter((a) => a.lifetimeRevenue > 0).map((a) => ({ label: a.name, values: { ca: a.lifetimeRevenue }, onClickId: a.id }))}
              series={[{ key: "ca", label: "CA cumulé" }]}
              valueFormat={(v) => moneyShort(v)}
              onBarClick={(d) => d.onClickId && open(d.onClickId)}
              ariaLabel="Premiers clients par chiffre d'affaires"
            />
          ) : (
            <p className="muted small">Aucune vente enregistrée pour ces clients.</p>
          )}
        </Card>
        <Card title="CA par secteur">
          {!list.data ? <Skeleton height={240} /> : stats.donut.length ? <DonutChart data={stats.donut} size={170} centerValue={moneyShort(stats.total, "")} centerLabel="Ar" valueFormat={(v) => money(v)} /> : <p className="muted small">Pas encore de chiffre d'affaires.</p>}
        </Card>
      </div>

      <ChurnRiskCard onOpen={open} />

      <div className="card" style={{ padding: 12 }}>
        <div className="toolbar">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Nom, ville, contact…" />
          <Select aria-label="Secteur" value={sector} onChange={(e) => { setSector(e.target.value); setPage(1); }} placeholder="Tous les secteurs" options={SECTORS} style={{ width: "auto" }} />
          {isManager && (
            <Select
              aria-label="Propriétaire"
              value={owner}
              onChange={(e) => { setOwner(e.target.value); setPage(1); }}
              placeholder="Tous les propriétaires"
              options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))}
              style={{ width: "auto" }}
            />
          )}
        </div>
      </div>

      <div className="card card-flush">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(r) => open(r.id)}
          selectedKey={id}
          initialSort={{ key: "revenue", dir: "desc" }}
          empty={
            <EmptyState icon={<Users />} title={filtered ? "Aucun client ne correspond" : "Aucun client pour l'instant"}>
              {filtered ? "Modifiez la recherche ou les filtres." : "Un prospect devient client dès sa première vente confirmée."}
            </EmptyState>
          }
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>

      <AccountDrawer accountId={id} onClose={close} onOpenAccount={open} />
      {creating && <AccountForm open kind="client" onClose={() => setCreating(false)} onSaved={(a) => open(a.id)} />}
    </div>
  );
}