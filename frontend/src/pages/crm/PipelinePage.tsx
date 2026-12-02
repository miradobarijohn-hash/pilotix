import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlarmClock,
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  Columns3,
  FileText,
  Handshake,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Scale,
  ThumbsDown,
  Trash2,
  TrendingUp,
  Trophy,
  Wallet,
} from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { ApiError, Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  Drawer,
  Dropdown,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  Input,
  KeyValues,
  Modal,
  PageHeader,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  SkeletonRows,
  Stat,
  StatusBadge,
  confirm,
  toast,
  useTabParam,
  type Column,
} from "../../components/ui";
import { cx, date, dateShort, initials, money, moneyShort, num, relative } from "../../lib/format";
import { TaskForm } from "./TaskForm";
import { AccountPicker, CLOSED_STAGES, LOST_REASONS, OFFER_TYPES, OPEN_STAGES, useDebounced, useTeam, type Account, type Opportunity, type Task } from "./shared";
import "./crm.css";

type Column_ = { stage: string; count: number; total: number; weighted: number; items: Opportunity[] };
type Board = { columns: Column_[]; summary: { openValue: number; weightedValue: number; negotiation: number; stale: number; dueSoon: number } };
type MoveVars = { id: string; name: string; body: { stage: string; lostReason?: string | null } };

const DEFAULT_PROBABILITY: Record<string, number> = { Découverte: 10, Qualification: 30, Proposition: 55, Négociation: 75, Gagnée: 100, Perdue: 0 };
const lostLabel = (v: string | null) => LOST_REASONS.find((r) => r.value === v)?.label ?? v ?? "";
const isOverdue = (o: Opportunity) => !!o.dueDate && !o.closedAt && o.dueDate < new Date().toISOString().slice(0, 10);
const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 0);

export default function PipelinePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { canWrite, isManager } = useAuth();
  const team = useTeam();
  const [view, setView] = useTabParam("kanban", "vue");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const [owner, setOwner] = useState("");
  const [includeClosed, setIncludeClosed] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, string>>({});
  const [lost, setLost] = useState<Opportunity | null>(null);
  const [form, setForm] = useState<{ opp?: Opportunity | null; account?: { id: string; name: string } | null } | null>(null);

  const board = useApi<Board>("/opportunities", { q: q || undefined, ownerId: owner || undefined, includeClosed: includeClosed || undefined });

  // Lien « Nouvelle opportunité » depuis une fiche client : /pipeline?compte=<id>
  const prefill = params.get("compte");
  const prefillAcc = useApi<Account>(prefill ? `/accounts/${prefill}` : null);
  useEffect(() => {
    if (prefill && prefillAcc.data && canWrite) {
      setForm({ account: { id: prefillAcc.data.id, name: prefillAcc.data.name } });
      const next = new URLSearchParams(params);
      next.delete("compte");
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, prefillAcc.data]);

  const move = useApiMutation<Opportunity & { suggestion?: string }, MoveVars>("post", (v) => `/opportunities/${v.id}/move`, {
    invalidate: ["/opportunities", "/dashboard"],
    success: (r, v) => (v.body.stage === "Gagnée" ? `« ${v.name} » est gagnée !` : v.body.stage === "Perdue" ? `« ${v.name} » est classée perdue.` : `« ${v.name} » passe en ${r.stage}.`),
    onSuccess: (r) => r.suggestion && toast.info("Étape suivante", r.suggestion),
    onError: (_, v) => setPending((p) => ({ ...p, [v.id]: "" })),
  });

  // Les déplacements s'affichent tout de suite ; la liste rafraîchie fait foi ensuite.
  useEffect(() => {
    if (!board.isFetching) setPending({});
  }, [board.isFetching]);

  const doMove = (o: Opportunity, stage: string, lostReason?: string) => {
    setPending((p) => ({ ...p, [o.id]: stage }));
    move.mutate({ id: o.id, name: o.name, body: { stage, lostReason: lostReason ?? null } });
  };
  const requestMove = async (o: Opportunity, stage: string) => {
    if (o.stage === stage) return;
    if (stage === "Perdue") return setLost(o);
    if (stage === "Gagnée" && !(await confirm({ title: `Marquer « ${o.name} » comme gagnée ?`, message: `Montant : ${money(o.amount)}. L'opportunité sort du pipeline ouvert.`, confirmLabel: "Gagnée" }))) return;
    doMove(o, stage);
  };

  const all = useMemo(() => (board.data?.columns ?? []).flatMap((c) => c.items), [board.data]);
  const byId = useMemo(() => new Map(all.map((o) => [o.id, o])), [all]);
  const stageOf = (o: Opportunity) => pending[o.id] || o.stage;
  const stages: string[] = includeClosed ? [...OPEN_STAGES, ...CLOSED_STAGES] : [...OPEN_STAGES];
  const columns = stages.map((s) => {
    const items = all.filter((o) => stageOf(o) === s);
    return {
      stage: s,
      items,
      total: items.reduce((t, o) => t + o.amount, 0),
      weighted: items.reduce((t, o) => t + Math.round((o.amount * (pending[o.id] ? DEFAULT_PROBABILITY[s]! : o.probability)) / 100), 0),
    };
  });

  const onDrop = (e: DragEvent, stage: string) => {
    e.preventDefault();
    const oid = e.dataTransfer.getData("text/plain") || dragId;
    setOver(null);
    setDragId(null);
    const o = oid ? byId.get(oid) : undefined;
    if (o) requestMove(o, stage);
  };
  const dropProps = (stage: string) =>
    canWrite
      ? {
          onDragOver: (e: DragEvent) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (over !== stage) setOver(stage);
          },
          onDragLeave: (e: DragEvent) => {
            if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null);
          },
          onDrop: (e: DragEvent) => onDrop(e, stage),
        }
      : {};

  const openOpp = (oid: string) => navigate({ pathname: `/pipeline/${oid}`, search: location.search });
  const s = board.data?.summary;

  const listCols: Column<Opportunity>[] = [
    {
      key: "name",
      header: "Opportunité",
      sortValue: (o) => o.name,
      render: (o) => (
        <div>
          <div className="cell-main">{o.name}</div>
          <div className="cell-sub">{o.accountName}</div>
        </div>
      ),
    },
    { key: "stage", header: "Étape", sortValue: (o) => [...OPEN_STAGES, ...CLOSED_STAGES].indexOf(stageOf(o) as never), render: (o) => <StatusBadge status={stageOf(o)} /> },
    { key: "amount", header: "Montant", align: "right", sortValue: (o) => o.amount, render: (o) => money(o.amount) },
    { key: "proba", header: "Proba.", align: "right", hideBelow: 700, sortValue: (o) => o.probability, render: (o) => `${o.probability} %${o.mlWinProbability ? ` · IA ${o.mlWinProbability.probability} %` : ""}` },
    { key: "weighted", header: "Pondéré", align: "right", hideBelow: 900, sortValue: (o) => o.weightedAmount, render: (o) => money(o.weightedAmount) },
    {
      key: "due",
      header: "Échéance",
      className: "nowrap",
      sortValue: (o) => o.dueDate,
      render: (o) => (
        <span className="row" style={{ gap: 6 }}>
          {date(o.dueDate)}
          {isOverdue(o) ? <Badge tone="danger">dépassée</Badge> : o.dueSoon && <Badge tone="warning">bientôt</Badge>}
          {o.stale && <Badge tone="danger">immobile</Badge>}
        </span>
      ),
    },
    { key: "owner", header: "Propriétaire", hideBelow: 1100, sortValue: (o) => team.name(o.ownerId), render: (o) => <span className="small">{team.name(o.ownerId)}</span> },
  ];

  return (
    <div className="stack" style={{ gap: 16 }}>
      <PageHeader
        title="Pipeline"
        subtitle="Glissez une carte d'une colonne à l'autre pour changer d'étape. La probabilité suit l'étape ; le montant pondéré en découle."
        actions={
          <>
            <Segmented
              label="Affichage"
              value={view as "kanban" | "liste"}
              onChange={setView}
              options={[
                { value: "kanban", label: <span className="row" style={{ gap: 6 }}><Columns3 size={15} /> Colonnes</span> },
                { value: "liste", label: <span className="row" style={{ gap: 6 }}><List size={15} /> Liste</span> },
              ]}
            />
            {canWrite && (
              <Button variant="primary" icon={<Plus />} onClick={() => setForm({})}>
                Nouvelle opportunité
              </Button>
            )}
          </>
        }
      />

      <div className="grid-4">
        <Stat loading={!s} label="Pipeline ouvert" icon={<Wallet />} value={moneyShort(s?.openValue)} foot={`${num(all.filter((o) => (OPEN_STAGES as readonly string[]).includes(o.stage)).length)} opportunités`} />
        <Stat loading={!s} label="Montant pondéré" icon={<Scale />} value={moneyShort(s?.weightedValue)} foot="montant × probabilité" />
        <Stat loading={!s} label="En négociation" icon={<Handshake />} value={num(s?.negotiation)} />
        <Stat
          loading={!s}
          label="À surveiller"
          icon={<AlarmClock />}
          value={num((s?.stale ?? 0) + (s?.dueSoon ?? 0))}
          foot={s ? `${s.stale} sans mouvement depuis 14 j · ${s.dueSoon} échéance < 7 j` : undefined}
        />
      </div>

      <div className="toolbar">
        <SearchInput value={search} onChange={setSearch} placeholder="Rechercher une opportunité…" />
        {isManager && (
          <Select aria-label="Propriétaire" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Toute l'équipe" options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))} style={{ width: "auto" }} />
        )}
        <Checkbox label="Afficher les affaires gagnées et perdues" checked={includeClosed} onChange={(e) => setIncludeClosed(e.target.checked)} />
      </div>

      {board.error && !board.data ? (
        <ErrorState error={board.error} onRetry={() => board.refetch()} />
      ) : !board.data ? (
        <div className="kanban crm-kanban">
          {OPEN_STAGES.map((st) => (
            <div key={st} className="kanban-col">
              <div className="kanban-head strong">{st}</div>
              <div className="kanban-body">
                <Skeleton height={86} />
                <Skeleton height={86} />
              </div>
            </div>
          ))}
        </div>
      ) : view === "liste" ? (
        <div className="card card-flush">
          <DataTable
            columns={listCols}
            rows={all.map((o) => (pending[o.id] ? { ...o, stage: pending[o.id]! } : o))}
            rowKey={(o) => o.id}
            onRowClick={(o) => openOpp(o.id)}
            selectedKey={id}
            loading={board.isFetching}
            initialSort={{ key: "due", dir: "asc" }}
            empty={<EmptyState icon={<TrendingUp />} title="Aucune opportunité">Convertissez un prospect qualifié ou créez une opportunité.</EmptyState>}
          />
        </div>
      ) : (
        <>
          {canWrite && !includeClosed && (
            <div className={cx("crm-closed-zones", dragId && "dragging")}>
              <div className={cx("crm-dropzone won", over === "Gagnée" && "drop-target")} {...dropProps("Gagnée")}>
                <Trophy size={16} /> Déposer ici : gagnée
              </div>
              <div className={cx("crm-dropzone lost", over === "Perdue" && "drop-target")} {...dropProps("Perdue")}>
                <ThumbsDown size={16} /> Déposer ici : perdue
              </div>
            </div>
          )}
          <div className="kanban crm-kanban" style={{ gridAutoColumns: includeClosed ? "minmax(240px, 1fr)" : undefined }}>
            {columns.map((c) => (
              <section key={c.stage} className={cx("kanban-col", over === c.stage && "drop-target")} aria-label={`Étape ${c.stage}`} {...dropProps(c.stage)}>
                <header className="kanban-head">
                  <div className="spread">
                    <span className="strong">{c.stage}</span>
                    <Badge>{c.items.length}</Badge>
                  </div>
                  <div className="spread xs" style={{ marginTop: 4 }}>
                    <span className="num">{moneyShort(c.total)}</span>
                    <span className="muted num" title="Montant pondéré par la probabilité">pondéré {moneyShort(c.weighted)}</span>
                  </div>
                </header>
                <div className="kanban-body">
                  {c.items.length === 0 && <div className="muted xs" style={{ textAlign: "center", padding: "18px 0" }}>{canWrite ? "Déposez une carte ici" : "Aucune opportunité"}</div>}
                  {c.items.map((o, i) => (
                    <OppCard
                      key={o.id}
                      o={o}
                      stage={stageOf(o)}
                      index={i}
                      owner={team.name(o.ownerId)}
                      dragging={dragId === o.id}
                      canWrite={canWrite}
                      selected={id === o.id}
                      onOpen={() => openOpp(o.id)}
                      onMove={(st) => requestMove(o, st)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", o.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(o.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOver(null);
                      }}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      <OpportunityDrawer id={id} onClose={() => navigate({ pathname: "/pipeline", search: location.search })} onEdit={(o) => setForm({ opp: o })} onMove={requestMove} />
      {lost && (
        <LostModal
          o={lost}
          loading={move.isPending}
          onClose={() => setLost(null)}
          onSubmit={(reason) => {
            doMove(lost, "Perdue", reason);
            setLost(null);
          }}
        />
      )}
      {form && <OpportunityForm opp={form.opp} account={form.account} onClose={() => setForm(null)} onCreated={(o) => openOpp(o.id)} />}
    </div>
  );
}

function OppCard({
  o,
  stage,
  index,
  owner,
  dragging,
  canWrite,
  selected,
  onOpen,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  o: Opportunity;
  stage: string;
  index: number;
  owner: string;
  dragging: boolean;
  canWrite: boolean;
  selected: boolean;
  onOpen: () => void;
  onMove: (stage: string) => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const idle = daysSince(o.stageChangedAt);
  return (
    <article
      className={cx("kanban-card crm-kanban-card animate-in", dragging && "dragging")}
      style={{ animationDelay: `${Math.min(index * 30, 240)}ms`, outline: selected ? "2px solid var(--primary)" : undefined, cursor: canWrite ? "grab" : "pointer" }}
      draggable={canWrite}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      tabIndex={0}
      aria-label={`${o.name}, ${o.accountName ?? ""}, ${money(o.amount)}`}
    >
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <span className="strong small" style={{ lineHeight: 1.3 }}>{o.name}</span>
        {canWrite && (
          <span onClick={(e) => e.stopPropagation()}>
            <Dropdown trigger={(p) => <IconButton size="sm" label="Déplacer vers…" icon={<MoreHorizontal />} {...p} />} width={200}>
              {(close) => (
                <>
                  <div className="muted xs" style={{ padding: "4px 10px" }}>Déplacer vers</div>
                  {[...OPEN_STAGES, ...CLOSED_STAGES]
                    .filter((s) => s !== stage)
                    .map((s) => (
                      <button key={s} className="menu-item" onClick={() => { close(); onMove(s); }}>
                        {s === "Gagnée" ? <Trophy /> : s === "Perdue" ? <ThumbsDown /> : <ArrowRight />} {s}
                      </button>
                    ))}
                </>
              )}
            </Dropdown>
          </span>
        )}
      </div>
      <span className="muted xs truncate">{o.accountName}</span>
      <div className="spread">
        <b className="num">{moneyShort(o.amount)}</b>
        <span className="xs muted num" title={o.mlWinProbability ? `Saisie : ${o.probability} %. Estimation du modèle : ${o.mlWinProbability.probability} % (indicatif).` : undefined}>
          {o.probability} %{o.mlWinProbability ? ` · IA ${o.mlWinProbability.probability} %` : ""}
        </span>
      </div>
      <div className="row-wrap" style={{ gap: 4 }}>
        {o.dueDate && (
          <Badge tone={isOverdue(o) ? "danger" : o.dueSoon ? "warning" : "outline"} icon={<CalendarClock size={11} />}>
            {dateShort(o.dueDate)}
          </Badge>
        )}
        {o.stale && <Badge tone="danger" title="Aucun changement d'étape depuis 14 jours ou plus">{idle} j sans mouvement</Badge>}
        {o.lostReason && <Badge tone="danger">{lostLabel(o.lostReason)}</Badge>}
        <span className="grow" />
        <span className="avatar avatar-sm" title={owner} aria-label={`Propriétaire : ${owner}`}>{initials(owner)}</span>
      </div>
    </article>
  );
}

function LostModal({ o, loading, onClose, onSubmit }: { o: Opportunity; loading: boolean; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title={`Classer « ${o.name} » comme perdue`}
      subtitle="Le motif alimente l'analyse des pertes : choisissez celui qui a pesé le plus."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="danger" disabled={!reason} loading={loading} onClick={() => onSubmit(reason)}>
            Classer perdue
          </Button>
        </>
      }
    >
      <div className="stack-sm" role="radiogroup" aria-label="Motif de perte">
        {LOST_REASONS.map((r) => (
          <label key={r.value} className="check crm-box" style={{ padding: "10px 12px" }}>
            <input type="radio" name="lost" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
            <span>{r.label}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

/* ---------- Création / modification ---------- */
function OpportunityForm({
  opp,
  account,
  onClose,
  onCreated,
}: {
  opp?: Opportunity | null;
  account?: { id: string; name: string } | null;
  onClose: () => void;
  onCreated: (o: Opportunity) => void;
}) {
  const editing = !!opp;
  const { isManager } = useAuth();
  const team = useTeam();
  const [acc, setAcc] = useState<{ id: string; name: string } | null>(account ?? null);
  const [stage, setStage] = useState<string>("Découverte");
  const [accErr, setAccErr] = useState<string | null>(null);
  const inv = ["/opportunities", "/dashboard"];
  const create = useApiMutation<Opportunity, Record<string, unknown>>("post", "/opportunities", {
    invalidate: inv,
    success: (o) => `Opportunité « ${o.name} » créée.`,
    silentError: true,
    onSuccess: (o) => {
      onClose();
      onCreated(o);
    },
  });
  const update = useApiMutation<Opportunity, Record<string, unknown>>("patch", `/opportunities/${opp?.id}`, { invalidate: inv, success: "Opportunité mise à jour.", silentError: true, onSuccess: onClose });
  const m = editing ? update : create;
  const err = m.error as ApiError | null;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => {
      const v = String(f.get(k) ?? "").trim();
      return v === "" ? null : v;
    };
    const body: Record<string, unknown> = {
      name: s("name"),
      amount: Number(s("amount") ?? 0),
      probability: s("probability") !== null ? Number(s("probability")) : null,
      dueDate: s("dueDate"),
      offerType: s("offerType"),
      source: s("source"),
    };
    if (isManager && s("ownerId")) body.ownerId = s("ownerId");
    if (editing) {
      if (body.probability === null) delete body.probability;
      update.mutate({ ...body, version: opp!.version });
      return;
    }
    if (!acc) return setAccErr("Choisissez le compte concerné.");
    create.mutate({ ...body, accountId: acc.id, stage });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "Modifier l'opportunité" : "Nouvelle opportunité"}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-opp-form" loading={m.isPending}>
            {editing ? "Enregistrer" : "Créer"}
          </Button>
        </>
      }
    >
      <form id="crm-opp-form" className="stack" onSubmit={submit} noValidate>
        <FormError error={err} />
        {!editing && <AccountPicker value={acc} onChange={(v) => { setAcc(v); setAccErr(null); }} required error={accErr ?? err?.fieldError("accountId")} />}
        <Input name="name" label="Intitulé" required defaultValue={opp?.name ?? ""} placeholder="Ex. Renouvellement du parc informatique" error={err?.fieldError("name")} />
        <div className="form-grid">
          {!editing && <Select label="Étape" value={stage} onChange={(e) => setStage(e.target.value)} options={[...OPEN_STAGES]} />}
          <Input name="amount" label="Montant (Ar)" type="number" min={0} step={100000} defaultValue={opp?.amount ?? ""} error={err?.fieldError("amount")} />
          <Input
            name="probability"
            label="Probabilité (%)"
            type="number"
            min={0}
            max={100}
            defaultValue={opp?.probability ?? ""}
            placeholder={editing ? undefined : `${DEFAULT_PROBABILITY[stage]} (selon l'étape)`}
            error={err?.fieldError("probability")}
          />
          <Input name="dueDate" label="Décision prévue le" type="date" defaultValue={opp?.dueDate ?? ""} />
          <Select name="offerType" label="Type d'offre" placeholder="Non précisé" options={[...OFFER_TYPES]} defaultValue={opp?.offerType ?? ""} />
          <Input name="source" label="Source" defaultValue={opp?.source ?? ""} placeholder="Salon, recommandation…" />
          {isManager && (
            <Select name="ownerId" label="Propriétaire" placeholder="Celui du compte" options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))} defaultValue={opp?.ownerId ?? ""} />
          )}
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Fiche opportunité ---------- */
function OpportunityDrawer({ id, onClose, onEdit, onMove }: { id?: string; onClose: () => void; onEdit: (o: Opportunity) => void; onMove: (o: Opportunity, stage: string) => void }) {
  const { canWrite } = useAuth();
  const team = useTeam();
  const q = useApi<Opportunity>(id ? `/opportunities/${id}` : null);
  const o = q.data && q.data.id === id ? q.data : undefined;
  const acc = useApi<Account>(o ? `/accounts/${o.accountId}` : null);
  const tasks = useApi<Page<Task>>(o ? "/tasks" : null, { accountId: o?.accountId, view: "open", pageSize: 10 });
  const [planning, setPlanning] = useState(false);
  const del = useApiMutation<{ message: string }, void>("del", `/opportunities/${id}`, { invalidate: ["/opportunities", "/dashboard"], success: (r) => r.message, onSuccess: onClose });

  const closed = o && (CLOSED_STAGES as readonly string[]).includes(o.stage);
  const stageIdx = o ? (OPEN_STAGES as readonly string[]).indexOf(o.stage) : -1;
  const accountPath = acc.data ? `/${acc.data.kind === "client" ? "clients" : "prospects"}/${acc.data.id}` : null;

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      title={o?.name ?? (q.error ? "Opportunité indisponible" : "Chargement…")}
      subtitle={
        o && (
          <span className="row-wrap" style={{ gap: 6 }}>
            <StatusBadge status={o.stage} />
            {accountPath ? <Link to={accountPath}>{o.accountName}</Link> : <span>{o.accountName}</span>}
          </span>
        )
      }
      footer={
        o &&
        canWrite && (
          <div className="row-wrap" style={{ width: "100%", justifyContent: "space-between" }}>
            <Button
              variant="ghost"
              icon={<Trash2 />}
              style={{ color: "var(--danger)" }}
              loading={del.isPending}
              onClick={async () => (await confirm({ title: `Supprimer « ${o.name} » ?`, message: "L'opportunité disparaît du pipeline et des prévisions. Cette action est irréversible.", confirmLabel: "Supprimer", danger: true })) && del.mutate()}
            >
              Supprimer
            </Button>
            <div className="row-wrap">
              <Button icon={<Pencil />} onClick={() => onEdit(o)}>Modifier</Button>
              {o.stage === "Gagnée" && (
                <Link to="/devis" className="btn btn-primary"><FileText size={16} /> Créer le devis</Link>
              )}
            </div>
          </div>
        )
      }
    >
      {q.error && !o ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !o ? (
        <SkeletonRows rows={8} cols={2} />
      ) : (
        <div className="stack">
          <div className="grid-2">
            <div className="crm-box">
              <div className="muted xs">Montant</div>
              <div className="stat-value" style={{ marginTop: 2 }}>{money(o.amount)}</div>
            </div>
            <div className="crm-box">
              <div className="muted xs">Pondéré ({o.probability} %)</div>
              <div className="stat-value" style={{ marginTop: 2 }}>{money(o.weightedAmount)}</div>
            </div>
          </div>
          {o.mlWinProbability && (
            <div className="crm-box" style={{ marginTop: 8 }}>
              <div className="muted xs">Estimation du modèle (indicative)</div>
              <div className="stat-value" style={{ marginTop: 2 }}>
                {o.mlWinProbability.probability} %
                {o.mlWinProbability.ciLow !== null && o.mlWinProbability.ciHigh !== null && (
                  <span className="muted xs"> (intervalle {o.mlWinProbability.ciLow}–{o.mlWinProbability.ciHigh} %)</span>
                )}
              </div>
              <div className="muted xs">
                Probabilité de réponse positive estimée sur le compte (modèle {o.mlWinProbability.modelVersion}). Elle ne remplace pas votre probabilité saisie ({o.probability} %).
              </div>
            </div>
          )}

          <div className="stack-sm">
            <h4 className="crm-section-title">Étape</h4>
            <div className="crm-stepper">
              {OPEN_STAGES.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  aria-current={o.stage === s ? "step" : undefined}
                  className={cx(!closed && i < stageIdx && "passed")}
                  disabled={!canWrite || o.stage === s}
                  onClick={() => onMove(o, s)}
                >
                  {s}
                </button>
              ))}
            </div>
            {canWrite && (
              <div className="row-wrap">
                {o.stage !== "Gagnée" && (
                  <Button size="sm" variant="soft" icon={<Trophy />} onClick={() => onMove(o, "Gagnée")}>Gagnée</Button>
                )}
                {o.stage !== "Perdue" && (
                  <Button size="sm" variant="ghost" icon={<ThumbsDown />} onClick={() => onMove(o, "Perdue")}>Perdue</Button>
                )}
              </div>
            )}
            {o.stage === "Perdue" && o.lostReason && <Badge tone="danger">Motif : {lostLabel(o.lostReason)}</Badge>}
            {o.stale && <span className="small text-danger">Aucun changement d'étape depuis {daysSince(o.stageChangedAt)} jours : relancez ou requalifiez.</span>}
          </div>

          <KeyValues
            items={[
              ["Compte", accountPath ? <Link to={accountPath}>{o.accountName}</Link> : o.accountName],
              ["Décision prévue", o.dueDate ? <span>{date(o.dueDate)} {isOverdue(o) ? <Badge tone="danger">date dépassée</Badge> : o.dueSoon && <Badge tone="warning">dans moins de 7 jours</Badge>}</span> : "Non fixée"],
              ["Type d'offre", o.offerType],
              ["Source", o.source],
              ["Propriétaire", team.name(o.ownerId)],
              ["Dernier changement d'étape", o.stageChangedAt ? relative(o.stageChangedAt) : "—"],
              ["Créée le", date(o.createdAt)],
              ...(o.closedAt ? ([["Clôturée le", date(o.closedAt)]] as [string, string][]) : []),
            ]}
          />

          <div className="stack-sm">
            <div className="spread">
              <h4 className="crm-section-title" style={{ margin: 0 }}>Tâches ouvertes sur le compte</h4>
              {canWrite && <Button size="sm" variant="ghost" icon={<CalendarPlus />} onClick={() => setPlanning(true)}>Planifier</Button>}
            </div>
            {tasks.isLoading ? (
              <Skeleton height={50} />
            ) : !tasks.data?.items.length ? (
              <p className="muted small" style={{ margin: 0 }}>Aucune tâche ouverte : planifiez la prochaine action.</p>
            ) : (
              <div className="crm-list">
                {tasks.data.items.map((t) => (
                  <div key={t.id} className="crm-list-item">
                    <Badge tone={t.overdue ? "danger" : "outline"}>{t.type}</Badge>
                    <span className="small grow">{t.title}</span>
                    <span className={cx("xs nowrap", t.overdue ? "text-danger" : "muted")}>{t.dueAt ? relative(t.dueAt) : "sans date"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {planning && o && <TaskForm account={{ id: o.accountId, name: o.accountName ?? "Compte" }} onClose={() => setPlanning(false)} />}
    </Drawer>
  );
}