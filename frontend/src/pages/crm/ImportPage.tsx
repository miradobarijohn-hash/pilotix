import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, FileSpreadsheet, RotateCcw, Upload, XCircle } from "lucide-react";
import { useApi, useApiMutation, useInvalidate } from "../../api/hooks";
import { api, type ApiError } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  Checkbox,
  Chips,
  DataTable,
  EmptyState,
  FormError,
  Input,
  PageHeader,
  Progress,
  Select,
  Stat,
  Textarea,
  type Column,
} from "../../components/ui";
import { cx, num, plural } from "../../lib/format";
import { BASES, useTeam, type Job } from "./shared";
import "./crm.css";

/** Champs cibles reconnus par l'import (services/importer.py). */
const TARGETS: { value: string; label: string }[] = [
  { value: "name", label: "Entreprise (raison sociale)" },
  { value: "first_name", label: "Prénom du contact" },
  { value: "last_name", label: "Nom du contact" },
  { value: "full_name", label: "Nom complet du contact" },
  { value: "job_title", label: "Fonction" },
  { value: "email", label: "E-mail" },
  { value: "phone", label: "Téléphone" },
  { value: "sector", label: "Secteur" },
  { value: "city", label: "Ville" },
  { value: "employees", label: "Effectif" },
  { value: "estimated_budget", label: "Budget estimé" },
  { value: "website", label: "Site web" },
  { value: "need_summary", label: "Besoin" },
  { value: "expected_offer", label: "Offre envisagée" },
  { value: "linkedin_url", label: "LinkedIn" },
  { value: "tags", label: "Étiquettes" },
];
const TARGET_LABEL = Object.fromEntries(TARGETS.map((t) => [t.value, t.label]));

type Row = { line: number; values: Record<string, string | number | string[] | null>; errors: string[]; warnings: string[]; duplicateOf: string | null };
type Preview = {
  columns: string[];
  mapping: Record<string, string | null>;
  rows: Row[];
  stats: { total: number; valid?: number; errors?: number; invalidEmails?: number; duplicates?: number; suppressed?: number };
  content: string | null;
};

const STEPS = ["Fichier", "Colonnes", "Vérification", "Import"];

export default function ImportPage() {
  const navigate = useNavigate();
  const { canWrite, isManager, user } = useAuth();
  const team = useTeam();
  const invalidate = useInvalidate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState("");
  const [over, setOver] = useState(false);
  const [source, setSource] = useState("");
  const [basis, setBasis] = useState<string>("intérêt légitime");
  const [owner, setOwner] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [filter, setFilter] = useState<"all" | "valid" | "errors">("all");
  const [includeErrors, setIncludeErrors] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);

  const analyze = useMutation<Preview, ApiError, { mapping?: Record<string, string | null> }>({
    mutationFn: ({ mapping: m }) => {
      const form = new FormData();
      if (preview?.content) form.append("content", preview.content);
      else if (file) form.append("file", file);
      else form.append("content", pasted);
      if (m) form.append("mapping", JSON.stringify(m));
      return api.upload<Preview>("/accounts/import/preview", form);
    },
    onSuccess: (p) => {
      setPreview(p);
      setMapping(p.mapping);
    },
  });

  const run = useApiMutation<Job, Record<string, unknown>>("post", "/accounts/import", {
    success: "Import lancé : la création des fiches se fait en arrière-plan.",
    onSuccess: (j) => {
      setJobId(j.id);
      setStartedAt(Date.now());
      setStep(3);
    },
  });

  const job = useApi<Job>(jobId ? `/jobs/${jobId}` : null, undefined, {
    refetchInterval: (q) => (q.state.data && ["done", "failed"].includes(q.state.data.status) ? false : 1000),
  });
  const finished = job.data?.status === "done";
  // Une tâche restée « en file » longtemps signale en général que le service de tâches de fond est arrêté.
  const stuck = job.data?.status === "queued" && job.dataUpdatedAt - startedAt > 20_000;
  useEffect(() => {
    if (finished) invalidate(["/accounts", "/dashboard"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setFile(f);
    setPasted("");
    setPreview(null);
    if (!source) setSource(`Import ${f.name.replace(/\.[^.]+$/, "")}`.slice(0, 80));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    pick(e.dataTransfer.files?.[0]);
  };

  const startAnalysis = () => analyze.mutate({}, { onSuccess: (p) => p.columns.length && setStep(1) });
  const mappedName = Object.values(mapping).includes("name");
  const stats = preview?.stats;
  const importable = includeErrors ? stats?.total ?? 0 : stats?.valid ?? 0;

  const rows = useMemo(() => {
    const all = preview?.rows ?? [];
    return filter === "valid" ? all.filter((r) => !r.errors.length) : filter === "errors" ? all.filter((r) => r.errors.length) : all;
  }, [preview, filter]);

  const columns: Column<Row>[] = [
    { key: "line", header: "Ligne", width: 64, render: (r) => <span className="mono xs">{r.line}</span> },
    {
      key: "name",
      header: "Entreprise",
      render: (r) => (
        <div>
          <div className="cell-main">{String(r.values.name ?? "—")}</div>
          <div className="cell-sub">{[r.values.sector, r.values.city].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact",
      hideBelow: 900,
      render: (r) => (
        <div>
          <div className="small">{[r.values.first_name, r.values.last_name].filter(Boolean).join(" ") || "—"}</div>
          <div className="cell-sub">{String(r.values.email ?? "")}</div>
        </div>
      ),
    },
    {
      key: "check",
      header: "Contrôle",
      render: (r) =>
        r.errors.length ? (
          <div className="stack-sm" style={{ gap: 2 }}>
            {r.errors.map((e) => (
              <span key={e} className="xs text-danger row" style={{ gap: 4 }}><XCircle size={12} /> {e}</span>
            ))}
          </div>
        ) : r.warnings.length ? (
          <span className="xs text-warning row" style={{ gap: 4 }}><AlertTriangle size={12} /> {r.warnings[0]}</span>
        ) : (
          <span className="xs text-success row" style={{ gap: 4 }}><CheckCircle2 size={12} /> Prêt</span>
        ),
    },
  ];

  if (!canWrite)
    return (
      <EmptyState title="Import réservé" action={<ButtonLink to="/prospects">Retour aux prospects</ButtonLink>}>
        Votre rôle ne permet pas d'importer des prospects.
      </EmptyState>
    );

  const pct = job.data && job.data.total ? (job.data.progress / job.data.total) * 100 : finished ? 100 : 5;
  const result = job.data?.result as { created?: number; skipped?: number } | undefined;

  return (
    <div className="stack" style={{ gap: 16, maxWidth: 1100 }}>
      <PageHeader
        title="Importer des prospects"
        breadcrumbs={[{ label: "Prospects", to: "/prospects" }, { label: "Import" }]}
        subtitle="Fichier CSV (séparateur virgule, point-virgule ou tabulation), 2 Mo et 5 000 lignes au plus. Chaque ligne est contrôlée avant création."
      />

      <ol className="crm-steps" aria-label="Étapes">
        {STEPS.map((s, i) => (
          <li key={s} className={cx("crm-step", i === step && "active", i < step && "done")} aria-current={i === step ? "step" : undefined}>
            <span className="dot">{i < step ? "✓" : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Card title="1. Choisir le fichier" subtitle="Les colonnes sont reconnues automatiquement (entreprise, prénom, e-mail, secteur, ville, effectif, budget…).">
          <div className="stack">
            <div
              className={cx("crm-drop", over && "over")}
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
            >
              <FileSpreadsheet size={32} color="var(--primary)" />
              <div className="strong" style={{ marginTop: 8 }}>{file ? file.name : "Déposez votre fichier CSV ici"}</div>
              <div className="muted small">{file ? `${num(file.size / 1024, 1)} Ko · cliquez pour changer` : "ou cliquez pour parcourir"}</div>
              <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
            </div>
            {!file && (
              <Textarea
                label="Ou collez le contenu"
                rows={5}
                value={pasted}
                onChange={(e) => {
                  setPasted(e.target.value);
                  setPreview(null);
                }}
                placeholder={"Entreprise;Prénom;Nom;E-mail;Secteur;Ville\nSociété Exemple;Hery;Rakoto;hery@exemple.mg;Commerce;Antananarivo"}
                className="mono"
              />
            )}
            <div className="form-grid">
              <Input label="Source des données" required value={source} onChange={(e) => setSource(e.target.value)} placeholder="Ex. Salon Tech Mada 2026" hint="Enregistrée comme origine et comme source du consentement." maxLength={80} />
              <Select label="Base légale" value={basis} onChange={(e) => setBasis(e.target.value)} options={[...BASES]} />
              {isManager && (
                <Select
                  label="Attribuer à"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  options={team.sellers.map((u) => ({ value: u.id, label: u.id === user?.id ? `${u.fullName} (moi)` : u.fullName }))}
                  placeholder="Moi-même"
                />
              )}
            </div>
            <FormError error={analyze.error} />
            {analyze.data && !analyze.data.columns.length && <Callout tone="warning">Le fichier semble vide : aucune colonne n'a été trouvée.</Callout>}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button variant="primary" iconRight={<ArrowRight />} disabled={(!file && !pasted.trim()) || source.trim().length < 2} loading={analyze.isPending} onClick={startAnalysis}>
                Analyser le fichier
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step === 1 && preview && (
        <Card
          title="2. Associer les colonnes"
          subtitle={`${plural(preview.columns.length, "colonne")} détectée${preview.columns.length > 1 ? "s" : ""}, ${plural(preview.stats.total, "ligne")}. Vérifiez la correspondance proposée.`}
        >
          <div className="stack">
            <div className="crm-mapping">
              {preview.columns.map((c) => {
                const sample = preview.rows.find((r) => r.values[mapping[c] ?? ""] != null)?.values[mapping[c] ?? ""];
                return (
                  <div key={c} className={cx("crm-box stack-sm", !mapping[c] && "muted")} style={{ gap: 6 }}>
                    <div className="spread">
                      <span className="strong small truncate" title={c}>{c}</span>
                      {mapping[c] ? <Badge tone="success">associée</Badge> : <Badge tone="outline">ignorée</Badge>}
                    </div>
                    <Select
                      aria-label={`Champ pour la colonne ${c}`}
                      value={mapping[c] ?? ""}
                      onChange={(e) => setMapping((m) => ({ ...m, [c]: e.target.value || null }))}
                      options={TARGETS}
                      placeholder="Ignorer cette colonne"
                    />
                    {sample != null && <span className="xs muted truncate">Exemple : {Array.isArray(sample) ? sample.join(", ") : String(sample)}</span>}
                  </div>
                );
              })}
            </div>
            {!mappedName && <Callout tone="danger">Associez une colonne au champ « {TARGET_LABEL.name} » : c'est le seul champ obligatoire.</Callout>}
            <FormError error={analyze.error} />
            <div className="spread">
              <Button icon={<ArrowLeft />} onClick={() => setStep(0)}>Retour</Button>
              <Button
                variant="primary"
                iconRight={<ArrowRight />}
                disabled={!mappedName}
                loading={analyze.isPending}
                onClick={() => analyze.mutate({ mapping }, { onSuccess: () => setStep(2) })}
              >
                Contrôler les lignes
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step === 2 && preview && stats && (
        <>
          <div className="grid-4">
            <Stat label="Lignes lues" value={num(stats.total)} />
            <Stat label="Prêtes à importer" value={<span className="text-success">{num(stats.valid ?? 0)}</span>} />
            <Stat label="Doublons probables" value={num(stats.duplicates ?? 0)} foot="dans le fichier ou déjà en base" />
            <Stat label="E-mails invalides ou exclus" value={num((stats.invalidEmails ?? 0) + (stats.suppressed ?? 0))} />
          </div>
          <Card
            flush
            title="3. Vérifier avant import"
            subtitle={preview.rows.length < stats.total ? `Aperçu des ${preview.rows.length} premières lignes ; le contrôle porte sur tout le fichier.` : "Contrôle ligne par ligne."}
            actions={
              <Chips
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "Toutes" },
                  { value: "valid", label: "Prêtes" },
                  { value: "errors", label: "En erreur", count: stats.errors ?? 0 },
                ]}
              />
            }
          >
            <div style={{ marginTop: 12 }}>
              <DataTable columns={columns} rows={rows} rowKey={(r) => String(r.line)} compact empty={<EmptyState title="Aucune ligne dans ce filtre" />} />
            </div>
          </Card>
          <div className="card stack-sm" style={{ padding: 16 }}>
            {(stats.errors ?? 0) > 0 && (
              <Checkbox
                label={`Importer aussi les ${plural(stats.errors ?? 0, "ligne")} en erreur (déconseillé : doublons et adresses invalides seraient créés)`}
                checked={includeErrors}
                onChange={(e) => setIncludeErrors(e.target.checked)}
              />
            )}
            <FormError error={run.error} />
            <div className="spread">
              <Button icon={<ArrowLeft />} onClick={() => setStep(1)}>Modifier les colonnes</Button>
              <Button
                variant="gradient"
                icon={<Upload />}
                disabled={!importable}
                loading={run.isPending}
                onClick={() =>
                  run.mutate({ content: preview.content, mapping, source: source.trim(), basis, ownerId: owner || null, includeErrors })
                }
              >
                Importer {plural(importable, "prospect")}
              </Button>
            </div>
            {!preview.content && <Callout tone="danger">Le contenu du fichier n'a pas été conservé par le serveur : recommencez l'analyse.</Callout>}
          </div>
        </>
      )}

      {step === 3 && (
        <Card title="4. Import">
          {job.error ? (
            <Callout tone="danger" title="Suivi impossible">{job.error.userMessage}</Callout>
          ) : job.data?.status === "failed" ? (
            <Callout tone="danger" title="L'import a échoué">{job.data.error ?? "Erreur inconnue."} Aucune donnée partielle n'est conservée si l'erreur est survenue avant la création.</Callout>
          ) : finished ? (
            <div className="stack animate-in" style={{ alignItems: "flex-start" }}>
              <Callout tone="success" title="Import terminé">
                {plural(result?.created ?? 0, "prospect créé", "prospects créés")}, {plural(result?.skipped ?? 0, "ligne ignorée", "lignes ignorées")}. Les scores ont été calculés.
              </Callout>
              <div className="row-wrap">
                <Button variant="primary" iconRight={<ArrowRight />} onClick={() => navigate("/prospects?sort=-createdAt")}>
                  Voir les prospects importés
                </Button>
                <Button
                  icon={<RotateCcw />}
                  onClick={() => {
                    setStep(0);
                    setFile(null);
                    setPasted("");
                    setPreview(null);
                    setJobId(null);
                    setIncludeErrors(false);
                  }}
                >
                  Importer un autre fichier
                </Button>
              </div>
            </div>
          ) : (
            <div className="stack-sm">
              <div className="spread small">
                <span>{job.data?.status === "running" ? "Création des fiches et calcul des scores…" : "En file d'attente…"}</span>
                <span className="num">{job.data ? `${num(job.data.progress)} / ${num(job.data.total || importable)}` : ""}</span>
              </div>
              <Progress value={pct} gradient label="Progression de l'import" />
              <span className="muted xs">Vous pouvez quitter cette page : l'import continue en arrière-plan.</span>
              {stuck && (
                <Callout tone="warning" title="L'import n'a pas encore démarré">
                  La tâche attend toujours son tour. Si cela dure, le service de traitement en arrière-plan est peut-être arrêté : prévenez l'administrateur. Rien n'est perdu, l'import démarrera dès sa reprise.
                </Callout>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
