import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, CalendarClock, Copy, Pause, PauseCircle, Pencil, Play, PlayCircle, StopCircle, UserPlus } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  Chips,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  KeyValues,
  Modal,
  Skeleton,
  StatusBadge,
  confirm,
  type Column,
} from "../../components/ui";
import { dateShort, dateTime, num, pct, plural, relative } from "../../lib/format";
import { CONDITIONS, SequenceBuilder, WEEKDAYS, channelIcon, type Sequence } from "./SequenceBuilder";
import { AccountMultiPicker, Kpi, channelLabel } from "./shared";

type Enrollment = {
  id: string;
  accountId: string;
  accountName: string;
  contactId: string;
  currentStep: number;
  status: string;
  stopReason: string | null;
  nextRunAt: string | null;
  awaitingValidationMessageId: string | null;
};
type Excluded = { contactId: string; name?: string; reason: string };
type Simulation = {
  calendar: Record<string, number>;
  plan: { contactId: string; name: string; steps: { order: number; channel: string; at: string }[] }[];
  excluded: Excluded[];
  assumption: string;
  providerDailyLimit: number;
};

export const seqStatus = (s: Sequence) => (s.archived ? "Archivée" : s.active ? "Active" : "En pause");

export function SequenceDrawer({ id, onClose, onDuplicated }: { id: string; onClose: () => void; onDuplicated: (id: string) => void }) {
  const { canWrite } = useAuth();
  const q = useApi<Sequence>(`/sequences/${id}`);
  const s = q.data;
  const [editing, setEditing] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const inv = ["/sequences"];
  const activate = useApiMutation<Sequence, void>("post", `/sequences/${id}/activate`, { invalidate: inv, success: "Séquence activée" });
  const pause = useApiMutation<Sequence, void>("post", `/sequences/${id}/pause`, { invalidate: inv, success: "Séquence mise en pause" });
  const duplicate = useApiMutation<Sequence, void>("post", `/sequences/${id}/duplicate`, {
    invalidate: inv,
    success: "Séquence dupliquée (en pause)",
    onSuccess: (c) => onDuplicated(c.id),
  });
  const archive = useApiMutation<{ message: string }, void>("post", `/sequences/${id}/archive`, { invalidate: inv, success: "Séquence archivée", onSuccess: onClose });

  const doActivate = async () => {
    const ai = s?.steps.some((st) => st.useAi);
    const ok = await confirm({
      title: "Activer la séquence ?",
      confirmLabel: "J'ai relu les modèles, activer",
      message: (
        <div className="stack-sm">
          <p>En activant, vous validez les modèles des étapes : les e-mails rédigés à partir d'un modèle partiront automatiquement dans la fenêtre d'envoi, si leur qualité le permet.</p>
          {ai && <p>Les étapes rédigées par l'IA créeront un message « à valider » pour chaque prospect : rien ne part sans votre validation.</p>}
          <p>Garde-fous appliqués à chaque envoi : désinscription, liste d'exclusion, base légale, plafond quotidien, 3 messages maximum par contact sur 14 jours.</p>
        </div>
      ),
    });
    if (ok) activate.mutate();
  };
  const doArchive = async () => {
    if (await confirm({ title: "Archiver cette séquence ?", danger: true, confirmLabel: "Archiver", message: "Elle est désactivée et n'apparaîtra plus dans la liste principale." }))
      archive.mutate();
  };

  let cumul = 0;
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={s?.name ?? "Séquence"}
      subtitle={
        s && (
          <span className="row-wrap">
            <StatusBadge status={seqStatus(s)} tone={s.archived ? "default" : s.active ? "success" : "warning"} />
            <span>
              {plural(s.steps.length, "étape")} · ton {s.tone} · créée {relative(s.createdAt)}
            </span>
          </span>
        )
      }
      footer={
        canWrite && s && !s.archived ? (
          <>
            <Button variant="ghost" icon={<Archive />} onClick={doArchive} loading={archive.isPending}>
              Archiver
            </Button>
            <Button icon={<Copy />} onClick={() => duplicate.mutate()} loading={duplicate.isPending}>
              Dupliquer
            </Button>
            <Button icon={<Pencil />} onClick={() => setEditing(true)}>
              Modifier
            </Button>
            {s.active ? (
              <Button icon={<Pause />} onClick={() => pause.mutate()} loading={pause.isPending}>
                Mettre en pause
              </Button>
            ) : (
              <Button variant="primary" icon={<Play />} onClick={doActivate} loading={activate.isPending}>
                Activer
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {q.error && !s ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !s ? (
        <div className="stack">
          <Skeleton height={80} />
          <Skeleton height={240} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <FormError error={activate.error} />
          {s.stats && (
            <div>
              <div className="ox-kpis">
                <Kpi label="Inscrits" value={num(s.stats.enrolled)} />
                <Kpi label="Envoyés" value={num(s.stats.sent)} />
                <Kpi label="Réponses" value={num(s.stats.replies)} />
                <Kpi label="Taux de réponse" value={pct(s.stats.replyRate)} />
                <Kpi label="Rendez-vous" value={num(s.stats.meetings)} />
                <Kpi label="Ouverts" value={num(s.stats.opened)} title={s.stats.note} />
                <Kpi label="Désinscriptions" value={num(s.stats.unsubscribed)} />
                <Kpi label="Rebonds" value={num(s.stats.bounced)} />
              </div>
              <p className="muted xs" style={{ marginTop: 6 }}>
                {s.stats.note}
              </p>
            </div>
          )}

          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card title="Étapes">
              <div className="timeline">
                {s.steps.map((st) => {
                  cumul += st.delayDays;
                  return (
                    <div key={st.id ?? st.order} className="timeline-item">
                      <div className="row-wrap" style={{ gap: 6 }}>
                        {channelIcon(st.channel)}
                        <span className="strong small">
                          J+{cumul} · {channelLabel(st.channel)}
                        </span>
                        {st.condition !== "toujours" && <Badge tone="outline">{CONDITIONS.find((c) => c.value === st.condition)?.label}</Badge>}
                        {st.useAi && <Badge tone="primary">IA + validation</Badge>}
                      </div>
                      {st.subjectTemplate && <div className="small strong" style={{ marginTop: 4 }}>{st.subjectTemplate}</div>}
                      {st.bodyTemplate && <div className="small muted ox-clamp">{st.bodyTemplate}</div>}
                    </div>
                  );
                })}
              </div>
            </Card>
            <Card title="Réglages">
              <KeyValues
                items={[
                  ["Jours d'envoi", s.sendDays.map((d) => WEEKDAYS[d - 1]).join(", ")],
                  ["Fenêtre", `${s.sendFrom} – ${s.sendTo} (${s.timezone})`],
                  ["Plafond quotidien", `${num(s.dailyCap)} e-mails`],
                  ["Arrêt à la réponse", s.stopOnReply ? "Oui" : "Non"],
                  ["Expérience A/B", s.experimentId ? <Link to={`/sequences/${s.experimentId}?onglet=experiences`}>Voir l'expérience</Link> : "Aucune"],
                ]}
              />
            </Card>
          </div>

          <Enrollments sequence={s} onEnroll={canWrite && !s.archived ? () => setEnrolling(true) : undefined} />
        </div>
      )}
      {editing && s && <SequenceBuilder initial={s} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {enrolling && s && <EnrollModal sequence={s} onClose={() => setEnrolling(false)} />}
    </Drawer>
  );
}

/* ================================================================== inscriptions */
const ENR_STATUSES = [
  { value: "", label: "Toutes" },
  { value: "active", label: "Actives" },
  { value: "paused", label: "En pause" },
  { value: "stopped", label: "Arrêtées" },
  { value: "completed", label: "Terminées" },
];

function Enrollments({ sequence, onEnroll }: { sequence: Sequence; onEnroll?: () => void }) {
  const { canWrite } = useAuth();
  const [status, setStatus] = useState("");
  const q = useApi<Enrollment[]>(`/sequences/${sequence.id}/enrollments`, { status: status || undefined });
  const act = useApiMutation<{ id: string; status: string }, { id: string; action: "pause" | "resume" | "stop" }>(
    "post",
    (v) => `/sequences/enrollments/${v.id}/${v.action}`,
    { invalidate: ["/sequences"], success: (_r, v) => ({ pause: "Inscription mise en pause", resume: "Inscription reprise", stop: "Inscription arrêtée" })[v.action] },
  );
  const stop = async (e: Enrollment) => {
    if (await confirm({ title: `Arrêter la séquence pour ${e.accountName} ?`, danger: true, confirmLabel: "Arrêter", message: "Aucune étape suivante ne sera exécutée." }))
      act.mutate({ id: e.id, action: "stop" });
  };
  const cols: Column<Enrollment>[] = [
    { key: "account", header: "Compte", render: (e) => <Link to={`/prospects/${e.accountId}`} className="cell-main">{e.accountName}</Link> },
    { key: "step", header: "Étape", render: (e) => <span className="num">{Math.min(e.currentStep + 1, sequence.steps.length)} / {sequence.steps.length}</span> },
    {
      key: "status",
      header: "Statut",
      render: (e) => (
        <div>
          <StatusBadge status={e.status} />
          {e.stopReason && <div className="muted xs">{e.stopReason}</div>}
        </div>
      ),
    },
    {
      key: "next",
      header: "Prochaine étape",
      hideBelow: 800,
      render: (e) =>
        e.awaitingValidationMessageId ? (
          <Link to={`/messages/${e.awaitingValidationMessageId}`} className="small">
            Message à valider
          </Link>
        ) : e.nextRunAt ? (
          <span className="small" title={dateTime(e.nextRunAt)}>
            {relative(e.nextRunAt)}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (e) =>
        canWrite &&
        (e.status === "active" || e.status === "paused") && (
          <span className="row" style={{ justifyContent: "flex-end", gap: 2 }} onClick={(ev) => ev.stopPropagation()}>
            {e.status === "active" ? (
              <IconButton size="sm" label="Mettre en pause" icon={<PauseCircle />} onClick={() => act.mutate({ id: e.id, action: "pause" })} />
            ) : (
              <IconButton size="sm" label="Reprendre" icon={<PlayCircle />} onClick={() => act.mutate({ id: e.id, action: "resume" })} />
            )}
            <IconButton size="sm" label="Arrêter" icon={<StopCircle />} onClick={() => stop(e)} />
          </span>
        ),
    },
  ];
  return (
    <Card
      title="Prospects inscrits"
      flush
      actions={
        onEnroll && (
          <Button size="sm" variant="primary" icon={<UserPlus />} onClick={onEnroll}>
            Inscrire des prospects
          </Button>
        )
      }
    >
      <div style={{ padding: "10px 16px" }}>
        <Chips value={status} onChange={setStatus} options={ENR_STATUSES} />
      </div>
      <DataTable
        columns={cols}
        rows={q.data}
        rowKey={(e) => e.id}
        loading={q.isFetching}
        error={q.error}
        onRetry={() => q.refetch()}
        compact
        empty={
          <EmptyState icon={<UserPlus />} title="Aucun prospect inscrit">
            Inscrivez des prospects : chacun est vérifié (désinscription, base légale, client existant, autre séquence en cours…).
          </EmptyState>
        }
      />
      <FormError error={act.error} />
    </Card>
  );
}

/* ================================================================== inscription et simulation */
function EnrollModal({ sequence, onClose }: { sequence: Sequence; onClose: () => void }) {
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const simulate = useApiMutation<Simulation, { body: { accountIds: string[] } }>("post", `/sequences/${sequence.id}/simulate`);
  const enroll = useApiMutation<{ enrolled: number; excluded: Excluded[] }, { body: { accountIds: string[] } }>("post", `/sequences/${sequence.id}/enroll`, {
    invalidate: ["/sequences"],
    success: (r) => `${plural(r.enrolled, "prospect inscrit", "prospects inscrits")}`,
  });
  const ids = [...selected.keys()];
  const sim = simulate.data;
  const calendar = useMemo(() => Object.entries(sim?.calendar ?? {}).map(([d, n]) => ({ label: dateShort(d), values: { n } })), [sim]);
  const result = enroll.data;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={`Inscrire des prospects dans « ${sequence.name} »`}
      subtitle="Le contact principal de chaque compte est inscrit. Simulez d'abord pour voir le calendrier et les exclusions."
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>
            Fermer
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Annuler</Button>
            <Button icon={<CalendarClock />} disabled={!ids.length} loading={simulate.isPending} onClick={() => simulate.mutate({ body: { accountIds: ids } })}>
              Simuler
            </Button>
            <Button variant="primary" icon={<UserPlus />} disabled={!ids.length} loading={enroll.isPending} onClick={() => enroll.mutate({ body: { accountIds: ids } })}>
              Inscrire {ids.length ? ids.length : ""}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="stack">
          <Callout tone={result.enrolled ? "success" : "warning"} title={`${plural(result.enrolled, "prospect inscrit", "prospects inscrits")}`}>
            {sequence.active ? "La première étape sera exécutée dans la prochaine fenêtre d'envoi." : "La séquence est en pause : activez-la pour démarrer les envois."}
          </Callout>
          <ExcludedList items={result.excluded} />
        </div>
      ) : (
        <div className="stack">
          {!sequence.active && <Callout tone="info">La séquence est en pause : les prospects seront inscrits mais rien ne partira avant l'activation.</Callout>}
          <AccountMultiPicker selected={selected} onChange={setSelected} max={200} />
          <FormError error={simulate.error ?? enroll.error} />
          {sim && (
            <Card title="Simulation" subtitle={sim.assumption} className="animate-in">
              <div className="stack">
                <div className="row-wrap small">
                  <Badge tone="success">{plural(sim.plan.length, "prospect planifié", "prospects planifiés")}</Badge>
                  {sim.excluded.length > 0 && <Badge tone="warning">{plural(sim.excluded.length, "exclusion")}</Badge>}
                  <span className="muted">Limite quotidienne du fournisseur : {num(sim.providerDailyLimit)} e-mails.</span>
                </div>
                {calendar.length > 0 && (
                  <BarChart
                    data={calendar}
                    series={[{ key: "n", label: "Actions prévues" }]}
                    showLegend={false}
                    valueFormat={(v) => num(v)}
                    height={200}
                    ariaLabel="Actions prévues par jour"
                  />
                )}
                {sim.plan.length > 0 && (
                  <details className="ox-details">
                    <summary>Calendrier par prospect ({sim.plan.length})</summary>
                    <div className="stack-sm">
                      {sim.plan.slice(0, 30).map((p) => (
                        <div key={p.contactId} className="small">
                          <b>{p.name}</b> :{" "}
                          {p.steps.map((st) => `${channelLabel(st.channel)} ${dateTime(st.at)}`).join(" → ")}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                <ExcludedList items={sim.excluded} />
              </div>
            </Card>
          )}
        </div>
      )}
    </Modal>
  );
}

function ExcludedList({ items }: { items: Excluded[] }) {
  if (!items.length) return null;
  const byReason = items.reduce<Record<string, Excluded[]>>((acc, e) => ((acc[e.reason] ??= []).push(e), acc), {});
  return (
    <Callout tone="warning" title={`${plural(items.length, "contact exclu", "contacts exclus")} par les garde-fous`}>
      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
        {Object.entries(byReason).map(([reason, list]) => (
          <li key={reason}>
            <b>{reason}</b> : {list.map((e) => e.name ?? "contact").join(", ")}
          </li>
        ))}
      </ul>
    </Callout>
  );
}
