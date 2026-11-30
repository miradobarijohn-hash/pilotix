import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Layers, Sparkles, Square } from "lucide-react";
import { streamEvents, type ApiError } from "../../api/client";
import { useApi, useApiMutation, useInvalidate } from "../../api/hooks";
import { Badge, Button, Callout, Card, EmptyState, FormError, Input, Progress, Select, Skeleton, StatusBadge } from "../../components/ui";
import { IMAGES } from "../../lib/images";
import { num, plural } from "../../lib/format";
import {
  AccountMultiPicker,
  AccountPicker,
  CHANNELS,
  CitedText,
  ContactSelect,
  LANGUAGES,
  LENGTHS,
  MethodBadge,
  QualityPanel,
  TONES,
  citeMap,
  useLlmAvailable,
  type AccountLite,
  type JobOut,
  type OutreachMessage,
} from "./shared";

type KbDoc = { id: string; title: string; kind: string; indexStatus: string };
type Options = { channel: string; tone: string; length: string; language: string; offerText: string };
const DEFAULT_OPTIONS: Options = { channel: "email", tone: "direct", length: "moyen", language: "fr", offerText: "" };

/** Options communes à la rédaction unitaire et en lot. */
function OptionFields({ value, onChange }: { value: Options; onChange: (o: Options) => void }) {
  const set = (k: keyof Options) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="form-grid">
      <Select label="Canal" value={value.channel} onChange={set("channel")} options={CHANNELS} />
      <Select label="Ton" value={value.tone} onChange={set("tone")} options={TONES} />
      <Select label="Longueur" value={value.length} onChange={set("length")} options={LENGTHS} />
      <Select label="Langue" value={value.language} onChange={set("language")} options={LANGUAGES} />
      <Input
        fieldClassName="full"
        label="Offre à mettre en avant"
        value={value.offerText}
        maxLength={300}
        onChange={set("offerText")}
        placeholder="Par défaut : l'offre attendue du compte"
        hint="Texte libre (300 caractères) : sert aussi à chercher les sources dans la base de connaissances."
      />
    </div>
  );
}

/* ================================================================== rédaction unitaire */
export function Composer() {
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const [params] = useSearchParams();
  const llm = useLlmAvailable();
  const presetId = params.get("accountId");
  const preset = useApi<AccountLite>(presetId ? `/accounts/${presetId}` : null);
  const [account, setAccount] = useState<AccountLite | null>(null);
  const [contactId, setContactId] = useState("");
  const [opts, setOpts] = useState<Options>(DEFAULT_OPTIONS);
  const [variants, setVariants] = useState("1");
  const [docIds, setDocIds] = useState<string[]>([]);
  const docs = useApi<{ items: KbDoc[] }>("/knowledge/docs", undefined, { staleTime: 60_000 });

  const [phase, setPhase] = useState<"idle" | "streaming" | "done" | "error">("idle");
  const [text, setText] = useState("");
  const [simulated, setSimulated] = useState(false);
  const [results, setResults] = useState<OutreachMessage[]>([]);
  const [streamError, setStreamError] = useState<Error | null>(null);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (preset.data && !account) setAccount(preset.data);
    // le compte prérempli ne s'applique qu'une fois
  }, [preset.data]);
  useEffect(() => () => stop.current?.(), []);

  const generate = useApiMutation<OutreachMessage[], Record<string, unknown>>("post", "/messages/generate", {
    invalidate: ["/messages", "/dashboard"],
    success: (r) => (r.length > 1 ? `${r.length} variantes enregistrées en brouillon` : "Brouillon enregistré"),
    onSuccess: (r) => {
      setResults(r);
      setPhase("done");
    },
    onError: () => setPhase("error"),
  });

  const streamMode = variants === "1" && docIds.length === 0;
  const busy = phase === "streaming" || generate.isPending;

  const run = () => {
    if (!account) return;
    setResults([]);
    setText("");
    setSimulated(false);
    setStreamError(null);
    if (!streamMode) {
      setPhase("streaming");
      generate.mutate({
        accountId: account.id,
        contactId: contactId || null,
        channel: opts.channel,
        tone: opts.tone,
        language: opts.language,
        length: opts.length,
        offerText: opts.offerText.trim() || null,
        variants: ["A", "B", "C"].slice(0, Number(variants)),
        offerDocIds: docIds,
      });
      return;
    }
    setPhase("streaming");
    let finished = false;
    stop.current = streamEvents(
      "/messages/generate/stream",
      {
        accountId: account.id,
        contactId: contactId || undefined,
        channel: opts.channel,
        tone: opts.tone,
        language: opts.language,
        length: opts.length,
        offerText: opts.offerText.trim() || undefined,
      },
      (event, data) => {
        if (event === "delta") {
          const d = data as { text: string; simulation?: boolean };
          setText((t) => t + d.text);
          if (d.simulation) setSimulated(true);
        } else if (event === "done") {
          finished = true;
          setResults([data as OutreachMessage]);
          setPhase("done");
          invalidate(["/messages", "/dashboard"]);
        }
      },
      (err) => {
        stop.current = null;
        if (err) {
          setStreamError(err as Error);
          setPhase("error");
        } else if (!finished) {
          setStreamError(new Error("La génération s'est interrompue avant la fin : aucun brouillon n'a été enregistré. Réessayez."));
          setPhase("error");
        }
      },
    );
  };

  const cancel = () => {
    stop.current?.();
    stop.current = null;
    setPhase("idle");
  };

  const offerDocs = (docs.data?.items ?? []).filter((d) => d.kind !== "objection" && d.kind !== "FAQ");
  const err = (streamError as ApiError | null) ?? generate.error;

  return (
    <div className="ox-compose">
      <Card title="Paramètres" subtitle="L'IA s'appuie sur la fiche du compte, son signal d'achat le plus fort et la base de connaissances.">
        <div className="stack">
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              Compte <span className="req">*</span>
            </div>
            {presetId && preset.isLoading && !account ? (
              <Skeleton height={48} />
            ) : (
              <AccountPicker
                value={account}
                onChange={(a) => {
                  setAccount(a);
                  setContactId("");
                }}
              />
            )}
          </div>
          {account && (
            <>
              <ContactSelect account={account} value={contactId} onChange={setContactId} />
              {(account.needSummary || account.expectedOffer) && (
                <div className="small muted">
                  {account.needSummary && (
                    <div>
                      <b>Besoin :</b> {account.needSummary}
                    </div>
                  )}
                  {account.expectedOffer && (
                    <div>
                      <b>Offre attendue :</b> {account.expectedOffer}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          <OptionFields value={opts} onChange={setOpts} />
          <Select
            label="Nombre de versions"
            value={variants}
            onChange={(e) => setVariants(e.target.value)}
            options={[
              { value: "1", label: "Une version (affichage en direct)" },
              { value: "2", label: "Deux variantes (A et B)" },
              { value: "3", label: "Trois variantes (A, B et C)" },
            ]}
          />
          <details className="ox-details">
            <summary>
              Restreindre les sources {docIds.length > 0 && <Badge tone="primary">{docIds.length}</Badge>}
            </summary>
            <div className="ox-picker">
              <div className="ox-picker-list" style={{ maxHeight: 200 }}>
                {offerDocs.map((d) => (
                  <label key={d.id} className="ox-pick" aria-checked={docIds.includes(d.id)}>
                    <input
                      type="checkbox"
                      checked={docIds.includes(d.id)}
                      onChange={(e) => setDocIds(e.target.checked ? [...docIds, d.id] : docIds.filter((x) => x !== d.id))}
                    />
                    <span className="grow small truncate">{d.title}</span>
                    <Badge tone="outline">{d.kind}</Badge>
                  </label>
                ))}
              </div>
            </div>
            <p className="muted xs" style={{ marginTop: 6 }}>
              Sans sélection, les passages les plus pertinents de toute la base sont utilisés.
            </p>
          </details>
          {!streamMode && <p className="muted xs">Plusieurs variantes ou des sources restreintes : génération en une fois, sans affichage progressif.</p>}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            {phase === "streaming" && streamMode && (
              <Button icon={<Square />} onClick={cancel}>
                Arrêter
              </Button>
            )}
            <Button variant="gradient" icon={<Sparkles />} onClick={run} loading={busy} disabled={!account}>
              {phase === "done" ? "Régénérer" : "Générer"}
            </Button>
          </div>
        </div>
      </Card>

      <div className="stack">
        {llm === false && (
          <Callout tone="warning" title="IA générative non configurée">
            Le texte est assemblé par un modèle de phrases à partir des données du compte et des sources (simulation signalée). La qualité et les
            garde-fous s'appliquent de la même façon.
          </Callout>
        )}
        {phase === "idle" && results.length === 0 && (
          <Card>
            <EmptyState image={IMAGES.outreach} title="Rédigez un message personnalisé">
              Choisissez un compte puis lancez la génération. Le brouillon est enregistré avec ses sources et son score de qualité ; rien n'est envoyé sans votre
              validation.
            </EmptyState>
          </Card>
        )}
        {phase === "streaming" && (
          <Card
            title={
              <span className="row">
                <span className="live-dot" /> Rédaction en cours…
              </span>
            }
            actions={simulated ? <MethodBadge method="template" simulation /> : undefined}
          >
            {streamMode ? (
              <div className="ox-paper ox-stream">
                <CitedText text={text} streaming />
              </div>
            ) : (
              <div className="stack-sm">
                <Skeleton height={16} width="60%" />
                <Skeleton height={140} />
              </div>
            )}
          </Card>
        )}
        {phase === "error" && err && (
          <Callout tone="danger" title="Génération impossible">
            {(err as Partial<ApiError>).userMessage ?? err.message}
          </Callout>
        )}
        {phase === "done" && (
          <div className={results.length > 1 ? "grid-2" : "stack"} style={{ alignItems: "start" }}>
            {results.map((m) => (
              <GeneratedCard key={m.id} message={m} onOpen={() => navigate({ pathname: `/messages/${m.id}`, search: `?onglet=rediger` })} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function GeneratedCard({ message: m, onOpen }: { message: OutreachMessage; onOpen: () => void }) {
  const cites = useMemo(() => citeMap(m.citations), [m.citations]);
  return (
    <Card
      className="animate-in"
      title={m.variant ? `Variante ${m.variant}` : "Brouillon enregistré"}
      subtitle={<MethodBadge method={m.generationMethod} model={m.model} simulation={m.simulation} />}
      actions={<StatusBadge status={m.status} />}
      footer={
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button variant="primary" iconRight={<ArrowRight />} onClick={onOpen}>
            Relire, modifier et valider
          </Button>
        </div>
      }
    >
      <div className="stack">
        <div className="ox-paper">
          {m.subject && <div className="ox-subject">{m.subject}</div>}
          <CitedText text={m.body} cites={cites} />
        </div>
        {cites.size > 0 && (
          <div className="small">
            <div className="ox-section-title">Sources</div>
            {[...cites.entries()].map(([n, c]) => (
              <div key={n} className="row" style={{ marginBottom: 4 }}>
                <span className="citation">{n}</span>
                <span className="truncate">{c.title}</span>
                {c.verified === false && <Badge tone="danger">Non vérifiée</Badge>}
              </div>
            ))}
          </div>
        )}
        <QualityPanel quality={m.quality} compact />
      </div>
    </Card>
  );
}

/* ================================================================== génération en lot */
export function BatchPanel({ onOpenQueue }: { onOpenQueue: () => void }) {
  const invalidate = useInvalidate();
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [opts, setOpts] = useState<Options>(DEFAULT_OPTIONS);
  const [jobId, setJobId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const start = useApiMutation<JobOut, Record<string, unknown>>("post", "/messages/generate-batch", {
    success: "Génération en lot lancée",
    onSuccess: (j) => {
      setJobId(j.id);
      setStartedAt(Date.now());
    },
  });
  const job = useApi<JobOut>(jobId ? `/jobs/${jobId}` : null, undefined, {
    refetchInterval: (q) => (q.state.data && ["done", "failed", "error"].includes(q.state.data.status) ? false : 1500),
  });
  const status = job.data?.status;
  useEffect(() => {
    if (status === "done") invalidate(["/messages", "/dashboard"]);
  }, [status]);

  const result = job.data?.result as { created?: number; skipped?: string[] } | null | undefined;
  const running = !!jobId && status !== "done" && status !== "failed" && status !== "error";
  const stalled = status === "queued" && job.dataUpdatedAt - startedAt > 20_000;

  return (
    <div className="ox-compose">
      <Card title="Options" subtitle="Un message par compte, adressé au contact principal.">
        <div className="stack">
          <OptionFields value={opts} onChange={setOpts} />
          <Callout tone="info">
            Les messages générés passent directement « à valider » dans la file de relecture, classés par score de qualité. Aucun n'est envoyé
            automatiquement.
          </Callout>
          <FormError error={start.error} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Button
              variant="gradient"
              icon={<Layers />}
              disabled={selected.size === 0 || running}
              loading={start.isPending}
              onClick={() =>
                start.mutate({
                  accountIds: [...selected.keys()],
                  channel: opts.channel,
                  tone: opts.tone,
                  language: opts.language,
                  length: opts.length,
                  offerText: opts.offerText.trim() || null,
                })
              }
            >
              Générer {selected.size > 0 ? plural(selected.size, "message") : "les messages"}
            </Button>
          </div>
        </div>
      </Card>
      <div className="stack">
        {jobId && (
          <Card
            title="Progression"
            actions={status ? <StatusBadge status={status} /> : undefined}
            className="animate-in"
            footer={
              status === "done" ? (
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <Button variant="ghost" onClick={() => setJobId(null)}>
                    Nouveau lot
                  </Button>
                  <Button variant="primary" iconRight={<ArrowRight />} onClick={onOpenQueue}>
                    Ouvrir la file de validation
                  </Button>
                </div>
              ) : undefined
            }
          >
            {job.data ? (
              <div className="stack-sm">
                <Progress value={job.data.progress} max={job.data.total || selected.size || 1} gradient label="Progression" />
                <div className="muted small">
                  {status === "queued" ? "En file d'attente…" : `${num(job.data.progress)} / ${num(job.data.total || selected.size)} comptes traités`}
                </div>
                {stalled && (
                  <Callout tone="warning" title="Le lot n'a pas encore démarré">
                    Le service de tâches de fond ne semble pas actif. Le lot reste enregistré et sera traité dès son démarrage ; en attendant, vous pouvez rédiger
                    les messages un par un.
                  </Callout>
                )}
                {status === "done" && result && (
                  <Callout tone="success" title={`${plural(result.created ?? 0, "message généré", "messages générés")}`}>
                    {result.skipped?.length ? `${plural(result.skipped.length, "compte ignoré")} (hors de votre portefeuille ou introuvable).` : "Tous les comptes ont été traités."}
                  </Callout>
                )}
                {(status === "failed" || status === "error") && <Callout tone="danger" title="Échec de la génération">{job.data.error ?? "Erreur inconnue."}</Callout>}
              </div>
            ) : (
              <Skeleton height={40} />
            )}
          </Card>
        )}
        <Card title="Comptes à prospecter" subtitle="100 comptes maximum par lot, triés par score.">
          <AccountMultiPicker selected={selected} onChange={setSelected} max={100} />
        </Card>
      </div>
    </div>
  );
}

