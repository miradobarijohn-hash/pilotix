import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Bookmark, Copy, Filter, GitMerge, Plus, RefreshCw, Tag, Upload, UserCog, Workflow, X } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  ButtonLink,
  Chips,
  DataTable,
  Dropdown,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Pagination,
  ScoreRing,
  SearchInput,
  Select,
  SkeletonRows,
  StatusBadge,
  TierBadge,
  confirm,
  type Column,
  type Sort,
} from "../../components/ui";
import { num, plural, relative } from "../../lib/format";
import { AccountDrawer } from "./AccountDrawer";
import { AccountForm } from "./AccountForm";
import { NlSearch } from "./NlSearch";
import { ACCOUNT_STAGES, CONSENT_FILTERS, Meter, OwnerChip, SECTORS, TIERS, useDebounced, useTeam, type Account } from "./shared";
import "./crm.css";

const FILTER_KEYS = ["q", "tier", "stage", "sector", "city", "ownerId", "segmentId", "hasSignal", "consent", "minQuality", "minEmployees", "maxEmployees", "sort"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
const ADVANCED: FilterKey[] = ["stage", "sector", "city", "ownerId", "segmentId", "hasSignal", "consent", "minQuality"];
const PAGE_SIZE = 25;

/** Correspondance entre colonnes du tableau et tris acceptés par l'API. */
const SORT_FIELDS: Record<string, string> = { name: "name", score: "score", quality: "dataQuality", lastContact: "lastContactAt", updated: "updatedAt" };
const SORT_OPTIONS = [
  { value: "-score", label: "Score décroissant" },
  { value: "score", label: "Score croissant" },
  { value: "-updatedAt", label: "Modifiés récemment" },
  { value: "-createdAt", label: "Créés récemment" },
  { value: "name", label: "Nom (A → Z)" },
  { value: "-dataQuality", label: "Qualité des données" },
  { value: "-budget", label: "Budget estimé" },
  { value: "lastContactAt", label: "Contact le plus ancien" },
];

type SavedView = { id: string; module: string; name: string; filters: Record<string, string> };
type SegmentsResponse = { segments: { id: string; name: string; size: number }[] };
type Duplicate = { aId: string; bId: string; aName: string; bName: string; similarity: number; reasons: string[] };

export default function ProspectsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { canWrite, isManager } = useAuth();
  const team = useTeam();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [showMore, setShowMore] = useState(() => ADVANCED.some((k) => params.get(k)));

  const get = (k: FilterKey) => params.get(k) ?? "";
  const setFilter = (k: FilterKey, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const [search, setSearch] = useState(get("q"));
  const dq = useDebounced(search, 350);
  useEffect(() => {
    if (dq !== get("q")) setFilter("q", dq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);
  // Changement externe de la recherche (vue enregistrée, lien) : on resynchronise le champ.
  const qParam = params.get("q") ?? "";
  useEffect(() => {
    if (qParam !== dq) setSearch(qParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qParam]);

  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ""]).filter(([, v]) => v)), [params]);
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [filterKey]);

  const sortParam = get("sort") || "-score";
  const list = useApi<Page<Account>>("/accounts", { kind: "prospect", ...filters, sort: sortParam, page, pageSize: PAGE_SIZE });
  const segments = useApi<SegmentsResponse>("/segments", undefined, { staleTime: 60_000 });
  const views = useApi<SavedView[]>("/saved-views", { module: "prospects" });

  const saveView = useApiMutation<SavedView, { module: string; name: string; filters: Record<string, string> }>("post", "/saved-views", {
    invalidate: ["/saved-views"],
    success: (v) => `Vue « ${v.name} » enregistrée.`,
  });
  const delView = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/saved-views/${v.id}`, { invalidate: ["/saved-views"], success: "Vue supprimée." });
  const bulk = useApiMutation<{ updated: number }, { ids: string[]; action: string; value?: string | null }>("post", "/accounts/bulk", {
    invalidate: ["/accounts", "/dashboard"],
    success: (r, v) =>
      ({ stage: "Étape modifiée", tag: "Étiquette ajoutée", untag: "Étiquette retirée", owner: "Propriétaire modifié", rescore: "Score recalculé" } as Record<string, string>)[v.action] + ` pour ${plural(r.updated, "fiche")}.`,
    onSuccess: () => setSelected(new Set()),
  });

  const open = (accId: string) => navigate({ pathname: `/prospects/${accId}`, search: location.search });
  const close = () => navigate({ pathname: "/prospects", search: location.search });

  const sort: Sort = useMemo(() => {
    const desc = sortParam.startsWith("-");
    const field = sortParam.replace(/^-/, "");
    const key = Object.entries(SORT_FIELDS).find(([, f]) => f === field)?.[0];
    return key ? { key, dir: desc ? "desc" : "asc" } : null;
  }, [sortParam]);
  const onSort = (s: Sort) => setFilter("sort", s ? `${s.dir === "desc" ? "-" : ""}${SORT_FIELDS[s.key]}` : "");

  const rows = list.data?.items;
  const allChecked = !!rows?.length && rows.every((r) => selected.has(r.id));
  const toggle = (rid: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(rid)) n.delete(rid);
      else n.add(rid);
      return n;
    });

  const columns: Column<Account>[] = [
    ...(canWrite
      ? [
          {
            key: "select",
            header: (
              <input
                type="checkbox"
                className="crm-check"
                aria-label="Tout sélectionner"
                checked={allChecked}
                onChange={() => setSelected(allChecked ? new Set() : new Set(rows?.map((r) => r.id)))}
                onClick={(e) => e.stopPropagation()}
              />
            ),
            width: 36,
            render: (r: Account) => (
              <input type="checkbox" className="crm-check" aria-label={`Sélectionner ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} />
            ),
          } satisfies Column<Account>,
        ]
      : []),
    {
      key: "name",
      header: "Prospect",
      render: (r) => (
        <div style={{ minWidth: 160 }}>
          <div className="cell-main">{r.name}</div>
          <div className="cell-sub">{[r.sector, r.city].filter(Boolean).join(" · ") || "—"}</div>
        </div>
      ),
    },
    {
      key: "score",
      header: "Score",
      render: (r) => (
        <span className="row" style={{ gap: 8 }}>
          <ScoreRing value={r.scoreValue} />
          <TierBadge tier={r.scoreTier} />
        </span>
      ),
    },
    { key: "stage", header: "Étape", render: (r) => <StatusBadge status={r.stage} /> },
    {
      key: "contact",
      header: "Contact principal",
      hideBelow: 1000,
      render: (r) =>
        r.primaryContact ? (
          <div style={{ minWidth: 0 }}>
            <div className="small truncate">{r.primaryContact.fullName}</div>
            <div className="cell-sub truncate">{r.primaryContact.jobTitle ?? r.primaryContact.email ?? ""}</div>
          </div>
        ) : (
          <span className="faint small">Aucun</span>
        ),
    },
    {
      key: "quality",
      header: "Qualité",
      hideBelow: 800,
      className: "nowrap",
      render: (r) => (
        <span className="row" style={{ gap: 6 }}>
          <Meter value={r.dataQuality} />
          <span className="num xs">{r.dataQuality} %</span>
        </span>
      ),
    },
    { key: "owner", header: "Propriétaire", hideBelow: 1200, render: (r) => <OwnerChip name={team.name(r.ownerId)} /> },
    { key: "lastContact", header: "Dernier contact", hideBelow: 900, className: "nowrap", render: (r) => <span className="small muted">{r.lastContactAt ? relative(r.lastContactAt) : "Jamais"}</span> },
  ];

  const activeAdvanced = ADVANCED.filter((k) => params.get(k)).length;
  const hasFilters = Object.keys(filters).some((k) => k !== "sort");
  const segmentName = segments.data?.segments.find((s) => s.id === get("segmentId"))?.name;
  const ids = [...selected];


  return (
    <div className="stack" style={{ gap: 16 }}>
      <PageHeader
        title="Prospects"
        subtitle={list.data ? `${plural(list.data.total, "prospect")} ${hasFilters ? "correspondant aux filtres" : "dans votre portefeuille"}, triés côté serveur.` : "Chargement…"}
        actions={
          canWrite && (
            <>
              <Button icon={<Copy />} onClick={() => setDupOpen(true)}>
                Doublons
              </Button>
              <ButtonLink to="/prospects/import" icon={<Upload />}>
                Importer
              </ButtonLink>
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Nouveau prospect
              </Button>
            </>
          )
        }
      />

      {(views.data?.length ?? 0) > 0 || hasFilters ? (
        <div className="crm-views">
          <Bookmark size={15} className="faint" aria-hidden />
          {views.data?.map((v) => {
            const active = JSON.stringify(Object.fromEntries(Object.entries(v.filters).filter(([, x]) => x))) === filterKey;
            return (
              <span key={v.id} className="chip crm-view-chip" aria-pressed={active}>
                <button type="button" className="crm-link" style={{ color: "inherit" }} onClick={() => setParams(new URLSearchParams(v.filters), { replace: true })}>
                  {v.name}
                </button>
                <button
                  type="button"
                  className="x"
                  aria-label={`Supprimer la vue ${v.name}`}
                  onClick={async () => (await confirm({ title: `Supprimer la vue « ${v.name} » ?`, confirmLabel: "Supprimer", danger: true })) && delView.mutate({ id: v.id })}
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
          {hasFilters && (
            <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => setViewOpen(true)}>
              Enregistrer cette vue
            </Button>
          )}
        </div>
      ) : null}

      <div className="card" style={{ padding: 12 }}>
        <div className="stack-sm">
          <NlSearch params={params} setParams={(p) => setParams(p, { replace: true })} />
          <div className="toolbar">
            <SearchInput value={search} onChange={setSearch} placeholder="Nom, ville, besoin, contact…" />
            <Chips
              value={get("tier") as string}
              onChange={(v) => setFilter("tier", v)}
              options={[{ value: "", label: "Tous" }, ...TIERS]}
            />
            <div className="grow" />
            <Select aria-label="Tri" value={sortParam} onChange={(e) => setFilter("sort", e.target.value === "-score" ? "" : e.target.value)} options={SORT_OPTIONS} style={{ width: "auto" }} />
            <Button size="sm" variant={showMore ? "soft" : "ghost"} icon={<Filter />} onClick={() => setShowMore((s) => !s)} aria-expanded={showMore}>
              Filtres{activeAdvanced ? ` (${activeAdvanced})` : ""}
            </Button>
            {hasFilters && (
              <Button
                size="sm"
                variant="ghost"
                icon={<X />}
                onClick={() => {
                  setSearch("");
                  setParams(new URLSearchParams(), { replace: true });
                }}
              >
                Réinitialiser
              </Button>
            )}
          </div>
          {showMore && (
            <div className="crm-filters animate-fade">
              <Select aria-label="Étape" value={get("stage")} onChange={(e) => setFilter("stage", e.target.value)} placeholder="Toutes les étapes" options={[...ACCOUNT_STAGES]} />
              <Select aria-label="Secteur" value={get("sector")} onChange={(e) => setFilter("sector", e.target.value)} placeholder="Tous les secteurs" options={SECTORS} />
              <CityFilter value={get("city")} onChange={(v) => setFilter("city", v)} />
              {isManager && (
                <Select
                  aria-label="Propriétaire"
                  value={get("ownerId")}
                  onChange={(e) => setFilter("ownerId", e.target.value)}
                  placeholder="Tous les propriétaires"
                  options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))}
                />
              )}
              <Select
                aria-label="Segment"
                value={get("segmentId")}
                onChange={(e) => setFilter("segmentId", e.target.value)}
                placeholder="Tous les segments"
                options={(segments.data?.segments ?? []).map((s) => ({ value: s.id, label: `${s.name} (${s.size})` }))}
              />
              <Select
                aria-label="Signaux d'achat"
                value={get("hasSignal")}
                onChange={(e) => setFilter("hasSignal", e.target.value)}
                placeholder="Signaux : indifférent"
                options={[
                  { value: "true", label: "Avec signal d'achat" },
                  { value: "false", label: "Sans signal" },
                ]}
              />
              <Select aria-label="Consentement" value={get("consent")} onChange={(e) => setFilter("consent", e.target.value)} placeholder="Consentement : tous" options={CONSENT_FILTERS} />
              <Select
                aria-label="Qualité minimale"
                value={get("minQuality")}
                onChange={(e) => setFilter("minQuality", e.target.value)}
                placeholder="Qualité : toutes"
                options={[50, 70, 90].map((v) => ({ value: String(v), label: `Qualité ≥ ${v} %` }))}
              />
            </div>
          )}
          {get("segmentId") && (
            <div className="row-wrap">
              <Badge tone="primary">Segment : {segmentName ?? "…"}</Badge>
            </div>
          )}
        </div>
      </div>

      {selected.size > 0 && canWrite && (
        <div className="crm-bulkbar animate-in" role="region" aria-label="Actions groupées">
          <b className="small">{plural(selected.size, "fiche sélectionnée", "fiches sélectionnées")}</b>
          <div className="grow" />
          <Dropdown trigger={(p) => <Button size="sm" icon={<Workflow />} {...p}>Étape</Button>}>
            {(c) =>
              ACCOUNT_STAGES.map((s) => (
                <button key={s} className="menu-item" onClick={() => { c(); bulk.mutate({ ids, action: "stage", value: s }); }}>
                  {s}
                </button>
              ))
            }
          </Dropdown>
          <Button size="sm" icon={<Tag />} onClick={() => setTagOpen(true)}>
            Étiquette
          </Button>
          {isManager && (
            <Dropdown trigger={(p) => <Button size="sm" icon={<UserCog />} {...p}>Attribuer</Button>}>
              {(c) =>
                team.sellers.map((u) => (
                  <button key={u.id} className="menu-item" onClick={() => { c(); bulk.mutate({ ids, action: "owner", value: u.id }); }}>
                    {u.fullName}
                  </button>
                ))
              }
            </Dropdown>
          )}
          <Button size="sm" icon={<RefreshCw />} loading={bulk.isPending && bulk.variables?.action === "rescore"} onClick={() => bulk.mutate({ ids, action: "rescore" })}>
            Recalculer le score
          </Button>
          <Button size="sm" variant="ghost" icon={<X />} onClick={() => setSelected(new Set())}>
            Annuler
          </Button>
        </div>
      )}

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
          sort={sort}
          onSortChange={onSort}
          empty={
            <EmptyState
              icon={<Filter />}
              title={hasFilters ? "Aucun prospect ne correspond" : "Aucun prospect"}
              action={
                hasFilters ? (
                  <Button size="sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Effacer les filtres</Button>
                ) : (
                  canWrite && <ButtonLink to="/prospects/import" variant="primary" size="sm" icon={<Upload />}>Importer un fichier</ButtonLink>
                )
              }
            >
              {hasFilters ? "Élargissez les critères ou effacez les filtres." : "Importez un fichier CSV ou créez une fiche à la main."}
            </EmptyState>
          }
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>

      <AccountDrawer accountId={id} onClose={close} onOpenAccount={open} />
      {creating && <AccountForm open kind="prospect" onClose={() => setCreating(false)} onSaved={(a) => open(a.id)} />}
      {dupOpen && <DuplicatesModal onClose={() => setDupOpen(false)} onOpen={(x) => { setDupOpen(false); open(x); }} />}
      {viewOpen && (
        <NameModal
          title="Enregistrer la vue"
          label="Nom de la vue"
          placeholder="Ex. Chauds à Antananarivo"
          loading={saveView.isPending}
          onClose={() => setViewOpen(false)}
          onSubmit={(name) => saveView.mutate({ module: "prospects", name, filters: filters as Record<string, string> }, { onSuccess: () => setViewOpen(false) })}
        />
      )}
      {tagOpen && (
        <TagModal
          count={selected.size}
          loading={bulk.isPending}
          onClose={() => setTagOpen(false)}
          onSubmit={(tag, remove) => bulk.mutate({ ids, action: remove ? "untag" : "tag", value: tag }, { onSuccess: () => setTagOpen(false) })}
        />
      )}
    </div>
  );
}

/** Ville : saisie libre validée après un court délai. */
function CityFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  const d = useDebounced(v, 400);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    if (d !== value) onChange(d.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  return <Input aria-label="Ville" placeholder="Ville exacte" value={v} onChange={(e) => setV(e.target.value)} />;
}

function NameModal({ title, label, placeholder, loading, onClose, onSubmit }: { title: string; label: string; placeholder?: string; loading: boolean; onClose: () => void; onSubmit: (v: string) => void }) {
  const [v, setV] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      subtitle="Les filtres et le tri actuels sont mémorisés ; la vue n'est visible que par vous."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-name-form" disabled={!v.trim()} loading={loading}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="crm-name-form" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}>
        <Input label={label} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} maxLength={120} autoFocus />
      </form>
    </Modal>
  );
}

function TagModal({ count, loading, onClose, onSubmit }: { count: number; loading: boolean; onClose: () => void; onSubmit: (tag: string, remove: boolean) => void }) {
  const [tag, setTag] = useState("");
  const [remove, setRemove] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title="Étiqueter la sélection"
      subtitle={`${plural(count, "fiche")} concernée${count > 1 ? "s" : ""}.`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" disabled={!tag.trim()} loading={loading} onClick={() => onSubmit(tag.trim(), remove)}>
            {remove ? "Retirer l'étiquette" : "Ajouter l'étiquette"}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Input label="Étiquette" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Ex. salon-2026" autoFocus />
        <label className="check">
          <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
          <span>Retirer cette étiquette au lieu de l'ajouter</span>
        </label>
      </div>
    </Modal>
  );
}

function DuplicatesModal({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const q = useApi<Duplicate[]>("/accounts/duplicates");
  const [done, setDone] = useState<Set<string>>(new Set());
  const merge = useApiMutation<Account, { keepId: string; mergeId: string }>("post", "/accounts/merge", {
    invalidate: ["/accounts", "/dashboard"],
    success: (a) => `Fiches fusionnées dans « ${a.name} ».`,
  });
  const doMerge = async (d: Duplicate, keepA: boolean) => {
    const keep = keepA ? d.aName : d.bName;
    const other = keepA ? d.bName : d.aName;
    const ok = await confirm({
      title: `Fusionner dans « ${keep} » ?`,
      message: `Les contacts, messages, tâches, signaux et opportunités de « ${other} » sont rattachés à « ${keep} », puis « ${other} » est supprimée. Cette action est irréversible.`,
      confirmLabel: "Fusionner",
      danger: true,
    });
    if (!ok) return;
    merge.mutate(
      { keepId: keepA ? d.aId : d.bId, mergeId: keepA ? d.bId : d.aId },
      { onSuccess: () => setDone((s) => new Set(s).add(`${d.aId}-${d.bId}`)) },
    );
  };
  const items = (q.data ?? []).filter((d) => !done.has(`${d.aId}-${d.bId}`));
  return (
    <Modal open onClose={onClose} size="lg" title="Doublons probables" subtitle="Rapprochement par similarité de nom, domaine et e-mail de contact. Choisissez la fiche à conserver.">
      {q.isLoading ? (
        <SkeletonRows rows={5} cols={3} />
      ) : !items.length ? (
        <EmptyState icon={<GitMerge />} title="Aucun doublon détecté">Votre base est propre.</EmptyState>
      ) : (
        <div className="crm-list">
          {items.slice(0, 60).map((d) => (
            <div key={`${d.aId}-${d.bId}`} className="crm-list-item" style={{ flexWrap: "wrap" }}>
              <div className="grow" style={{ minWidth: 220 }}>
                <div className="row-wrap small">
                  <button className="crm-link strong" onClick={() => onOpen(d.aId)}>{d.aName}</button>
                  <span className="faint">≈</span>
                  <button className="crm-link strong" onClick={() => onOpen(d.bId)}>{d.bName}</button>
                </div>
                <div className="row-wrap" style={{ gap: 4, marginTop: 4 }}>
                  <Badge tone={d.similarity >= 0.95 ? "danger" : "warning"}>{num(d.similarity * 100)} %</Badge>
                  {d.reasons.map((r) => (
                    <span key={r} className="xs muted">{r}</span>
                  ))}
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <Button size="sm" onClick={() => doMerge(d, true)} disabled={merge.isPending} title={`Conserver ${d.aName}`}>
                  Garder la 1re
                </Button>
                <Button size="sm" onClick={() => doMerge(d, false)} disabled={merge.isPending} title={`Conserver ${d.bName}`}>
                  Garder la 2de
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
