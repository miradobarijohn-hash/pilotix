import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { FlaskConical, Inbox, MessageSquareWarning, MessagesSquare, PenLine, Sparkles } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Chips,
  DataTable,
  EmptyState,
  ErrorState,
  FormError,
  Input,
  KeyValues,
  Modal,
  PageHeader,
  Pagination,
  Segmented,
  Skeleton,
  Tabs,
  Textarea,
  useTabParam,
  type Column,
} from "../../components/ui";
import { IMAGES } from "../../lib/images";
import { num, pct, relative } from "../../lib/format";
import { Conversations, IntentView, type IntentAnalysis } from "./Conversations";
import { ACTION_LABELS, ReplyDrawer, extractedRows, type Extracted, type Reply } from "./ReplyDrawer";
import { AccountPicker, ContactSelect, MethodBadge, ProbBars, REPLY_LABELS, ReplyLabel, SentimentBar, cap, type AccountLite } from "./shared";

const PAGE_SIZE = 25;

export default function InboxPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { canWrite } = useAuth();
  const [tab, setTab] = useTabParam("reponses");
  const [manual, setManual] = useState(false);
  const review = useApi<Page<Reply>>("/replies", { needsReview: true, pageSize: 1 });

  const open = (rid: string) => navigate({ pathname: `/inbox/${rid}`, search: location.search });
  const close = () => navigate({ pathname: "/inbox", search: location.search });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Réponses"
        subtitle="Réponses des prospects classées automatiquement en 7 catégories, avec la méthode, la confiance et une action suggérée à valider."
        actions={
          canWrite && (
            <Button icon={<PenLine />} onClick={() => setManual(true)}>
              Saisir une réponse
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "reponses", label: "Réponses", icon: <Inbox size={15} />, count: review.data?.total || undefined },
          { key: "objections", label: "Objections", icon: <MessageSquareWarning size={15} /> },
          { key: "conversations", label: "Conversations clients", icon: <MessagesSquare size={15} /> },
          { key: "tester", label: "Tester l'IA", icon: <FlaskConical size={15} />, hidden: !canWrite },
        ]}
      />
      {tab === "reponses" && <ReplyList onOpen={open} selected={id} />}
      {tab === "objections" && <Objections />}
      {tab === "conversations" && <Conversations />}
      {tab === "tester" && canWrite && <TestTab />}
      {id && <ReplyDrawer key={id} id={id} onClose={close} />}
      {manual && <ManualReply onClose={() => setManual(false)} onCreated={open} />}
    </div>
  );
}

/* ================================================================== liste */
function ReplyList({ onOpen, selected }: { onOpen: (id: string) => void; selected?: string }) {
  const [label, setLabel] = useState("");
  const [state, setState] = useState<"all" | "todo" | "done">("todo");
  const [onlyReview, setOnlyReview] = useState(false);
  const [page, setPage] = useState(1);
  const q = useApi<Page<Reply>>("/replies", {
    label: label || undefined,
    handled: state === "all" ? undefined : state === "done",
    needsReview: onlyReview ? true : undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const reset = () => setPage(1);

  const cols: Column<Reply>[] = [
    {
      key: "account",
      header: "Compte et réponse",
      render: (r) => (
        <div style={{ minWidth: 0, maxWidth: 440 }}>
          <div className="cell-main truncate">{r.accountName ?? "—"}</div>
          <div className="cell-sub truncate">{r.body}</div>
        </div>
      ),
    },
    {
      key: "label",
      header: "Catégorie",
      render: (r) => (
        <span className="row" style={{ gap: 6 }}>
          <ReplyLabel label={r.label} />
          {r.correctedLabel && r.correctedLabel !== r.predictedLabel && (
            <Badge tone="outline" title={`Prédiction initiale : ${r.predictedLabel}`}>
              corrigée
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: "confidence",
      header: "Confiance",
      sortValue: (r) => r.confidence,
      render: (r) => (
        <div>
          <div className="num">{pct(r.confidence, 0, true)}</div>
          <div className="muted xs">{r.method}</div>
        </div>
      ),
    },
    {
      key: "sentiment",
      header: "Sentiment",
      hideBelow: 1100,
      sortValue: (r) => r.sentiment,
      render: (r) => (
        <span className={r.sentiment > 0.2 ? "text-success" : r.sentiment < -0.2 ? "text-danger" : "muted"}>
          {r.sentiment > 0.2 ? "Positif" : r.sentiment < -0.2 ? "Négatif" : "Neutre"}
        </span>
      ),
    },
    {
      key: "state",
      header: "État",
      render: (r) =>
        r.needsReview ? <Badge tone="danger">À vérifier</Badge> : r.handled ? <Badge tone="success">Traitée</Badge> : <Badge tone="warning">À traiter</Badge>,
    },
    { key: "date", header: "Reçue", className: "nowrap", hideBelow: 800, sortValue: (r) => r.receivedAt, render: (r) => relative(r.receivedAt) },
  ];

  return (
    <Card flush>
      <div className="stack-sm" style={{ padding: "14px 16px" }}>
        <Chips
          value={label}
          onChange={(v) => {
            setLabel(v);
            reset();
          }}
          options={[{ value: "", label: "Toutes" }, ...REPLY_LABELS.map((l) => ({ value: l, label: cap(l) }))]}
        />
        <div className="row-wrap">
          <Segmented
            label="État"
            value={state}
            onChange={(v) => {
              setState(v);
              reset();
            }}
            options={[
              { value: "todo", label: "À traiter" },
              { value: "done", label: "Traitées" },
              { value: "all", label: "Toutes" },
            ]}
          />
          <Checkbox
            label="Seulement les réponses à vérifier"
            checked={onlyReview}
            onChange={(e) => {
              setOnlyReview(e.target.checked);
              reset();
            }}
          />
        </div>
      </div>
      <DataTable
        columns={cols}
        rows={q.data?.items}
        rowKey={(r) => r.id}
        loading={q.isFetching}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(r) => onOpen(r.id)}
        selectedKey={selected}
        empty={
          <EmptyState image={IMAGES.outreach} title={state === "todo" ? "Tout est traité" : "Aucune réponse"}>
            Les réponses reçues par e-mail (ou saisies à la main) sont classées ici automatiquement.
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

/* ================================================================== objections */
type Objection = { objection: string; count: number; examples: string[]; suggestedAnswers: { docTitle: string; text: string }[] };

function Objections() {
  const q = useApi<Objection[]>("/replies/objections");
  if (q.isLoading) return <Skeleton height={260} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const data = q.data ?? [];
  if (!data.length)
    return (
      <Card>
        <EmptyState icon={<MessageSquareWarning />} title="Aucune objection enregistrée">
          Les réponses classées « objection » sont regroupées ici par thème.
        </EmptyState>
      </Card>
    );
  const total = data.reduce((a, o) => a + o.count, 0);
  return (
    <div className="stack">
      <Card title="Objections les plus fréquentes" subtitle={`${num(total)} réponses classées « objection », regroupées par mots-clés (500 plus récentes).`}>
        <BarChart
          horizontal
          showValues
          showLegend={false}
          data={data.map((o) => ({ label: cap(o.objection), values: { count: o.count } }))}
          series={[{ key: "count", label: "Réponses" }]}
          valueFormat={(v) => num(v)}
          height={Math.max(140, data.length * 44)}
        />
      </Card>
      <div className="grid-2" style={{ alignItems: "start" }}>
        {data.map((o) => (
          <Card key={o.objection} title={cap(o.objection)} actions={<Badge tone="warning">{num(o.count)}</Badge>}>
            <div className="stack-sm">
              <div className="ox-section-title">Exemples</div>
              {[...new Set(o.examples)].map((e, i) => (
                <blockquote key={i} className="ox-quote" style={{ marginTop: 0 }}>
                  {e}
                </blockquote>
              ))}
              <div className="ox-section-title" style={{ marginTop: 8 }}>
                Réponses types (base de connaissances)
              </div>
              {o.suggestedAnswers.length === 0 && <p className="muted small">Aucun passage pertinent : ajoutez un document « objection » à la base.</p>}
              {o.suggestedAnswers.map((a, i) => (
                <div key={i} className="ox-source">
                  <div className="strong small">{a.docTitle}</div>
                  <div className="small" style={{ marginTop: 4 }}>
                    {a.text}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ================================================================== tester les modèles */
type TestResult = {
  label: string;
  probabilities: Record<string, number>;
  sentiment: number;
  extracted: Extracted;
  method: string;
  suggestedAction: { kind: string; draftReply: string | null };
  meta: { model?: string } | null;
};
const SAMPLES = [
  "Volontiers, appelez-moi jeudi à 10 h.",
  "C'est hors budget pour nous cette année.",
  "Recontactez-moi en mars, ce n'est pas prioritaire.",
  "Je ne m'occupe plus de ce sujet, voyez avec notre DSI.",
  "Merci de ne plus m'écrire.",
  "Je suis absent jusqu'au 12/12, réponse automatique.",
];

function TestTab() {
  const [text, setText] = useState("");
  const [intentText, setIntentText] = useState("");
  const test = useApiMutation<TestResult, { text: string }>("post", "/replies/test");
  const analyze = useApiMutation<IntentAnalysis, { text: string }>("post", "/conversations/analyze");
  const r = test.data;
  const extracted = extractedRows(r?.extracted);
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <Card title="Classifieur de réponses" subtitle="Collez une réponse de prospect : rien n'est enregistré.">
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            test.mutate({ text: text.trim() });
          }}
        >
          <div className="row-wrap">
            {SAMPLES.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => setText(s)} title={s}>
                {s.length > 34 ? `${s.slice(0, 32)}…` : s}
              </button>
            ))}
          </div>
          <Textarea aria-label="Texte à classer" rows={4} value={text} maxLength={20000} onChange={(e) => setText(e.target.value)} placeholder="Texte de la réponse…" />
          <FormError error={test.error} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Button type="submit" variant="primary" icon={<Sparkles />} disabled={text.trim().length < 2} loading={test.isPending}>
              Classer
            </Button>
          </div>
        </form>
        {r && (
          <div className="stack animate-in" style={{ marginTop: 16 }}>
            <div className="spread" style={{ flexWrap: "wrap" }}>
              <span className="row">
                <ReplyLabel label={r.label} />
                <span className="num small">{pct(r.probabilities[r.label] ?? 0, 0, true)}</span>
              </span>
              <MethodBadge method={r.method} model={r.meta?.model} />
            </div>
            <ProbBars probabilities={r.probabilities} selected={r.label} />
            <SentimentBar value={r.sentiment} />
            {extracted.length > 0 && <KeyValues items={extracted} />}
            <div>
              <div className="ox-section-title">Action suggérée</div>
              <Badge tone="primary">{ACTION_LABELS[r.suggestedAction.kind] ?? cap(r.suggestedAction.kind)}</Badge>
              {r.suggestedAction.draftReply && <blockquote className="ox-quote">{r.suggestedAction.draftReply}</blockquote>}
            </div>
          </div>
        )}
      </Card>
      <Card title="Analyse d'intention" subtitle="Pour les conversations clients (support, renouvellement, risque). Rien n'est enregistré.">
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            analyze.mutate({ text: intentText.trim() });
          }}
        >
          <Textarea
            aria-label="Texte à analyser"
            rows={4}
            value={intentText}
            maxLength={20000}
            onChange={(e) => setIntentText(e.target.value)}
            placeholder="Extrait anonymisé d'un message client…"
          />
          <FormError error={analyze.error} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Button type="submit" variant="primary" icon={<Sparkles />} disabled={intentText.trim().length < 2} loading={analyze.isPending}>
              Analyser
            </Button>
          </div>
        </form>
        {analyze.data && (
          <div className="ox-analysis animate-in" style={{ marginTop: 16 }}>
            <IntentView a={analyze.data} />
          </div>
        )}
        <Callout tone="info" className="" title="Bon à savoir">
          Sans IA générative, l'analyse repose sur des règles explicites et le classifieur sur un modèle local : la méthode est toujours affichée.
        </Callout>
      </Card>
    </div>
  );
}

/* ================================================================== saisie manuelle */
function ManualReply({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [account, setAccount] = useState<AccountLite | null>(null);
  const [contactId, setContactId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const create = useApiMutation<Reply, { body: Record<string, unknown> }>("post", "/replies/manual", {
    invalidate: ["/replies", "/accounts", "/dashboard"],
    success: (r) => `Réponse enregistrée et classée « ${r.label} »`,
    onSuccess: (r) => {
      onClose();
      onCreated(r.id);
    },
  });
  const contact = contactId || account?.primaryContact?.id || account?.contacts[0]?.id || "";
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title="Saisir une réponse reçue"
      subtitle="Réponse reçue par téléphone ou dans une autre boîte : elle sera classée et traitée comme les autres (arrêt des séquences, désinscription…)."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            variant="primary"
            disabled={!contact || body.trim().length < 2}
            loading={create.isPending}
            onClick={() => create.mutate({ body: { contactId: contact, body: body.trim(), subject: subject.trim() || null } })}
          >
            Enregistrer et classer
          </Button>
        </>
      }
    >
      <div className="stack">
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>
            Compte <span className="req">*</span>
          </div>
          <AccountPicker
            value={account}
            onChange={(a) => {
              setAccount(a);
              setContactId("");
            }}
            kind=""
          />
        </div>
        {account && <ContactSelect account={account} value={contactId} onChange={setContactId} />}
        <Input label="Objet" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Facultatif" />
        <Textarea label="Texte de la réponse" required rows={6} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
        <FormError error={create.error} />
      </div>
    </Modal>
  );
}
