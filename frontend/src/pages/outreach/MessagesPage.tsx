import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { AlertOctagon, CheckCircle2, ClipboardCheck, Layers, List, Mail, PenLine, Sparkles } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Card,
  Chips,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  ScoreRing,
  Select,
  SkeletonRows,
  StatusBadge,
  Tabs,
  useTabParam,
  type Column,
} from "../../components/ui";
import { IMAGES } from "../../lib/images";
import { num, relative } from "../../lib/format";
import { BatchPanel, Composer } from "./Composer";
import { MessageDrawer } from "./MessageDrawer";
import { MESSAGE_STATUSES, MethodBadge, cap, channelLabel, type OutreachMessage } from "./shared";

const PAGE_SIZE = 20;

export default function MessagesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { canWrite } = useAuth();
  const [tab, setTab] = useTabParam("messages");
  const queue = useApi<OutreachMessage[]>(canWrite ? "/messages/review-queue" : null);

  const open = (mid: string) => navigate({ pathname: `/messages/${mid}`, search: location.search });
  const close = () => navigate({ pathname: "/messages", search: location.search });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Messages"
        subtitle="Messages de prospection rédigés avec l'IA : sources citées, score de qualité, validation humaine obligatoire avant tout envoi."
        actions={
          canWrite && (
            <Button variant="gradient" icon={<Sparkles />} onClick={() => setTab("rediger")}>
              Rédiger un message
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "messages", label: "Tous les messages", icon: <List size={15} /> },
          { key: "validation", label: "File de validation", icon: <ClipboardCheck size={15} />, count: queue.data?.length, hidden: !canWrite },
          { key: "rediger", label: "Rédiger", icon: <PenLine size={15} />, hidden: !canWrite },
          { key: "lot", label: "Génération en lot", icon: <Layers size={15} />, hidden: !canWrite },
        ]}
      />
      {tab === "messages" && <MessageList onOpen={open} selected={id} />}
      {tab === "validation" && canWrite && <ReviewQueue query={queue} onOpen={open} />}
      {tab === "rediger" && canWrite && <Composer />}
      {tab === "lot" && canWrite && <BatchPanel onOpenQueue={() => setTab("validation")} />}
      {id && <MessageDrawer key={id} id={id} onClose={close} />}
    </div>
  );
}

/* ================================================================== liste */
function useStatusCounts() {
  const counts: Record<string, number | undefined> = {};
  // Liste de statuts constante : le nombre d'appels de hooks ne varie jamais.
  for (const s of MESSAGE_STATUSES) counts[s] = useApi<Page<OutreachMessage>>("/messages", { status: s, pageSize: 1 }).data?.total;
  return counts;
}

function MessageList({ onOpen, selected }: { onOpen: (id: string) => void; selected?: string }) {
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [page, setPage] = useState(1);
  const counts = useStatusCounts();
  const q = useApi<Page<OutreachMessage>>("/messages", { status: status || undefined, channel: channel || undefined, page, pageSize: PAGE_SIZE });
  const total = Object.values(counts).reduce<number>((a, b) => a + (b ?? 0), 0);

  const cols: Column<OutreachMessage>[] = [
    {
      key: "account",
      header: "Compte et objet",
      render: (m) => (
        <div style={{ minWidth: 0, maxWidth: 420 }}>
          <div className="cell-main truncate">{m.accountName ?? "—"}</div>
          <div className="cell-sub truncate">{m.subject ?? m.body.slice(0, 90)}</div>
        </div>
      ),
    },
    { key: "status", header: "Statut", render: (m) => <StatusBadge status={m.status} /> },
    {
      key: "quality",
      header: "Qualité",
      sortValue: (m) => m.quality?.globalScore ?? -1,
      render: (m) =>
        m.quality?.globalScore !== undefined ? (
          <span className="row" style={{ gap: 6 }}>
            <ScoreRing value={m.quality.globalScore} size={30} />
            {(m.quality.blocking?.length ?? 0) > 0 && (
              <span title="Alerte bloquante">
                <AlertOctagon size={15} color="var(--danger)" />
              </span>
            )}
          </span>
        ) : (
          <span className="muted xs">—</span>
        ),
    },
    { key: "method", header: "Rédaction", hideBelow: 1100, render: (m) => <MethodBadge method={m.generationMethod} simulation={m.simulation} /> },
    {
      key: "channel",
      header: "Canal",
      hideBelow: 900,
      render: (m) => (
        <span className="row" style={{ gap: 6 }}>
          {channelLabel(m.channel)}
          {m.variant && <Badge tone="accent">{m.variant}</Badge>}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      className: "nowrap",
      sortValue: (m) => m.sentAt ?? m.createdAt,
      render: (m) => <span title={m.sentAt ? "Envoyé" : "Créé"}>{relative(m.sentAt ?? m.createdAt)}</span>,
    },
  ];

  return (
    <Card flush>
      <div className="stack-sm" style={{ padding: "14px 16px" }}>
        <div className="spread" style={{ flexWrap: "wrap" }}>
          <Chips
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[{ value: "", label: "Tous", count: total || undefined }, ...MESSAGE_STATUSES.map((s) => ({ value: s, label: cap(s), count: counts[s] }))]}
          />
          <Select
            aria-label="Canal"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value);
              setPage(1);
            }}
            style={{ width: 160 }}
          >
            <option value="">Tous les canaux</option>
            <option value="email">E-mail</option>
            <option value="linkedin">LinkedIn</option>
          </Select>
        </div>
      </div>
      <DataTable
        columns={cols}
        rows={q.data?.items}
        rowKey={(m) => m.id}
        loading={q.isFetching}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(m) => onOpen(m.id)}
        selectedKey={selected}
        empty={
          <EmptyState icon={<Mail />} title="Aucun message">
            {status ? `Aucun message « ${status} » pour le moment.` : "Rédigez un premier message depuis l'onglet « Rédiger »."}
          </EmptyState>
        }
      />
      {q.data && q.data.total > 0 && (
        <div style={{ padding: "0 16px 12px" }}>
          <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />
        </div>
      )}
    </Card>
  );
}

/* ================================================================== file de validation */
function ReviewQueue({
  query,
  onOpen,
}: {
  query: { data: OutreachMessage[] | undefined; isLoading: boolean; error: import("../../api/client").ApiError | null; refetch: () => unknown };
  onOpen: (id: string) => void;
}) {
  const [filter, setFilter] = useState<"" | "ok" | "ko">("");
  const validate = useApiMutation<OutreachMessage, { id: string }>("post", (v) => `/messages/${v.id}/validate`, {
    invalidate: ["/messages", "/dashboard"],
    success: (r) => `Message pour ${r.accountName ?? "ce compte"} validé`,
  });
  if (query.isLoading) return <SkeletonRows rows={5} cols={4} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const all = query.data ?? [];
  const ok = all.filter((m) => m.quality?.sendable);
  const rows = filter === "ok" ? ok : filter === "ko" ? all.filter((m) => !m.quality?.sendable) : all;

  return (
    <div className="stack">
      <div className="spread" style={{ flexWrap: "wrap" }}>
        <Chips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "", label: "Tous", count: all.length },
            { value: "ok", label: "Conformes", count: ok.length },
            { value: "ko", label: "À corriger", count: all.length - ok.length },
          ]}
        />
        <span className="muted small">Brouillons et messages à valider, les meilleurs scores d'abord. Lisez chaque message avant de le valider.</span>
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState image={IMAGES.outreach} title="Rien à relire">
            Les messages générés (unitaires, en lot ou par les séquences) apparaîtront ici en attente de votre validation.
          </EmptyState>
        </Card>
      ) : (
        <div className="stack-sm">
          {rows.map((m, i) => {
            const blocking = m.quality?.blocking?.length ?? 0;
            const warnings = (m.quality?.flags?.length ?? 0) - blocking;
            return (
              <div key={m.id} className="card animate-in" style={{ padding: "12px 14px", animationDelay: `${Math.min(i, 10) * 30}ms` }}>
                <div className="row" style={{ alignItems: "flex-start", gap: 14 }}>
                  <ScoreRing value={m.quality?.globalScore ?? null} size={42} />
                  <div className="grow">
                    <div className="spread" style={{ flexWrap: "wrap", gap: 6 }}>
                      <div className="strong truncate">{m.accountName ?? "Compte"}</div>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <StatusBadge status={m.status} />
                        {blocking > 0 && (
                          <Badge tone="danger" icon={<AlertOctagon />}>
                            {num(blocking)} bloquante{blocking > 1 ? "s" : ""}
                          </Badge>
                        )}
                        {warnings > 0 && <Badge tone="warning">{num(warnings)} avertissement{warnings > 1 ? "s" : ""}</Badge>}
                        {m.sequenceEnrollmentId && <Badge tone="info">Séquence</Badge>}
                        <MethodBadge method={m.generationMethod} simulation={m.simulation} />
                      </div>
                    </div>
                    {m.subject && <div className="small strong" style={{ marginTop: 4 }}>{m.subject}</div>}
                    <div className="small muted ox-clamp" style={{ marginTop: 2 }}>
                      {m.body}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
                  <Button size="sm" variant="ghost" onClick={() => onOpen(m.id)}>
                    Relire et modifier
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<CheckCircle2 />}
                    disabled={!m.quality?.sendable}
                    title={!m.quality?.sendable ? "Qualité insuffisante ou alerte bloquante : ouvrez le message pour le corriger." : undefined}
                    loading={validate.isPending && validate.variables?.id === m.id}
                    onClick={() => validate.mutate({ id: m.id })}
                  >
                    Valider
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
