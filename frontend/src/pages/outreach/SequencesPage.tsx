import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { FileText, FlaskConical, ListOrdered, Plus, Workflow } from "lucide-react";
import { useApi } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, Segmented, StatusBadge, Tabs, useTabParam, type Column } from "../../components/ui";
import { IMAGES } from "../../lib/images";
import { num, pct, plural, relative } from "../../lib/format";
import { ExperimentCreate, ExperimentDrawer, ExperimentList, Templates } from "./Experiments";
import { SequenceBuilder, channelIcon, type Sequence } from "./SequenceBuilder";
import { SequenceDrawer, seqStatus } from "./SequenceDrawer";

export default function SequencesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { canWrite, isManager } = useAuth();
  const [tab, setTab] = useTabParam("sequences");
  const [creating, setCreating] = useState(false);
  const [creatingExp, setCreatingExp] = useState(false);

  const open = (sid: string, onglet = tab) =>
    navigate({ pathname: `/sequences/${sid}`, search: onglet === "sequences" ? "" : `?onglet=${onglet}` });
  const close = () => navigate({ pathname: "/sequences", search: location.search });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Séquences & tests A/B"
        subtitle="Relances multi-étapes avec garde-fous, et expériences pour savoir quel message fonctionne vraiment."
        actions={
          <>
            {tab === "experiences" && isManager && (
              <Button variant="primary" icon={<FlaskConical />} onClick={() => setCreatingExp(true)}>
                Nouvelle expérience
              </Button>
            )}
            {tab === "sequences" && canWrite && (
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Nouvelle séquence
              </Button>
            )}
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "sequences", label: "Séquences", icon: <Workflow size={15} /> },
          { key: "experiences", label: "Expériences A/B", icon: <FlaskConical size={15} /> },
          { key: "modeles", label: "Modèles de message", icon: <FileText size={15} /> },
        ]}
      />
      {tab === "sequences" && <SequenceList onOpen={(sid) => open(sid, "sequences")} selected={id} />}
      {tab === "experiences" && <ExperimentList onOpen={(eid) => open(eid, "experiences")} selected={id} />}
      {tab === "modeles" && <Templates />}

      {id && tab === "experiences" && <ExperimentDrawer key={id} id={id} onClose={close} />}
      {id && tab !== "experiences" && <SequenceDrawer key={id} id={id} onClose={close} onDuplicated={(sid) => open(sid, "sequences")} />}
      {creating && (
        <SequenceBuilder
          onClose={() => setCreating(false)}
          onSaved={(s) => {
            setCreating(false);
            open(s.id, "sequences");
          }}
        />
      )}
      {creatingExp && (
        <ExperimentCreate
          onClose={() => setCreatingExp(false)}
          onCreated={(eid) => {
            setCreatingExp(false);
            open(eid, "experiences");
          }}
        />
      )}
    </div>
  );
}

function SequenceList({ onOpen, selected }: { onOpen: (id: string) => void; selected?: string }) {
  const [archived, setArchived] = useState<"0" | "1">("0");
  const q = useApi<Sequence[]>("/sequences", { archived: archived === "1" });
  const cols: Column<Sequence>[] = [
    {
      key: "name",
      header: "Séquence",
      render: (s) => (
        <div style={{ minWidth: 0 }}>
          <div className="cell-main truncate">{s.name}</div>
          <div className="cell-sub row" style={{ gap: 4 }}>
            {s.steps.map((st, i) => (
              <span key={i} title={`Étape ${i + 1}`} className="row" style={{ gap: 2 }}>
                {channelIcon(st.channel)}
              </span>
            ))}
            <span>{plural(s.steps.length, "étape")}</span>
            {s.experimentId && <Badge tone="accent">A/B</Badge>}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Statut",
      sortValue: (s) => seqStatus(s),
      render: (s) => <StatusBadge status={seqStatus(s)} tone={s.archived ? "default" : s.active ? "success" : "warning"} />,
    },
    { key: "enrolled", header: "Inscrits", align: "right", sortValue: (s) => s.stats?.enrolled ?? 0, render: (s) => num(s.stats?.enrolled) },
    { key: "sent", header: "Envoyés", align: "right", hideBelow: 800, sortValue: (s) => s.stats?.sent ?? 0, render: (s) => num(s.stats?.sent) },
    { key: "reply", header: "Réponse", align: "right", sortValue: (s) => s.stats?.replyRate ?? 0, render: (s) => pct(s.stats?.replyRate) },
    { key: "meetings", header: "RDV", align: "right", hideBelow: 900, sortValue: (s) => s.stats?.meetings ?? 0, render: (s) => num(s.stats?.meetings) },
    { key: "created", header: "Créée", hideBelow: 1100, className: "nowrap", sortValue: (s) => s.createdAt, render: (s) => relative(s.createdAt) },
  ];
  return (
    <Card flush>
      <div className="spread" style={{ padding: "12px 16px", flexWrap: "wrap" }}>
        <Segmented
          label="Archivage"
          value={archived}
          onChange={setArchived}
          options={[
            { value: "0", label: "En cours" },
            { value: "1", label: "Archivées" },
          ]}
        />
        <span className="muted small row">
          <ListOrdered size={14} /> Les étapes rédigées par l'IA attendent toujours une validation humaine.
        </span>
      </div>
      <DataTable
        columns={cols}
        rows={q.data}
        rowKey={(s) => s.id}
        loading={q.isFetching}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(s) => onOpen(s.id)}
        selectedKey={selected}
        empty={
          <EmptyState image={archived === "0" ? IMAGES.outreach : undefined} icon={<Workflow />} title={archived === "1" ? "Aucune séquence archivée" : "Aucune séquence"}>
            {archived === "0" && "Créez une séquence : premier e-mail, relance si pas de réponse, puis appel ou message LinkedIn."}
          </EmptyState>
        }
      />
    </Card>
  );
}
