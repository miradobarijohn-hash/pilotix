import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Boxes, Pencil, Play } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { ApiError, Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart, LineChart, ScatterPlot } from "../../components/charts";
import { Badge, Button, Callout, Card, Checkbox, EmptyState, ErrorState, FormError, IconButton, Input, Modal, Select, Skeleton, Stat, confirm } from "../../components/ui";
import { date, num, pct } from "../../lib/format";
import type { Account, Segment } from "./shared";

type Run = {
  id: string;
  k: number;
  features: string[];
  silhouette: number;
  elbow: { k: number; inertia: number }[];
  points: { x: number; y: number; segment: number; accountId: string }[];
  createdAt: string;
};
type SegmentsResponse = { run: Run | null; segments: Segment[]; howToRead?: string };
type Feature = { key: string; label: string };

const silhouetteLabel = (s: number) => (s >= 0.5 ? "séparation nette" : s >= 0.25 ? "séparation correcte" : s >= 0.1 ? "segments qui se recouvrent en partie" : "séparation faible");

export function SegmentsTab() {
  const navigate = useNavigate();
  const { canWrite, isManager } = useAuth();
  const q = useApi<SegmentsResponse>("/segments");
  const features = useApi<Feature[]>("/segments/features", undefined, { staleTime: Infinity });
  const names = useApi<Page<Pick<Account, "id" | "name">>>("/accounts", { kind: "prospect", pageSize: 200, sort: "name" });
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [k, setK] = useState("");
  const [rename, setRename] = useState<Segment | null>(null);

  const run = q.data?.run ?? null;
  const segments = q.data?.segments ?? [];
  useEffect(() => {
    if (!chosen && features.data) setChosen(run?.features ?? features.data.map((f) => f.key));
  }, [features.data, run, chosen]);

  const compute = useApiMutation<SegmentsResponse, { features: string[]; k: number | null }>("post", "/segments/run", {
    invalidate: ["/segments", "/accounts", "/dashboard"],
    success: (r) => `${r.segments.length} segments calculés (silhouette ${num(r.run?.silhouette ?? 0, 2)}).`,
    silentError: true,
  });

  const nameOf = useMemo(() => new Map((names.data?.items ?? []).map((a) => [a.id, a.name])), [names.data]);
  const segByLabel = useMemo(() => new Map(segments.map((s) => [s.label, s])), [segments]);
  const points = useMemo(
    () => (run?.points ?? []).map((p) => ({ x: p.x, y: p.y, group: p.segment, id: p.accountId, label: nameOf.get(p.accountId) ?? "Prospect" })),
    [run, nameOf],
  );

  const launch = async () => {
    if (!chosen?.length) return;
    const ok = await confirm({
      title: "Recalculer les segments ?",
      message: "Les segments actuels sont remplacés et chaque prospect est rattaché à son nouveau segment. Les noms personnalisés seront perdus.",
      confirmLabel: "Lancer le calcul",
    });
    if (ok) compute.mutate({ features: chosen, k: k ? Number(k) : null });
  };

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={420} />;

  return (
    <div className="stack">
      {isManager && (
        <Card title="Calculer les segments" subtitle="Regroupement k-means des prospects selon les caractéristiques choisies (valeurs standardisées).">
          <div className="stack">
            <div className="row-wrap" style={{ gap: 14 }}>
              {(features.data ?? []).map((f) => (
                <Checkbox
                  key={f.key}
                  label={f.label}
                  checked={!!chosen?.includes(f.key)}
                  onChange={(e) => setChosen((c) => (e.target.checked ? [...(c ?? []), f.key] : (c ?? []).filter((x) => x !== f.key)))}
                />
              ))}
            </div>
            <div className="row-wrap">
              <Select
                aria-label="Nombre de segments"
                value={k}
                onChange={(e) => setK(e.target.value)}
                options={[{ value: "", label: "Nombre de segments : automatique" }, ...[3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `${n} segments` }))]}
                style={{ width: "auto", maxWidth: "100%" }}
                title="Automatique : le nombre de segments qui donne la meilleure silhouette"
              />
              <Button variant="primary" icon={<Play />} loading={compute.isPending} disabled={!chosen || chosen.length < 2} onClick={launch}>
                Lancer le calcul
              </Button>
              {chosen && chosen.length < 2 && <span className="xs text-danger">Choisissez au moins deux caractéristiques.</span>}
            </div>
            <FormError error={compute.error as ApiError | null} />
          </div>
        </Card>
      )}

      {!run ? (
        <EmptyState icon={<Boxes />} title="Aucune segmentation">
          {isManager ? "Lancez un premier calcul pour regrouper vos prospects en segments homogènes." : "Le Responsable n'a pas encore calculé de segments."}
        </EmptyState>
      ) : (
        <>
          <div className="grid-4">
            <Stat label="Segments" value={num(run.k)} foot={`${num(run.points.length)} prospects classés`} />
            <Stat label="Silhouette" value={num(run.silhouette, 2)} foot={silhouetteLabel(run.silhouette)} />
            <Stat label="Meilleur taux de réponse" value={segments.length ? pct(Math.max(...segments.map((s) => s.responseRate)), 1, true) : "—"} />
            <Stat label="Calculé le" value={<span style={{ fontSize: "1.1rem" }}>{date(run.createdAt)}</span>} foot={`${run.features.length} caractéristiques`} />
          </div>

          <div className="grid-3">
            <Card className="span-2" title="Carte des prospects" subtitle={q.data.howToRead ?? "Projection en deux dimensions (ACP)."}>
              <ScatterPlot
                points={points}
                height={340}
                xLabel="Composante 1"
                yLabel="Composante 2"
                groupLabel={(g) => segByLabel.get(Number(g))?.name ?? `Segment ${g}`}
                onPointClick={(p) => p.id && navigate(`/prospects/${p.id}`)}
              />
            </Card>
            <Card title="Méthode du coude" subtitle="Inertie intra-segment selon le nombre de segments : le « coude » indique un bon compromis.">
              <LineChart
                height={240}
                showLegend={false}
                series={[{ key: "inertia", label: "Inertie", values: run.elbow.map((e) => ({ x: e.k, y: e.inertia })), area: true }]}
                xFormat={(v) => `k=${v}`}
                yFormat={(v) => num(v)}
                xLabel="Nombre de segments"
              />
              <p className="muted xs" style={{ marginTop: 6 }}>Segmentation retenue : k = {run.k}.</p>
            </Card>
          </div>

          <Card title="Taux de réponse par segment" subtitle="Part des prospects contactés qui ont répondu (hors absences).">
            <BarChart
              horizontal
              showLegend={false}
              showValues
              data={segments.map((s) => ({ label: s.name.length > 40 ? `${s.name.slice(0, 39)}…` : s.name, values: { r: s.responseRate * 100 }, onClickId: s.id }))}
              series={[{ key: "r", label: "Taux de réponse" }]}
              valueFormat={(v) => `${num(v, 1)} %`}
              onBarClick={(d) => d.onClickId && navigate(`/prospects?segmentId=${d.onClickId}`)}
            />
          </Card>

          <div className="grid-auto">
            {segments.map((s, i) => (
              <div key={s.id} className="card animate-in stack-sm" style={{ padding: 16, animationDelay: `${i * 40}ms` }}>
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <span className="strong small">{s.name}</span>
                  {canWrite && <IconButton size="sm" label="Renommer" icon={<Pencil />} onClick={() => setRename(s)} />}
                </div>
                <div className="row-wrap" style={{ gap: 6 }}>
                  <Badge>{num(s.size)} prospects</Badge>
                  <Badge tone="primary">réponse {pct(s.responseRate, 1, true)}</Badge>
                </div>
                <div className="crm-tags">
                  {s.topTraits.map((t) => (
                    <span key={t} className="xs muted">· {t}</span>
                  ))}
                </div>
                {s.recommendedMessage && <Callout tone="ai">{s.recommendedMessage}</Callout>}
                <Link to={`/prospects?segmentId=${s.id}`} className="small row" style={{ gap: 4 }}>
                  Voir les prospects <ArrowRight size={13} />
                </Link>
              </div>
            ))}
          </div>
        </>
      )}
      {rename && <RenameModal s={rename} onClose={() => setRename(null)} />}
    </div>
  );
}

function RenameModal({ s, onClose }: { s: Segment; onClose: () => void }) {
  const [name, setName] = useState(s.name);
  const m = useApiMutation<{ id: string; name: string }, { name: string }>("patch", `/segments/${s.id}`, {
    invalidate: ["/segments", "/dashboard"],
    success: "Segment renommé.",
    silentError: true,
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Renommer le segment"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-seg-form" loading={m.isPending} disabled={name.trim().length < 2}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="crm-seg-form" className="stack" onSubmit={(e) => { e.preventDefault(); m.mutate({ name: name.trim() }); }}>
        <FormError error={m.error as ApiError | null} />
        <Input label="Nom" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus hint={s.description} />
      </form>
    </Modal>
  );
}
