import { Fragment, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { BookOpen, FilePlus2, MessageCircleQuestion, Pencil, RefreshCw, Search, Sparkles, Trash2, Upload } from "lucide-react";
import { api, type ApiError } from "../../api/client";
import { useApi, useApiMutation, useInvalidate } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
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
  Input,
  KeyValues,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  Textarea,
  confirm,
  toast,
  useTabParam,
  type Column,
} from "../../components/ui";
import { IMAGES } from "../../lib/images";
import { dateTime, num, relative } from "../../lib/format";
import { CitedText, Kpi, Meter, MethodBadge, cap, useDebounced, useLlmAvailable, type CiteInfo } from "./shared";

const KINDS = ["offre", "argumentaire", "cas client", "objection", "FAQ", "produit"] as const;
type Doc = {
  id: string;
  title: string;
  kind: string;
  tags: string[];
  updatedAt: string;
  chunks: number;
  indexStatus: string;
  embeddingModel: string | null;
  stale: boolean;
  productId: string | null;
  fileId: string | null;
  length: number;
};
type DocDetail = Doc & { content: string; chunkList: { position: number; heading: string | null; text: string; words: number }[] };
type DocList = { items: Doc[]; documents: number; chunks: number; staleCount: number };
type Hit = {
  chunkId: string;
  docId: string;
  docTitle: string;
  docKind: string;
  heading: string | null;
  text: string;
  similarity: number;
  rrf: number;
  keywordMatch: boolean;
  highlights: string[];
  embeddingModel: string;
};
type Answer = { answer: string; sources: (Hit & { n?: number })[]; method: string; model?: string; notice?: string };

const pending = (s: string) => s === "pending" || s === "indexing" || s === "queued";
/** Indexation en attente depuis plus d'une minute : le service de tâches de fond ne tourne probablement pas. */
const stalled = (d: Doc, now: number) => pending(d.indexStatus) && now - new Date(d.updatedAt).getTime() > 60_000;
/** On interroge le serveur pendant 5 minutes au plus après la dernière modification. */
const shouldPoll = (d: Doc) => pending(d.indexStatus) && Date.now() - new Date(d.updatedAt).getTime() < 300_000;

export default function KnowledgePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { canWrite, isManager } = useAuth();
  const [tab, setTab] = useTabParam("documents");
  const [form, setForm] = useState<DocDetail | "new" | null>(null);
  const [uploading, setUploading] = useState(false);

  const open = (did: string) => navigate({ pathname: `/connaissances/${did}`, search: location.search });
  const close = () => navigate({ pathname: "/connaissances", search: location.search });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Base de connaissances"
        subtitle="Offres, argumentaires, cas clients et réponses aux objections : les seules sources que l'IA peut citer dans les messages."
        actions={
          isManager && (
            <>
              <Button icon={<Upload />} onClick={() => setUploading(true)}>
                Importer un fichier
              </Button>
              <Button variant="primary" icon={<FilePlus2 />} onClick={() => setForm("new")}>
                Nouveau document
              </Button>
            </>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "documents", label: "Documents", icon: <BookOpen size={15} /> },
          { key: "recherche", label: "Tester la recherche", icon: <Search size={15} /> },
          { key: "question", label: "Poser une question", icon: <MessageCircleQuestion size={15} />, hidden: !canWrite },
        ]}
      />
      {tab === "documents" && <DocList onOpen={open} selected={id} />}
      {tab === "recherche" && <SearchTester />}
      {tab === "question" && canWrite && <AskPanel />}
      {id && <DocDrawer key={id} id={id} onClose={close} onEdit={(d) => setForm(d)} />}
      {form && <DocForm initial={form === "new" ? undefined : form} onClose={() => setForm(null)} onSaved={(did) => (setForm(null), open(did))} />}
      {uploading && <UploadModal onClose={() => setUploading(false)} onSaved={(did) => (setUploading(false), open(did))} />}
    </div>
  );
}

/* ================================================================== liste */
function DocList({ onOpen, selected }: { onOpen: (id: string) => void; selected?: string }) {
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useApi<DocList>("/knowledge/docs", { kind: kind || undefined, q: dq || undefined }, {
    refetchInterval: (query) => (query.state.data?.items.some(shouldPoll) ? 2500 : false),
  });
  const d = list.data;
  const cols: Column<Doc>[] = [
    {
      key: "title",
      header: "Document",
      sortValue: (x) => x.title,
      render: (x) => (
        <div style={{ minWidth: 0, maxWidth: 460 }}>
          <div className="cell-main truncate">{x.title}</div>
          <div className="cell-sub truncate">
            {x.tags.length ? x.tags.join(" · ") : "—"}
            {x.productId ? " · synchronisé depuis le catalogue" : ""}
            {x.fileId ? " · fichier importé" : ""}
          </div>
        </div>
      ),
    },
    { key: "kind", header: "Type", sortValue: (x) => x.kind, render: (x) => <Badge tone="outline">{cap(x.kind)}</Badge> },
    { key: "chunks", header: "Passages", align: "right", sortValue: (x) => x.chunks, render: (x) => num(x.chunks) },
    {
      key: "index",
      header: "Indexation",
      hideBelow: 800,
      render: (x) => (
        <div>
          <StatusBadge status={x.indexStatus} />
          {x.embeddingModel && <div className="muted xs">{x.embeddingModel}</div>}
        </div>
      ),
    },
    {
      key: "updated",
      header: "Mis à jour",
      className: "nowrap",
      sortValue: (x) => x.updatedAt,
      render: (x) => (
        <span className="row" style={{ gap: 6 }}>
          {relative(x.updatedAt)}
          {x.stale && <Badge tone="warning">À revoir</Badge>}
        </span>
      ),
    },
  ];
  return (
    <div className="stack">
      <div className="ox-kpis">
        <Kpi label="Documents" value={d ? num(d.documents) : "…"} />
        <Kpi label="Passages indexés" value={d ? num(d.chunks) : "…"} title="Morceaux de texte découpés par titre, chacun vectorisé pour la recherche." />
        <Kpi label="À revoir (> 90 jours)" value={d ? num(d.staleCount) : "…"} title="Documents non modifiés depuis plus de 90 jours : vérifiez qu'ils sont toujours exacts." />
      </div>
      <Card flush>
        <div className="toolbar" style={{ padding: "14px 16px" }}>
          <SearchInput value={q} onChange={setQ} placeholder="Rechercher par titre…" />
          <Chips value={kind} onChange={setKind} options={[{ value: "", label: "Tous" }, ...KINDS.map((k) => ({ value: k, label: cap(k) }))]} />
        </div>
        <DataTable
          columns={cols}
          rows={d?.items}
          rowKey={(x) => x.id}
          loading={list.isFetching && !list.data}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(x) => onOpen(x.id)}
          selectedKey={selected}
          empty={
            <EmptyState image={IMAGES.knowledge} title="Aucun document">
              {q || kind ? "Aucun document ne correspond à ces filtres." : "Ajoutez vos offres, cas clients et réponses aux objections : l'IA ne cite que ces sources."}
            </EmptyState>
          }
        />
      </Card>
    </div>
  );
}

/* ================================================================== fiche */
function DocDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (d: DocDetail) => void }) {
  const { isManager } = useAuth();
  const q = useApi<DocDetail>(`/knowledge/docs/${id}`, undefined, { refetchInterval: (query) => (query.state.data && shouldPoll(query.state.data) ? 2500 : false) });
  const d = q.data;
  const inv = ["/knowledge"];
  const reindex = useApiMutation<Doc, void>("post", `/knowledge/docs/${id}/reindex`, { invalidate: inv, success: "Réindexation lancée" });
  const del = useApiMutation<{ message: string }, void>("del", `/knowledge/docs/${id}`, { invalidate: inv, success: "Document supprimé", onSuccess: onClose });
  const doDelete = async () => {
    if (
      await confirm({
        title: `Supprimer « ${d?.title} » ?`,
        danger: true,
        confirmLabel: "Supprimer",
        message: "Ses passages ne pourront plus être cités. Les messages déjà générés conservent leurs citations, mais elles ne seront plus vérifiables.",
      })
    )
      del.mutate();
  };
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={d?.title ?? "Document"}
      subtitle={
        d && (
          <span className="row-wrap">
            <Badge tone="outline">{cap(d.kind)}</Badge>
            <StatusBadge status={d.indexStatus} />
            {d.stale && <Badge tone="warning">À revoir</Badge>}
            <span>mis à jour {relative(d.updatedAt)}</span>
          </span>
        )
      }
      footer={
        isManager && d ? (
          <>
            <Button variant="ghost" icon={<Trash2 />} onClick={doDelete} loading={del.isPending}>
              Supprimer
            </Button>
            <Button icon={<RefreshCw />} onClick={() => reindex.mutate()} loading={reindex.isPending || pending(d.indexStatus)}>
              Réindexer
            </Button>
            <Button variant="primary" icon={<Pencil />} onClick={() => onEdit(d)}>
              Modifier
            </Button>
          </>
        ) : undefined
      }
    >
      {q.error && !d ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d ? (
        <div className="stack">
          <Skeleton height={80} />
          <Skeleton height={300} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          {pending(d.indexStatus) &&
            (stalled(d, q.dataUpdatedAt) ? (
              <Callout tone="warning" title="Indexation en attente">
                L'indexation n'a pas encore démarré : le service de tâches de fond semble arrêté. Le document sera cherchable dès qu'il aura été traité ;
                vous pouvez relancer l'indexation plus tard.
              </Callout>
            ) : (
              <Callout tone="info">Indexation en cours : le document sera cherchable dans quelques secondes.</Callout>
            ))}
          {d.indexStatus === "failed" && <Callout tone="danger">L'indexation a échoué. Relancez-la ; si le problème persiste, vérifiez le contenu.</Callout>}
          {d.productId && (
            <Callout tone="info">
              Fiche synchronisée depuis le <Link to={`/catalogue/${d.productId}`}>catalogue</Link> : elle est mise à jour avec le produit.
            </Callout>
          )}
          <KeyValues
            items={[
              ["Étiquettes", d.tags.length ? d.tags.join(", ") : "—"],
              ["Passages", `${num(d.chunks)} (${num(d.length)} caractères)`],
              ["Modèle de vectorisation", d.embeddingModel ?? "—"],
              ["Dernière modification", dateTime(d.updatedAt)],
            ]}
          />
          <Card title="Contenu">
            <div className="ox-body small" style={{ maxHeight: 360, overflow: "auto" }}>
              {d.content}
            </div>
          </Card>
          <Card title={`Passages indexés (${d.chunkList.length})`} subtitle="Découpage par titre : chaque passage est l'unité retrouvée et citée [n] par l'IA.">
            {d.chunkList.length === 0 ? (
              <p className="muted small">Aucun passage pour l'instant.</p>
            ) : (
              <div className="stack-sm">
                {d.chunkList.map((c) => (
                  <div key={c.position} className="ox-source">
                    <div className="spread">
                      <span className="strong small">
                        #{c.position + 1} {c.heading ?? "Sans titre"}
                      </span>
                      <span className="muted xs">{num(c.words)} mots</span>
                    </div>
                    <div className="small" style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>
                      {c.text}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </Drawer>
  );
}

/* ================================================================== formulaires */
function DocForm({ initial, onClose, onSaved }: { initial?: DocDetail; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    title: initial?.title ?? "",
    kind: initial?.kind ?? "offre",
    tags: initial?.tags.join(", ") ?? "",
    content: initial?.content ?? "",
  });
  const save = useApiMutation<Doc, { body: Record<string, unknown> }>(initial ? "patch" : "post", initial ? `/knowledge/docs/${initial.id}` : "/knowledge/docs", {
    invalidate: ["/knowledge"],
    success: initial ? "Document enregistré, réindexation en cours" : "Document créé, indexation en cours",
    onSuccess: (d) => onSaved(d.id),
  });
  const tags = f.tags.split(",").map((t) => t.trim()).filter(Boolean);
  const submit = () => {
    const body: Record<string, unknown> = { title: f.title.trim(), kind: f.kind, tags, content: f.content };
    if (initial) {
      // on n'envoie que ce qui change (le contenu ou le titre relancent l'indexation)
      if (body.title === initial.title) delete body.title;
      if (body.content === initial.content) delete body.content;
      if (body.kind === initial.kind) delete body.kind;
      if (tags.join(",") === initial.tags.join(",")) delete body.tags;
      if (!Object.keys(body).length) return onClose();
    }
    save.mutate({ body });
  };
  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={initial ? "Modifier le document" : "Nouveau document"}
      subtitle="Texte en Markdown : les titres (##) servent à découper le document en passages citables."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} loading={save.isPending} disabled={f.title.trim().length < 2 || f.content.trim().length < 10}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-grid">
          <Input label="Titre" required value={f.title} maxLength={300} onChange={(e) => setF({ ...f, title: e.target.value })} error={save.error?.fieldError("title")} />
          <Select label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={KINDS.map((k) => ({ value: k, label: cap(k) }))} />
          <Input fieldClassName="full" label="Étiquettes" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} hint="Séparées par des virgules." />
        </div>
        <Textarea
          label="Contenu"
          required
          rows={16}
          value={f.content}
          maxLength={500000}
          onChange={(e) => setF({ ...f, content: e.target.value })}
          placeholder={"## Notre offre\n\nDécrivez des faits vérifiables : délais, périmètre, références (fictives en démonstration)…"}
          hint={`${num(f.content.length)} caractères. N'écrivez que des informations exactes : l'IA les citera telles quelles.`}
          error={save.error?.fieldError("content")}
        />
        <FormError error={save.error} />
      </div>
    </Modal>
  );
}

function UploadModal({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const invalidate = useInvalidate();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("offre");
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const upload = useMutation<Doc, ApiError>({
    mutationFn: () => {
      const form = new FormData();
      form.append("file", file!);
      form.append("kind", kind);
      if (title.trim()) form.append("title", title.trim());
      if (tags.trim()) form.append("tags", tags.trim());
      return api.upload<Doc>("/knowledge/docs/upload", form);
    },
    onSuccess: (d) => {
      invalidate(["/knowledge"]);
      toast.success("Fichier importé, indexation en cours");
      onSaved(d.id);
    },
    onError: (e) => toast.error(e.userMessage),
  });
  const tooBig = !!file && file.size > 10_000_000;
  return (
    <Modal
      open
      onClose={onClose}
      title="Importer un fichier"
      subtitle="PDF, Word (.docx), Markdown ou texte, 10 Mo maximum. Le texte est extrait puis indexé."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" icon={<Upload />} disabled={!file || tooBig} loading={upload.isPending} onClick={() => upload.mutate()}>
            Importer
          </Button>
        </>
      }
    >
      <div className="stack">
        <label className="ox-file">
          <Upload size={22} color="var(--primary)" />
          <span className="strong small">{file ? file.name : "Choisir un fichier"}</span>
          <span className="muted xs">{file ? `${num(file.size / 1024, 0)} Ko` : ".pdf, .docx, .md, .txt"}</span>
          <input
            ref={input}
            type="file"
            accept=".pdf,.docx,.md,.txt"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
            }}
          />
        </label>
        {tooBig && <Callout tone="danger">Fichier trop volumineux (10 Mo maximum).</Callout>}
        <div className="form-grid">
          <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS.map((k) => ({ value: k, label: cap(k) }))} />
          <Input label="Titre" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nom du fichier par défaut" />
          <Input fieldClassName="full" label="Étiquettes" value={tags} onChange={(e) => setTags(e.target.value)} hint="Séparées par des virgules." />
        </div>
        <Callout tone="info">Un PDF scanné (image) ne contient pas de texte exploitable : utilisez un PDF texte ou collez le contenu.</Callout>
        <FormError error={upload.error} />
      </div>
    </Modal>
  );
}

/* ================================================================== recherche */
function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((p, i) =>
        i % 2 ? (
          <mark key={i} className="ox-mark">
            {p}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

const RRF_MAX = 2 / 61; // premier rang dans les deux listes (k = 60)

function HitCard({ h, n, active }: { h: Hit; n?: number; active?: boolean }) {
  return (
    <div className={active ? "ox-source animate-in is-active" : "ox-source animate-in"} id={n ? `kb-source-${n}` : undefined}>
      <div className="spread" style={{ flexWrap: "wrap" }}>
        <span className="row" style={{ minWidth: 0 }}>
          {n !== undefined && <span className="citation">{n}</span>}
          <Link to={`/connaissances/${h.docId}`} className="strong small truncate">
            {h.docTitle}
          </Link>
          <Badge tone="outline">{cap(h.docKind)}</Badge>
        </span>
        {h.keywordMatch && <Badge tone="info">Mots-clés trouvés</Badge>}
      </div>
      {h.heading && <div className="muted xs" style={{ marginTop: 4 }}>{h.heading}</div>}
      <div className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>
        <Highlighted text={h.text} terms={h.highlights} />
      </div>
      <div className="ox-meters" style={{ marginTop: 10 }}>
        <Meter label="Similarité vectorielle" value={Math.max(0, h.similarity) * 100} display={num(h.similarity, 2)} tone="muted" title="Cosinus entre la question et le passage (sens)." />
        <Meter label="Score fusionné (RRF)" value={(h.rrf / RRF_MAX) * 100} display={num(h.rrf * 1000, 1)} title="Fusion par rang réciproque des deux classements (× 1000)." />
      </div>
      <div className="faint xs" style={{ marginTop: 6 }}>
        Modèle : {h.embeddingModel}
      </div>
    </div>
  );
}

function SearchTester() {
  const [query, setQuery] = useState("");
  const [k, setK] = useState("5");
  const search = useApiMutation<{ query: string; results: Hit[] }, { query: string; k: number }>("post", "/knowledge/search");
  return (
    <div className="stack">
      <Card>
        <form
          className="row-wrap"
          style={{ alignItems: "flex-end" }}
          onSubmit={(e) => {
            e.preventDefault();
            search.mutate({ query: query.trim(), k: Number(k) });
          }}
        >
          <Input
            fieldClassName="grow"
            label="Requête"
            value={query}
            maxLength={500}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ex. délai de migration vers le cloud"
          />
          <Select label="Résultats" value={k} onChange={(e) => setK(e.target.value)} options={["3", "5", "10", "20"]} />
          <Button type="submit" variant="primary" icon={<Search />} disabled={query.trim().length < 2} loading={search.isPending}>
            Rechercher
          </Button>
        </form>
        <p className="muted xs" style={{ marginTop: 10 }}>
          Recherche hybride : similarité vectorielle (sens) et recherche plein texte en français (mots), fusionnées par rang réciproque. Un passage est retenu s'il
          dépasse le seuil de similarité ou s'il contient les mots cherchés. C'est cette recherche qui fournit les sources [n] des messages.
        </p>
      </Card>
      <FormError error={search.error} />
      {search.data &&
        (search.data.results.length === 0 ? (
          <Card>
            <EmptyState icon={<Search />} title="Aucun passage pertinent">
              Aucun passage ne dépasse le seuil de similarité ni ne contient ces mots. L'IA n'aurait aucune source à citer.
            </EmptyState>
          </Card>
        ) : (
          <div className="stack-sm">
            {search.data.results.map((h, i) => (
              <HitCard key={h.chunkId} h={h} n={i + 1} />
            ))}
          </div>
        ))}
    </div>
  );
}

/* ================================================================== question */
function AskPanel() {
  const llm = useLlmAvailable();
  const [question, setQuestion] = useState("");
  const [active, setActive] = useState<number | null>(null);
  const ask = useApiMutation<Answer, { question: string }>("post", "/knowledge/ask");
  const a = ask.data;
  const sources = useMemo(() => (a?.sources ?? []).map((s, i) => ({ ...s, n: s.n ?? i + 1 })), [a]);
  const cites = useMemo(() => new Map<number, CiteInfo>(sources.map((s) => [s.n, { title: s.docTitle, detail: s.text }])), [sources]);
  const unknown = a?.answer.startsWith("Je ne sais pas");
  const focus = (n: number) => {
    setActive(n);
    document.getElementById(`kb-source-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  return (
    <div className="stack">
      <Card>
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate({ question: question.trim() });
          }}
        >
          <Textarea
            label="Question"
            rows={3}
            maxLength={1000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ex. Combien de temps dure une migration cloud ?"
          />
          <div className="spread" style={{ flexWrap: "wrap" }}>
            <span className="muted xs">
              {llm === false
                ? "IA générative non configurée : la réponse est extraite telle quelle de la source la plus proche, ou « Je ne sais pas »."
                : "L'IA répond uniquement à partir des passages trouvés, en citant [n] après chaque affirmation."}
            </span>
            <Button type="submit" variant="gradient" icon={<Sparkles />} disabled={question.trim().length < 3} loading={ask.isPending}>
              Demander
            </Button>
          </div>
        </form>
      </Card>
      <FormError error={ask.error} />
      {a && (
        <div className="grid-2 animate-in" style={{ alignItems: "start" }}>
          <Card title="Réponse" actions={<MethodBadge method={a.method} model={a.model} simulation={a.method === "extractive"} />}>
            <div className="stack">
              {a.notice && <Callout tone="warning">{a.notice}</Callout>}
              <div className={unknown ? "muted" : "ox-answer"}>
                <CitedText text={a.answer} cites={cites} active={active} onCite={focus} />
              </div>
              {unknown && <p className="muted xs">Réponse volontairement prudente : la base ne contient pas d'information suffisante. Ajoutez un document pour combler ce manque.</p>}
            </div>
          </Card>
          <div className="stack-sm">
            <div className="ox-section-title">Sources consultées ({sources.length})</div>
            {sources.length === 0 && <p className="muted small">Aucun passage pertinent dans la base.</p>}
            {sources.map((s) => (
              <div key={s.chunkId} onMouseEnter={() => setActive(s.n)}>
                <HitCard h={s} n={s.n} active={active === s.n} />
              </div>
            ))}
          </div>
        </div>
      )}
      {!a && !ask.isPending && (
        <Card>
          <EmptyState icon={<MessageCircleQuestion />} title="Interrogez votre base">
            Vérifiez ce que l'IA sait de vos offres avant de l'utiliser dans les messages.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
