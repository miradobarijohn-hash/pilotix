import { useEffect, useState } from "react";
import { Bot, CheckCircle2, Eraser, Mail, MessageSquareReply, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { useApi, useApiMutation, useInvalidate } from "../../../api/hooks";
import { Badge, Button, Callout, Card, ErrorState, Input, Modal, Progress, Skeleton, Stat } from "../../../components/ui";
import { num, pct } from "../../../lib/format";
import { useJob, type Job } from "../../insights/common";

/* ================================================================== Conservation */
type Retention = { count: number; dryRun: boolean; rule: string };
const PURGE_WORD = "PURGER";

export function RetentionTab() {
  const invalidate = useInvalidate();
  const q = useApi<Retention>("/compliance/retention");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const purge = useApiMutation<Job, void>("post", "/compliance/retention/purge", {
    success: "Purge lancée en arrière-plan.",
    onSuccess: (j) => {
      setJobId(j.id);
      setOpen(false);
      setTyped("");
    },
  });
  useEffect(() => {
    if (job.data?.status === "done") invalidate(["/compliance", "/suppression-list", "/accounts"]);
  }, [job.data?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={220} />;
  const n = q.data.count;
  const result = job.data?.result as { count?: number } | null | undefined;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card title="Durée de conservation" subtitle="Les données de prospection ne sont pas gardées indéfiniment. Une purge automatique tourne chaque semaine ; vous pouvez aussi la lancer ici.">
        <div className="grid-2" style={{ alignItems: "center" }}>
          <div>
            <div className="stat-value" style={{ marginTop: 0, color: n ? "var(--warning)" : "var(--success)" }}>{num(n)}</div>
            <div className="muted small">contact{n > 1 ? "s" : ""} à effacer selon la règle actuelle (simulation, rien n'est supprimé)</div>
          </div>
          <Callout tone="info" title="Règle appliquée">
            {q.data.rule}
          </Callout>
        </div>
        <div className="danger-zone" style={{ marginTop: 16 }}>
          <h4>Lancer la purge maintenant</h4>
          <p className="small" style={{ margin: 0 }}>
            Chaque contact concerné est effacé comme lors d'une demande d'effacement : fiche, messages et réponses supprimés, empreinte de l'e-mail ajoutée à
            la liste d'exclusion. L'opération est irréversible et tracée.
          </p>
          <div>
            <Button variant="danger" icon={<Eraser size={15} />} disabled={n === 0} onClick={() => setOpen(true)}>
              {n === 0 ? "Rien à purger" : `Purger ${n} contact${n > 1 ? "s" : ""}…`}
            </Button>
          </div>
        </div>
        {job.data && (
          <div style={{ marginTop: 12 }}>
            {job.data.status === "done" ? (
              <Callout tone="success" title="Purge terminée">{result?.count != null ? `${result.count} contact(s) effacé(s).` : "Terminé."}</Callout>
            ) : job.data.status === "failed" ? (
              <Callout tone="danger" title="Échec de la purge">{job.data.error}</Callout>
            ) : (
              <Callout tone="ai" title="Purge en cours…" />
            )}
          </div>
        )}
      </Card>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Purger ${n} contact${n > 1 ? "s" : ""} ?`}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Annuler</Button>
            <Button variant="danger" icon={<Eraser size={15} />} disabled={typed !== PURGE_WORD} loading={purge.isPending} onClick={() => purge.mutate()}>
              Purger définitivement
            </Button>
          </>
        }
      >
        <div className="stack">
          <Callout tone="danger" title="Action irréversible">
            {n} contact{n > 1 ? "s" : ""} et leur historique de prospection seront supprimés. Règle : {q.data.rule.toLowerCase()}
          </Callout>
          <Input label={<>Pour confirmer, saisissez <b className="mono">{PURGE_WORD}</b></>} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
      </Modal>
    </div>
  );
}

/* ================================================================== Minimisation */
type Field = { field: string; filledPct: number; usage: string; personal: boolean };
const FIELD_LABELS: Record<string, string> = {
  first_name: "Prénom",
  last_name: "Nom",
  job_title: "Fonction",
  email: "E-mail",
  phone: "Téléphone",
  linkedin_url: "Profil LinkedIn",
};

export function MinimizationTab() {
  const q = useApi<Field[]>("/compliance/minimization");
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={260} />;
  return (
    <Card title="Minimisation des données" subtitle="Pour chaque donnée personnelle collectée : taux de remplissage et usage réel dans l'application. Une donnée qui ne sert à rien ne doit pas être collectée.">
      <div className="stack" style={{ gap: 12 }}>
        {q.data.map((f) => (
          <div key={f.field}>
            <div className="spread small" style={{ flexWrap: "wrap", gap: 6 }}>
              <span className="row" style={{ gap: 6 }}>
                <b>{FIELD_LABELS[f.field] ?? f.field}</b>
                {f.personal && <Badge tone="outline">donnée personnelle</Badge>}
                {f.filledPct === 0 && <Badge tone="warning">jamais renseignée</Badge>}
              </span>
              <span className="muted">
                {f.usage} · <b className="num" style={{ color: "var(--text)" }}>{pct(f.filledPct, 1)}</b>
              </span>
            </div>
            <Progress value={f.filledPct} label={FIELD_LABELS[f.field] ?? f.field} />
          </div>
        ))}
        <Callout tone="info">
          Un champ jamais renseigné ou sans usage peut être retiré des imports et des formulaires. Les variables du scoring ne contiennent aucune donnée sur
          la personne, uniquement sur l'entreprise.
        </Callout>
      </div>
    </Card>
  );
}

/* ================================================================== Usage de l'IA */
type AiUsage = {
  messages: { generated: number; sent: number; sentAsIs: number; sentEdited: number; rejected: number; humanValidationRate: number };
  replies: { classified: number; reviewed: number; corrected: number };
  enrichment: { proposed: number; accepted: number; rejected: number };
  aiEvents: { action: string; count: number }[];
  principle: string;
};
const AI_ACTION_LABELS: Record<string, string> = {
  "message.generated": "Messages rédigés avec assistance",
  "message.rewritten": "Messages réécrits",
  "reply.received": "Réponses classées automatiquement",
  "account.summary_generated": "Résumés de comptes",
  "account.enrichment_requested": "Enrichissements proposés",
  "conversation.analyzed": "Conversations analysées",
};

export function AiUsageTab() {
  const q = useApi<AiUsage>("/compliance/ai-usage");
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={300} />;
  const d = q.data;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Callout tone="ai" icon={<ShieldCheck />} title="Principe">
        {d.principle}
      </Callout>
      <div className="grid-4">
        <Stat label="Messages rédigés avec l'IA" icon={<Sparkles />} value={num(d.messages.generated)} foot={`${num(d.messages.sent)} envoyés`} />
        <Stat label="Validation humaine avant envoi" icon={<UserCheck />} value={pct(d.messages.humanValidationRate, 0)} foot="des messages envoyés" />
        <Stat label="Retouchés avant envoi" icon={<Mail />} value={num(d.messages.sentEdited)} foot={`${num(d.messages.sentAsIs)} envoyés tels quels · ${num(d.messages.rejected)} rejetés`} />
        <Stat label="Réponses classées" icon={<MessageSquareReply />} value={num(d.replies.classified)} foot={`${num(d.replies.reviewed)} relues · ${num(d.replies.corrected)} corrigées`} />
      </div>
      <div className="grid-2">
        <Card title="Enrichissement de fiches" subtitle="Chaque proposition de l'IA est acceptée ou refusée par un commercial.">
          <div className="stack-sm">
            {[
              ["Propositions en attente", d.enrichment.proposed],
              ["Acceptées", d.enrichment.accepted],
              ["Refusées", d.enrichment.rejected],
            ].map(([k, v]) => (
              <div key={k as string} className="spread small">
                <span>{k}</span>
                <b className="num">{num(v as number)}</b>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Actions impliquant l'IA (journal d'audit)">
          {d.aiEvents.length === 0 ? (
            <p className="muted small">Aucune action d'IA enregistrée.</p>
          ) : (
            <div className="stack-sm">
              {d.aiEvents.map((e) => (
                <div key={e.action} className="spread small">
                  <span className="row" style={{ gap: 6 }}>
                    <Bot size={14} color="var(--primary)" />
                    {AI_ACTION_LABELS[e.action] ?? e.action}
                  </span>
                  <b className="num">{num(e.count)}</b>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <Card title="Ce que les personnes contactées doivent savoir">
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li>
            <CheckCircle2 size={13} color="var(--success)" style={{ verticalAlign: -2 }} /> L'origine de leurs données et la base légale (intérêt légitime B2B) sont
            consignées pour chaque contact.
          </li>
          <li>Les messages sont rédigés avec une assistance automatique puis relus et validés par un commercial ; aucun envoi n'est automatique.</li>
          <li>Le score de priorité est une aide au tri : il ne produit aucune décision ayant un effet juridique sur la personne.</li>
          <li>Chaque message contient un lien de désinscription ; l'opposition est prise en compte immédiatement.</li>
        </ul>
      </Card>
    </div>
  );
}
