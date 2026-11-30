import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, MessagesSquare, Plus, RefreshCw, Send } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FormError,
  Input,
  Modal,
  Segmented,
  Select,
  SkeletonRows,
  Textarea,
} from "../../components/ui";
import { cx, dateTime, relative } from "../../lib/format";
import { AccountPicker, MethodBadge, type AccountLite } from "./shared";

export type IntentAnalysis = {
  intent: string;
  sentiment: string;
  urgency: string;
  confidence: number;
  evidence: string;
  nextAction: string;
  method: string;
  model?: string;
};
type ConvMessage = { id: string; direction: "Entrant" | "Sortant"; body: string; sentAt: string; analysis: IntentAnalysis | null; verified: boolean; correctedIntent: string | null };
type Conversation = {
  id: string;
  accountId: string;
  accountName: string | null;
  contactId: string | null;
  channel: string;
  subject: string | null;
  lastMessageAt: string | null;
  messages: ConvMessage[];
};

export const INTENTS = [
  "Demande de support",
  "Risque relationnel",
  "Objection sur le budget",
  "Intention d'achat ou de renouvellement",
  "Intention de renouvellement",
  "Besoin à clarifier",
];
const CHANNELS = ["Courriel", "WhatsApp", "Téléphone"];
const SENTIMENT_TONE: Record<string, "success" | "warning" | "default"> = { Positif: "success", "À surveiller": "warning", Neutre: "default" };

/** Résultat d'une analyse d'intention (conversation client ou texte collé). */
export function IntentView({ a }: { a: IntentAnalysis }) {
  return (
    <div className="stack-sm">
      <div className="row-wrap">
        <span className="strong">{a.intent}</span>
        <Badge tone={SENTIMENT_TONE[a.sentiment] ?? "default"}>{a.sentiment}</Badge>
        <Badge tone={a.urgency === "Élevée" ? "danger" : "outline"}>Urgence {a.urgency.toLowerCase()}</Badge>
        <span className="muted xs num">confiance {a.confidence} %</span>
        <MethodBadge method={a.method} model={a.model} />
      </div>
      <div className="small">
        <span className="muted">Indice : </span>
        {a.evidence}
      </div>
      <div className="small">
        <span className="muted">Action conseillée (à valider) : </span>
        {a.nextAction}
      </div>
    </div>
  );
}

export function Conversations() {
  const { canWrite } = useAuth();
  const [params, setParams] = useSearchParams();
  const [channel, setChannel] = useState("");
  const [creating, setCreating] = useState(false);
  const list = useApi<Conversation[]>("/conversations", { channel: channel || undefined });
  const selectedId = params.get("conv") ?? list.data?.[0]?.id ?? null;
  const conv = list.data?.find((c) => c.id === selectedId) ?? null;
  const select = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("conv", id);
    setParams(next, { replace: true });
  };

  return (
    <div className="ox-split">
      <div className="stack-sm">
        <div className="row">
          <Select aria-label="Canal" value={channel} onChange={(e) => setChannel(e.target.value)} fieldClassName="grow">
            <option value="">Tous les canaux</option>
            {CHANNELS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
          {canWrite && (
            <Button icon={<Plus />} onClick={() => setCreating(true)}>
              Nouvelle
            </Button>
          )}
        </div>
        {list.isLoading && <SkeletonRows rows={4} cols={2} />}
        {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.data?.length === 0 && (
          <Card>
            <EmptyState icon={<MessagesSquare />} title="Aucune conversation">
              Enregistrez les échanges clients (courriel, WhatsApp, téléphone) pour que l'IA en détecte l'intention.
            </EmptyState>
          </Card>
        )}
        {list.data?.map((c) => {
          const last = c.messages[c.messages.length - 1];
          const pending = c.messages.filter((m) => m.analysis && !m.verified).length;
          return (
            <button key={c.id} type="button" className="card card-interactive ox-list-card" aria-current={c.id === selectedId} onClick={() => select(c.id)}>
              <div className="spread">
                <span className="strong truncate">{c.accountName ?? "Compte"}</span>
                <span className="muted xs nowrap">{relative(c.lastMessageAt)}</span>
              </div>
              <div className="row-wrap" style={{ margin: "4px 0", gap: 6 }}>
                <Badge tone="outline">{c.channel}</Badge>
                {pending > 0 && <Badge tone="warning">{pending} analyse{pending > 1 ? "s" : ""} à vérifier</Badge>}
              </div>
              {last && <div className="muted small ox-clamp">{last.body}</div>}
            </button>
          );
        })}
      </div>
      {conv ? <Thread key={conv.id} conv={conv} /> : list.data?.length ? null : <div />}
      <NewConversation open={creating} onClose={() => setCreating(false)} onCreated={select} />
    </div>
  );
}

function Thread({ conv }: { conv: Conversation }) {
  const { canWrite } = useAuth();
  const [direction, setDirection] = useState<"Entrant" | "Sortant">("Entrant");
  const [body, setBody] = useState("");
  const add = useApiMutation<Conversation, { body: { direction: string; body: string } }>("post", `/conversations/${conv.id}/messages`, {
    invalidate: ["/conversations"],
    success: (_r, v) => (v.body.direction === "Entrant" ? "Message ajouté et analysé" : "Message ajouté"),
    onSuccess: () => setBody(""),
  });
  const sync = useApiMutation<{ analyzed: number }, void>("post", `/conversations/${conv.id}/sync`, {
    invalidate: ["/conversations"],
    success: (r) => (r.analyzed ? `${r.analyzed} message${r.analyzed > 1 ? "s" : ""} analysé${r.analyzed > 1 ? "s" : ""}` : "Tous les messages étaient déjà analysés"),
  });
  return (
    <Card
      title={conv.accountName ?? "Conversation"}
      subtitle={`${conv.channel}${conv.subject ? ` · ${conv.subject}` : ""} · ${conv.messages.length} message${conv.messages.length > 1 ? "s" : ""}`}
      actions={
        canWrite && (
          <Button size="sm" variant="ghost" icon={<RefreshCw />} onClick={() => sync.mutate()} loading={sync.isPending} title="Analyse les messages entrants qui ne l'ont pas encore été.">
            Analyser
          </Button>
        )
      }
    >
      <div className="stack">
        {conv.messages.length === 0 && <p className="muted small">Aucun message pour l'instant.</p>}
        <div className="ox-thread">
          {conv.messages.map((m) => (
            <div key={m.id} className={cx("ox-bubble animate-fade", m.direction === "Entrant" ? "in" : "out")}>
              <div className="muted xs" style={{ marginBottom: 4 }}>
                {m.direction === "Entrant" ? "Client" : "Nous"} · {dateTime(m.sentAt)}
              </div>
              <div className="ox-body small">{m.body}</div>
              {m.analysis && <AnalysisBlock m={m} />}
            </div>
          ))}
        </div>
        {canWrite && (
          <form
            className="stack-sm"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate({ body: { direction, body: body.trim() } });
            }}
          >
            <div className="spread">
              <Segmented
                label="Sens"
                value={direction}
                onChange={setDirection}
                options={[
                  { value: "Entrant", label: "Reçu du client" },
                  { value: "Sortant", label: "Envoyé" },
                ]}
              />
              {direction === "Entrant" && <span className="muted xs">Analysé automatiquement à l'enregistrement.</span>}
            </div>
            <Textarea aria-label="Message" rows={3} value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} placeholder="Collez ou saisissez le message…" />
            <FormError error={add.error} />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button type="submit" variant="primary" icon={<Send />} disabled={!body.trim()} loading={add.isPending}>
                Ajouter
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function AnalysisBlock({ m }: { m: ConvMessage }) {
  const { canWrite } = useAuth();
  const [fixing, setFixing] = useState(false);
  const [intent, setIntent] = useState(m.analysis?.intent ?? INTENTS[0]!);
  const verify = useApiMutation<unknown, { correctedIntent: string | null }>("post", `/conversations/messages/${m.id}/verify`, {
    invalidate: ["/conversations"],
    success: (_r, v) => (v.correctedIntent && v.correctedIntent !== m.analysis?.intent ? "Analyse corrigée" : "Analyse confirmée"),
    onSuccess: () => setFixing(false),
  });
  if (!m.analysis) return null;
  return (
    <div className="ox-analysis">
      <IntentView a={m.analysis} />
      <div className="row-wrap" style={{ marginTop: 8 }}>
        {m.verified ? (
          <Badge tone="success" icon={<Check />}>
            {m.correctedIntent && m.correctedIntent !== m.analysis.intent ? `Corrigée : ${m.correctedIntent}` : "Vérifiée par un humain"}
          </Badge>
        ) : (
          canWrite &&
          !fixing && (
            <>
              <Button size="sm" icon={<Check />} onClick={() => verify.mutate({ correctedIntent: null })} loading={verify.isPending}>
                Confirmer
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setFixing(true)}>
                Corriger
              </Button>
            </>
          )
        )}
        {fixing && (
          <>
            <Select aria-label="Intention correcte" value={intent} onChange={(e) => setIntent(e.target.value)} style={{ height: 32 }}>
              {INTENTS.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </Select>
            <Button size="sm" variant="primary" onClick={() => verify.mutate({ correctedIntent: intent })} loading={verify.isPending}>
              Enregistrer
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFixing(false)}>
              Annuler
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function NewConversation({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [account, setAccount] = useState<AccountLite | null>(null);
  const [channel, setChannel] = useState("Courriel");
  const [subject, setSubject] = useState("");
  const create = useApiMutation<Conversation, { body: Record<string, unknown> }>("post", "/conversations", {
    invalidate: ["/conversations"],
    success: "Conversation créée",
    onSuccess: (c) => {
      onCreated(c.id);
      onClose();
      setAccount(null);
      setSubject("");
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nouvelle conversation"
      subtitle="Suivi d'un échange avec un client ou un prospect, hors prospection."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            variant="primary"
            disabled={!account}
            loading={create.isPending}
            onClick={() => account && create.mutate({ body: { accountId: account.id, channel, subject: subject.trim() || null } })}
          >
            Créer
          </Button>
        </>
      }
    >
      <div className="stack">
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>
            Compte <span className="req">*</span>
          </div>
          <AccountPicker value={account} onChange={setAccount} kind="" />
        </div>
        <div className="form-grid">
          <Select label="Canal" value={channel} onChange={(e) => setChannel(e.target.value)} options={CHANNELS} />
          <Input label="Sujet" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Facultatif" />
        </div>
        <FormError error={create.error} />
      </div>
    </Modal>
  );
}
