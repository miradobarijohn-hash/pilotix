import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, Download, Eye, Pencil, Plus, Save } from "lucide-react";
import { useApi, useApiMutation } from "../../../api/hooks";
import { useAuth } from "../../../auth/AuthProvider";
import { Badge, Button, Card, EmptyState, ErrorState, FormError, Input, Progress, Segmented, Select, Skeleton, Textarea, type Tone } from "../../../components/ui";
import { date } from "../../../lib/format";
import { Markdown } from "../../insights/common";
import { downloadMd } from "./Register";

type Question = { key: string; question: string };
type Assessment = { id: string; title: string; answers: Record<string, string>; riskLevel: Risk; updatedAt: string };
type Risk = "faible" | "modéré" | "élevé" | "à évaluer";
const RISKS: Risk[] = ["à évaluer", "faible", "modéré", "élevé"];
const RISK_TONE: Record<Risk, Tone> = { "à évaluer": "outline", faible: "success", modéré: "warning", élevé: "danger" };

export function ImpactTab() {
  const { isManager } = useAuth();
  const questions = useApi<Question[]>("/compliance/impact/questions");
  const list = useApi<Assessment[]>("/compliance/impact");
  const [selected, setSelected] = useState<string | "new" | null>(null);

  useEffect(() => {
    if (selected !== null || !list.data) return;
    if (list.data.length) setSelected(list.data[0]!.id);
    else if (isManager) setSelected("new");
  }, [list.data, selected, isManager]);

  if (questions.error) return <ErrorState error={questions.error} onRetry={() => questions.refetch()} />;
  if (list.error) return <ErrorState error={list.error} onRetry={() => list.refetch()} />;
  if (!questions.data || !list.data) return <Skeleton height={360} />;
  const current = selected === "new" ? null : (list.data.find((a) => a.id === selected) ?? null);
  if (list.data.length === 0 && !isManager)
    return (
      <Card>
        <EmptyState icon={<ClipboardCheck />} title="Aucune évaluation d'impact">
          Le Responsable documente ici, en 11 questions guidées, les risques de la prospection assistée par IA pour les personnes concernées.
        </EmptyState>
      </Card>
    );

  return (
    <div className="grid-3" style={{ alignItems: "start" }}>
      <Card
        title="Évaluations d'impact"
        subtitle="Analyse des risques d'un traitement pour les personnes concernées (prospection, scoring, IA)."
        actions={isManager && <Button size="sm" variant="soft" icon={<Plus size={14} />} onClick={() => setSelected("new")}>Nouvelle</Button>}
      >
        {list.data.length === 0 && selected !== "new" ? (
          <EmptyState icon={<ClipboardCheck />} title="Aucune évaluation" action={isManager ? <Button variant="primary" size="sm" onClick={() => setSelected("new")}>Commencer</Button> : undefined}>
            {isManager ? "Répondez aux 11 questions guidées pour documenter les risques." : "Aucune évaluation n'a encore été rédigée."}
          </EmptyState>
        ) : (
          <div className="stack-sm">
            {list.data.map((a) => {
              const done = questions.data!.filter((q) => a.answers[q.key]?.trim()).length;
              return (
                <button
                  key={a.id}
                  type="button"
                  className="card card-interactive"
                  style={{ padding: "10px 12px", textAlign: "left", font: "inherit", color: "inherit", borderColor: a.id === selected ? "var(--primary)" : undefined }}
                  onClick={() => setSelected(a.id)}
                >
                  <div className="spread small">
                    <b className="truncate">{a.title}</b>
                    <Badge tone={RISK_TONE[a.riskLevel]}>{a.riskLevel}</Badge>
                  </div>
                  <div className="xs muted" style={{ margin: "4px 0" }}>
                    {done}/{questions.data!.length} réponses · mise à jour le {date(a.updatedAt)}
                  </div>
                  <Progress value={done} max={questions.data!.length} label="Avancement" />
                </button>
              );
            })}
          </div>
        )}
      </Card>
      <div className="span-2">
        {(current || selected === "new") && (
          <AssessmentEditor
            key={current?.id ?? "new"}
            assessment={current}
            questions={questions.data}
            readOnly={!isManager}
            onCreated={(id) => setSelected(id)}
          />
        )}
      </div>
    </div>
  );
}

function AssessmentEditor({
  assessment,
  questions,
  readOnly,
  onCreated,
}: {
  assessment: Assessment | null;
  questions: Question[];
  readOnly: boolean;
  onCreated: (id: string) => void;
}) {
  const init = useMemo(
    () => ({ title: assessment?.title ?? "Prospection B2B assistée par IA", riskLevel: assessment?.riskLevel ?? ("à évaluer" as Risk), answers: { ...(assessment?.answers ?? {}) } }),
    [assessment],
  );
  const [f, setF] = useState(init);
  const [view, setView] = useState<"edit" | "preview">(readOnly && assessment ? "preview" : "edit");
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const preview = useApi<string>(view === "preview" && assessment ? `/compliance/impact/${assessment.id}/export.md` : null);
  const save = useApiMutation<{ id: string }, { body: typeof f }>(assessment ? "put" : "post", assessment ? `/compliance/impact/${assessment.id}` : "/compliance/impact", {
    invalidate: ["/compliance/impact"],
    success: "Évaluation enregistrée.",
    silentError: true,
    onSuccess: (r) => !assessment && onCreated(r.id),
  });
  const answered = questions.filter((q) => f.answers[q.key]?.trim()).length;

  return (
    <Card
      title={assessment ? assessment.title : "Nouvelle évaluation d'impact"}
      subtitle={`${answered}/${questions.length} questions renseignées`}
      actions={
        <>
          {assessment && (
            <Segmented
              label="Affichage"
              value={view}
              onChange={setView}
              options={[
                ...(readOnly ? [] : [{ value: "edit" as const, label: <span className="row" style={{ gap: 4 }}><Pencil size={13} />Saisie</span> }]),
                { value: "preview" as const, label: <span className="row" style={{ gap: 4 }}><Eye size={13} />Aperçu</span> },
              ]}
            />
          )}
          {assessment && (
            <Button size="sm" icon={<Download size={14} />} onClick={() => downloadMd(`/compliance/impact/${assessment.id}/export.md`, `evaluation-impact-${assessment.id.slice(0, 8)}.md`)}>
              Markdown
            </Button>
          )}
        </>
      }
    >
      {view === "preview" && assessment ? (
        preview.data ? <Markdown text={preview.data} /> : preview.error ? <ErrorState error={preview.error} onRetry={() => preview.refetch()} /> : <Skeleton height={300} />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ body: { ...f, title: f.title.trim() } });
          }}
        >
          <FormError error={save.error} />
          {dirty && assessment && <span className="xs" style={{ color: "var(--warning)" }}>Modifications non enregistrées : l'aperçu et l'export reflètent la dernière version enregistrée.</span>}
          <div className="form-grid">
            <Input label="Traitement évalué" required minLength={2} maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} disabled={readOnly} />
            <Select label="Niveau de risque résiduel" value={f.riskLevel} onChange={(e) => setF({ ...f, riskLevel: e.target.value as Risk })} options={RISKS} disabled={readOnly} />
          </div>
          <div>
            {questions.map((q, i) => (
              <div key={q.key} className="question">
                <Textarea
                  label={`${i + 1}. ${q.question}`}
                  rows={3}
                  value={f.answers[q.key] ?? ""}
                  disabled={readOnly}
                  placeholder="À compléter"
                  onChange={(e) => setF({ ...f, answers: { ...f.answers, [q.key]: e.target.value } })}
                />
              </div>
            ))}
          </div>
          {!readOnly && (
            <div className="row" style={{ justifyContent: "flex-end", position: "sticky", bottom: 0, background: "var(--surface)", padding: "10px 0" }}>
              <Button type="button" variant="ghost" disabled={!dirty} onClick={() => setF(init)}>
                Annuler
              </Button>
              <Button type="submit" variant="primary" icon={<Save size={15} />} disabled={!dirty && !!assessment} loading={save.isPending}>
                Enregistrer
              </Button>
            </div>
          )}
        </form>
      )}
    </Card>
  );
}
