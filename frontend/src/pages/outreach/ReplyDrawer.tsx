import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCheck, Reply as ReplyIcon, Send, Tag } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { Badge, Button, Callout, Card, Drawer, ErrorState, FormError, Input, KeyValues, Select, Skeleton, Textarea, confirm } from "../../components/ui";
import { dateTime, pct, relative } from "../../lib/format";
import { MethodBadge, ProbBars, REPLY_LABELS, ReplyLabel, SentimentBar, cap, methodHint, type AccountLite } from "./shared";

export type Extracted = {
  objection?: string | null;
  proposedDate?: string | null;
  referralName?: string | null;
  referralEmail?: string | null;
  returnDate?: string | null;
  proposed_date?: string | null;
  referral_name?: string | null;
  referral_email?: string | null;
  return_date?: string | null;
};
export type Reply = {
  id: string;
  accountId: string;
  accountName: string | null;
  contactId: string | null;
  messageId: string | null;
  fromEmail: string | null;
  subject: string | null;
  body: string;
  receivedAt: string;
  label: string;
  predictedLabel: string;
  correctedLabel: string | null;
  confidence: number;
  probabilities: Record<string, number>;
  sentiment: number;
  extracted: Extracted | null;
  suggestedAction: { kind: string; draftReply: string | null } | null;
  method: string;
  handled: boolean;
  needsReview: boolean;
};

export const ACTION_LABELS: Record<string, string> = {
  "proposer rdv": "Proposer un rendez-vous",
  "répondre objection": "Répondre à l'objection",
  "relancer plus tard": "Relancer plus tard",
  rediriger: "Contacter la personne recommandée",
  désinscrire: "Confirmer la désinscription",
  aucune: "Aucune action nécessaire",
};

/** Les informations extraites arrivent en camelCase (/replies) ou en snake_case (/replies/test). */
export function extractedRows(e: Extracted | null | undefined): [string, string][] {
  if (!e) return [];
  const rows: [string, string | null | undefined][] = [
    ["Objection", e.objection],
    ["Date proposée", e.proposedDate ?? e.proposed_date],
    ["Personne recommandée", e.referralName ?? e.referral_name],
    ["E-mail recommandé", e.referralEmail ?? e.referral_email],
    ["Date de retour", e.returnDate ?? e.return_date],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

export function ReplyDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { canWrite } = useAuth();
  const q = useApi<Reply>(`/replies/${id}`);
  const r = q.data;
  const account = useApi<AccountLite>(r ? `/accounts/${r.accountId}` : null);
  const contact = account.data?.contacts.find((c) => c.id === r?.contactId) ?? null;

  const [label, setLabel] = useState("");
  const [draft, setDraft] = useState("");
  const [subject, setSubject] = useState("");
  useEffect(() => {
    if (!r) return;
    setLabel(r.label);
    setDraft(r.suggestedAction?.draftReply ?? "");
    setSubject(r.subject ? (r.subject.toLowerCase().startsWith("re:") ? r.subject : `Re: ${r.subject}`) : "");
  }, [r?.id]); // réinitialisé seulement quand on change de réponse

  const inv = ["/replies", "/dashboard", "/accounts"];
  const relabel = useApiMutation<Reply, { label: string }>("patch", `/replies/${id}`, {
    invalidate: inv,
    success: (res) => (res.correctedLabel === res.predictedLabel ? "Étiquette confirmée" : `Étiquette corrigée : ${res.label}`),
  });
  const handled = useApiMutation<Reply, void>("post", `/replies/${id}/handled`, { invalidate: inv, success: "Réponse marquée comme traitée" });
  const respond = useApiMutation<Reply, { body: { body: string; subject: string | null } }>("post", `/replies/${id}/respond`, {
    invalidate: [...inv, "/messages"],
    success: "Réponse envoyée",
  });

  const saveLabel = async (value: string) => {
    if (!r) return;
    if (value === "désinscription") {
      const ok = await confirm({
        title: "Confirmer la désinscription ?",
        danger: true,
        confirmLabel: "Désinscrire le contact",
        message: "Le contact sera désinscrit immédiatement : plus aucun message de prospection ne pourra lui être envoyé et ses séquences seront arrêtées.",
      });
      if (!ok) return;
    }
    relabel.mutate({ label: value });
  };

  const doRespond = async () => {
    const ok = await confirm({
      title: `Envoyer cette réponse à ${contact?.fullName ?? "ce contact"} ?`,
      danger: true,
      confirmLabel: "Envoyer",
      message: "Le texte part tel que vous l'avez relu, avec un lien de désinscription. Un e-mail envoyé ne peut pas être rappelé.",
    });
    if (ok) respond.mutate({ body: { body: draft.trim(), subject: subject.trim() || null } });
  };

  const noReply = r && (r.label === "désinscription" || contact?.unsubscribed);
  const corrected = r?.correctedLabel && r.correctedLabel !== r.predictedLabel;
  const extracted = extractedRows(r?.extracted);

  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={account.data?.name ?? r?.accountName ?? "Réponse"}
      subtitle={
        r && (
          <span className="row-wrap">
            <ReplyLabel label={r.label} />
            {r.needsReview && <Badge tone="danger">À vérifier</Badge>}
            {r.handled ? <Badge tone="success">Traitée</Badge> : <Badge tone="warning">À traiter</Badge>}
            <span>reçue {relative(r.receivedAt)}</span>
          </span>
        )
      }
      footer={
        canWrite && r && !r.handled ? (
          <Button
            icon={<CheckCheck />}
            onClick={() => handled.mutate()}
            loading={handled.isPending}
            disabled={r.needsReview}
            title={r.needsReview ? "Confirmez ou corrigez d'abord l'étiquette." : undefined}
          >
            Marquer comme traitée
          </Button>
        ) : undefined
      }
    >
      {q.error && !r ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !r ? (
        <div className="stack">
          <Skeleton height={120} />
          <Skeleton height={200} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          {r.needsReview && (
            <Callout tone="danger" title="Désinscription probable, à vérifier">
              La confiance ({pct(r.confidence, 0, true)}) est sous le seuil de 80 % : le contact n'a pas été désinscrit automatiquement, mais ses séquences
              sont suspendues.{canWrite ? " Confirmez la désinscription ou corrigez l'étiquette." : ""}
            </Callout>
          )}

          <div>
            <div className="spread small" style={{ marginBottom: 6, flexWrap: "wrap" }}>
              <span className="muted">
                {contact?.fullName ?? "Contact inconnu"}
                {r.fromEmail ? ` · ${r.fromEmail}` : ""} · {dateTime(r.receivedAt)}
              </span>
              <span className="row-wrap">
                {r.messageId && <Link to={`/messages/${r.messageId}`}>Message d'origine</Link>}
                <Link to={`/prospects/${r.accountId}`}>Fiche du compte</Link>
              </span>
            </div>
            <div className="ox-paper">
              {r.subject && <div className="ox-subject">{r.subject}</div>}
              <div className="ox-body">{r.body}</div>
            </div>
          </div>

          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card
              title="Classification"
              subtitle={methodHint(r.method)}
              actions={<MethodBadge method={r.method} />}
            >
              <div className="stack">
                <div className="row-wrap small">
                  <span>
                    Prédiction : <ReplyLabel label={r.predictedLabel} /> avec une confiance de <b className="num">{pct(r.confidence, 0, true)}</b>
                  </span>
                </div>
                {corrected && (
                  <Callout tone="info">
                    Corrigée par un humain en « {r.correctedLabel} ». Cette correction alimente la mesure de qualité du classifieur et son prochain
                    entraînement.
                  </Callout>
                )}
                <ProbBars probabilities={r.probabilities} selected={r.predictedLabel} />
                {canWrite && (
                  <div className="row" style={{ alignItems: "flex-end" }}>
                    <Select label="Étiquette" value={label} onChange={(e) => setLabel(e.target.value)} fieldClassName="grow">
                      {REPLY_LABELS.map((l) => (
                        <option key={l} value={l}>
                          {cap(l)}
                        </option>
                      ))}
                    </Select>
                    <Button icon={<Tag />} onClick={() => saveLabel(label)} loading={relabel.isPending}>
                      {label === r.label ? "Confirmer" : "Corriger"}
                    </Button>
                  </div>
                )}
              </div>
            </Card>
            <Card title="Analyse">
              <div className="stack">
                <SentimentBar value={r.sentiment} />
                <div>
                  <div className="ox-section-title">Informations extraites</div>
                  {extracted.length ? <KeyValues items={extracted} /> : <p className="muted small">Aucune date, objection ou personne recommandée détectée.</p>}
                </div>
                <div>
                  <div className="ox-section-title">Action suggérée</div>
                  <Badge tone="primary">{ACTION_LABELS[r.suggestedAction?.kind ?? ""] ?? cap(r.suggestedAction?.kind)}</Badge>
                </div>
              </div>
            </Card>
          </div>

          {canWrite && !noReply && (
            <Card
              title={
                <span className="row">
                  <ReplyIcon size={16} /> Répondre
                </span>
              }
              subtitle="Brouillon proposé par l'IA, à relire et adapter : il n'est envoyé qu'après votre confirmation."
            >
              <div className="stack-sm">
                <Input label="Objet" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Par défaut : « Re: » suivi de l'objet du message d'origine" />
                <Textarea label="Texte" rows={7} maxLength={10000} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <FormError error={respond.error} />
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <Button variant="primary" icon={<Send />} disabled={draft.trim().length < 2} loading={respond.isPending} onClick={doRespond}>
                    Envoyer la réponse
                  </Button>
                </div>
              </div>
            </Card>
          )}
          {canWrite && noReply && (
            <Callout tone="warning" title="Aucune réponse commerciale possible">
              Ce contact a demandé à ne plus être sollicité.
            </Callout>
          )}
        </div>
      )}
    </Drawer>
  );
}
