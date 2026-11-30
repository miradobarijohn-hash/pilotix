import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Building2,
  Clock3,
  Database,
  FileText,
  ImageUp,
  Mail,
  PlugZap,
  RefreshCw,
  Save,
  Sparkles,
  Target,
  Trash2,
  Upload,
} from "lucide-react";
import { api, type ApiError } from "../../api/client";
import { useApi, useApiMutation, useInvalidate } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  ErrorState,
  FormError,
  Input,
  KeyValues,
  Modal,
  PageHeader,
  Progress,
  Select,
  Skeleton,
  Textarea,
  confirm,
  toast,
  useTabParam,
} from "../../components/ui";
import { money, num } from "../../lib/format";
import { useJob, type Job } from "../insights/common";
import "./admin.css";

/* ---------- Types ---------- */
type Organization = {
  id: string;
  name: string;
  nif: string | null;
  stat: string | null;
  rcs: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  currency: string;
  taxRate: number;
  paymentTerms: string | null;
  footerNote: string | null;
  logoUrl: string | null;
};
type AiSettings = {
  minQuality: number;
  forbiddenWords: string[];
  brandRules: string;
  aiDisclosure: boolean;
  defaultLanguage: "fr" | "en" | "mg";
  temperature: number;
  maxLength: "court" | "moyen" | "long";
  maxMessagesPer14Days: number;
  llmJudge: boolean;
};
type DocumentSettings = { quoteApprovalAmount: number; maxDiscountPct: number; paymentTermsDays: number };
type ActionSettings = { averageDealValue: number | null };
type TimeSavedSettings = { manualMinutes: number; assistedMinutes: number };
type Settings = {
  organization: Organization;
  ai: AiSettings;
  documents: DocumentSettings;
  actions: ActionSettings;
  timeSaved: TimeSavedSettings;
  scoring: { method: string; weights: Record<string, number>; hotThreshold: number; warmThreshold: number } | null;
  sending: {
    provider: string;
    from: string;
    fromName: string;
    replyDomain: string;
    dailyCap: number;
    quota: { sentToday: number; prospectingSentToday: number; prospectingCap: number; providerDailyLimit: number };
  };
};
type Integration = { key: string; name: string; status: string; detail: string | null };

const SECTIONS: { key: string; label: string; icon: ReactNode }[] = [
  { key: "organisation", label: "Organisation", icon: <Building2 /> },
  { key: "ia", label: "IA et messages", icon: <Sparkles /> },
  { key: "documents", label: "Devis et factures", icon: <FileText /> },
  { key: "actions", label: "Actions et temps gagné", icon: <Clock3 /> },
  { key: "scoring", label: "Scoring", icon: <Target /> },
  { key: "envoi", label: "Envoi d'e-mails", icon: <Mail /> },
  { key: "integrations", label: "Intégrations", icon: <PlugZap /> },
  { key: "demo", label: "Données de démonstration", icon: <Database /> },
];

export default function SettingsPage() {
  const [section, setSection] = useTabParam("organisation", "section");
  const q = useApi<Settings>("/settings");
  const s = q.data;
  const active = SECTIONS.some((x) => x.key === section) ? section : "organisation";

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Paramètres" subtitle="Réglages de l'organisation, de l'IA, des documents et des intégrations. Chaque modification est tracée dans le journal d'audit." />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Sections des paramètres">
          {SECTIONS.map((x) => (
            <button key={x.key} type="button" aria-current={active === x.key} onClick={() => setSection(x.key)}>
              {x.icon}
              {x.label}
            </button>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}>
          {q.error && !s && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {!s && !q.error && <Skeleton height={420} />}
          {s && active === "organisation" && <OrganizationSection org={s.organization} />}
          {s && active === "ia" && <AiSection value={s.ai} />}
          {s && active === "documents" && <DocumentsSection value={s.documents} currency={s.organization.currency} />}
          {s && active === "actions" && <ActionsSection actions={s.actions} timeSaved={s.timeSaved} />}
          {s && active === "scoring" && <ScoringSection scoring={s.scoring} />}
          {s && active === "envoi" && <SendingSection sending={s.sending} />}
          {active === "integrations" && <IntegrationsSection />}
          {active === "demo" && <DemoSection />}
        </div>
      </div>
    </div>
  );
}

/** Pied de formulaire commun : annuler / enregistrer. */
function FormActions({ dirty, loading, onReset }: { dirty: boolean; loading: boolean; onReset: () => void }) {
  return (
    <div className="row" style={{ justifyContent: "flex-end", marginTop: 4 }}>
      <Button type="button" variant="ghost" disabled={!dirty} onClick={onReset}>
        Annuler
      </Button>
      <Button type="submit" variant="primary" icon={<Save size={15} />} disabled={!dirty} loading={loading}>
        Enregistrer
      </Button>
    </div>
  );
}

/** Formulaire lié à un objet de réglages : suit les données serveur, détecte les modifications. */
function useSectionForm<T extends object>(value: T) {
  const [form, setForm] = useState<T>(value);
  useEffect(() => setForm(value), [value]);
  const dirty = JSON.stringify(form) !== JSON.stringify(value);
  const set = (patch: Partial<T>) => setForm((f) => ({ ...f, ...patch }));
  return { form, set, dirty, reset: () => setForm(value) };
}

function useSectionSave<T>(section: string, label: string) {
  return useApiMutation<T, { body: T }>("put", `/settings/${section}`, {
    invalidate: ["/settings", "/dashboard"],
    success: `${label} : réglages enregistrés.`,
    silentError: true,
  });
}

const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\s/g, "").replace(",", ".")));

/* ---------- Organisation ---------- */
function OrganizationSection({ org }: { org: Organization }) {
  const { form, set, dirty, reset } = useSectionForm(org);
  const save = useApiMutation<Organization, { body: Partial<Organization> }>("patch", "/settings/organization", {
    invalidate: ["/settings"],
    success: "Informations de l'organisation enregistrées.",
    silentError: true,
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File) => {
    if (file.size > 10_000_000) return toast.error("Fichier trop volumineux", "10 Mo maximum.");
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "logos");
      const res = await api.upload<{ url: string }>("/files", fd);
      set({ logoUrl: res.url });
      toast.info("Logo téléversé", "Enregistrez pour l'appliquer aux devis et factures.");
    } catch (e) {
      toast.error("Téléversement impossible", (e as ApiError).userMessage ?? String(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { id: _id, ...rest } = form;
    void _id;
    const body: Partial<Organization> = {};
    (Object.keys(rest) as (keyof typeof rest)[]).forEach((k) => {
      if (rest[k] !== org[k]) (body as Record<string, unknown>)[k] = typeof rest[k] === "string" && (rest[k] as string).trim() === "" && k !== "name" ? null : rest[k];
    });
    save.mutate({ body });
  };
  const str = (k: keyof Organization) => (form[k] as string | null) ?? "";

  return (
    <Card title="Organisation" subtitle="Mentions légales reprises sur les devis, les factures et dans les e-mails.">
      <form className="stack" onSubmit={submit}>
        <FormError error={save.error} />
        <div className="row-wrap" style={{ gap: 14, alignItems: "center" }}>
          <div className="logo-preview">{form.logoUrl ? <img src={form.logoUrl} alt="Logo de l'organisation" /> : "Aucun logo"}</div>
          <div className="stack-sm">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <div className="row-wrap">
              <Button size="sm" icon={<ImageUp size={15} />} loading={uploading} onClick={() => fileRef.current?.click()}>
                {form.logoUrl ? "Remplacer le logo" : "Téléverser un logo"}
              </Button>
              {form.logoUrl && (
                <Button size="sm" variant="ghost" onClick={() => set({ logoUrl: null })}>
                  Retirer
                </Button>
              )}
            </div>
            <span className="xs muted">PNG, JPEG ou WebP, 10 Mo maximum. Le contenu réel du fichier est vérifié.</span>
          </div>
        </div>
        <div className="form-grid">
          <Input label="Raison sociale" required minLength={2} fieldClassName="full" value={form.name} onChange={(e) => set({ name: e.target.value })} error={save.error?.fieldError("name")} />
          <Input label="NIF" value={str("nif")} onChange={(e) => set({ nif: e.target.value })} hint="Numéro d'identification fiscale" />
          <Input label="STAT" value={str("stat")} onChange={(e) => set({ stat: e.target.value })} hint="Numéro statistique" />
          <Input label="RCS" value={str("rcs")} onChange={(e) => set({ rcs: e.target.value })} />
          <Input label="Téléphone" value={str("phone")} onChange={(e) => set({ phone: e.target.value })} />
          <Input label="Adresse" fieldClassName="full" value={str("address")} onChange={(e) => set({ address: e.target.value })} />
          <Input label="E-mail de contact" type="email" value={str("email")} onChange={(e) => set({ email: e.target.value })} error={save.error?.fieldError("email")} />
          <Input
            label="Devise"
            value={form.currency}
            maxLength={3}
            minLength={3}
            onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
            hint="Code ISO à 3 lettres (MGA pour l'ariary)"
          />
          <Input
            label="TVA (%)"
            type="number"
            min={0}
            max={100}
            step={0.1}
            value={String(form.taxRate)}
            onChange={(e) => set({ taxRate: Number(e.target.value) })}
            hint="Taux appliqué par défaut aux lignes de devis"
          />
          <Input label="Conditions de paiement" value={str("paymentTerms")} onChange={(e) => set({ paymentTerms: e.target.value })} />
          <Textarea label="Pied de page des documents" fieldClassName="full" rows={3} value={str("footerNote")} onChange={(e) => set({ footerNote: e.target.value })} />
        </div>
        <FormActions dirty={dirty} loading={save.isPending} onReset={reset} />
      </form>
    </Card>
  );
}

/* ---------- IA et messages ---------- */
function AiSection({ value }: { value: AiSettings }) {
  const { form, set, dirty, reset } = useSectionForm(value);
  const [words, setWords] = useState(value.forbiddenWords.join(", "));
  useEffect(() => setWords(value.forbiddenWords.join(", ")), [value]);
  const save = useSectionSave<AiSettings>("ai", "IA");
  const parsedWords = words
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);
  const wordsDirty = parsedWords.join("|") !== value.forbiddenWords.join("|");

  return (
    <Card title="IA et messages" subtitle="Règles appliquées à la rédaction assistée et au contrôle qualité avant validation humaine.">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ body: { ...form, forbiddenWords: parsedWords } });
        }}
      >
        <FormError error={save.error} />
        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="minq">Note de qualité minimale : <b className="num">{form.minQuality}</b>/100</label>
            <input id="minq" className="range" type="range" min={0} max={100} step={5} value={form.minQuality} onChange={(e) => set({ minQuality: Number(e.target.value) })} />
            <span className="field-hint">En dessous, le message est signalé et ne peut pas être envoyé sans retouche.</span>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="temp">Créativité (température) : <b className="num">{form.temperature.toFixed(1).replace(".", ",")}</b></label>
            <input id="temp" className="range" type="range" min={0} max={1.5} step={0.1} value={form.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} />
            <span className="field-hint">0 = formulations constantes ; au-delà de 1 = plus variées mais moins prévisibles.</span>
          </div>
          <Select
            label="Langue par défaut"
            value={form.defaultLanguage}
            onChange={(e) => set({ defaultLanguage: e.target.value as AiSettings["defaultLanguage"] })}
            options={[
              { value: "fr", label: "Français" },
              { value: "en", label: "Anglais" },
              { value: "mg", label: "Malgache" },
            ]}
          />
          <Select
            label="Longueur des messages"
            value={form.maxLength}
            onChange={(e) => set({ maxLength: e.target.value as AiSettings["maxLength"] })}
            options={[
              { value: "court", label: "Court" },
              { value: "moyen", label: "Moyen" },
              { value: "long", label: "Long" },
            ]}
          />
          <Input
            label="Messages maximum par contact sur 14 jours"
            type="number"
            min={1}
            max={20}
            value={String(form.maxMessagesPer14Days)}
            onChange={(e) => set({ maxMessagesPer14Days: Number(e.target.value) })}
            hint="Protège contre la sur-sollicitation ; au-delà, l'envoi est bloqué."
          />
          <Textarea
            label="Mots interdits"
            rows={2}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            hint={`Séparés par des virgules (${parsedWords.length}). Un message qui en contient est signalé.`}
          />
          <Textarea
            label="Règles de marque"
            fieldClassName="full"
            rows={4}
            maxLength={2000}
            value={form.brandRules}
            onChange={(e) => set({ brandRules: e.target.value })}
            placeholder="Ex. : vouvoyer, ne jamais promettre de délai, citer une source pour chaque chiffre…"
            hint="Consignes transmises au modèle de langage à chaque rédaction."
          />
        </div>
        <div className="stack-sm">
          <Checkbox label="Faire relire chaque message par une IA juge (note indépendante, nécessite un fournisseur configuré)" checked={form.llmJudge} onChange={(e) => set({ llmJudge: e.target.checked })} />
          <Checkbox label="Mentionner dans les messages qu'ils ont été rédigés avec l'aide d'une IA" checked={form.aiDisclosure} onChange={(e) => set({ aiDisclosure: e.target.checked })} />
        </div>
        <FormActions dirty={dirty || wordsDirty} loading={save.isPending} onReset={() => { reset(); setWords(value.forbiddenWords.join(", ")); }} />
      </form>
    </Card>
  );
}

/* ---------- Devis et factures ---------- */
function DocumentsSection({ value, currency }: { value: DocumentSettings; currency: string }) {
  const { form, set, dirty, reset } = useSectionForm(value);
  const save = useSectionSave<DocumentSettings>("documents", "Documents");
  return (
    <Card title="Devis et factures" subtitle="Garde-fous appliqués à la création des devis.">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate({ body: form }); }}>
        <FormError error={save.error} />
        <div className="form-grid">
          <Input
            label={`Montant déclenchant une validation (${currency})`}
            type="number"
            min={0}
            step={1000}
            value={String(form.quoteApprovalAmount)}
            onChange={(e) => set({ quoteApprovalAmount: Number(e.target.value) })}
            hint={`Au-delà de ${money(form.quoteApprovalAmount, currency)}, un devis doit être approuvé par un Responsable avant envoi.`}
          />
          <Input
            label="Remise maximale (%)"
            type="number"
            min={0}
            max={100}
            step={0.5}
            value={String(form.maxDiscountPct)}
            onChange={(e) => set({ maxDiscountPct: Number(e.target.value) })}
            hint="Remise au-delà de laquelle une validation est exigée."
          />
          <Input
            label="Délai de paiement par défaut (jours)"
            type="number"
            min={0}
            max={180}
            value={String(form.paymentTermsDays)}
            onChange={(e) => set({ paymentTermsDays: Number(e.target.value) })}
            hint="Sert à calculer l'échéance des factures."
          />
        </div>
        <FormActions dirty={dirty} loading={save.isPending} onReset={reset} />
      </form>
    </Card>
  );
}

/* ---------- Actions et temps gagné ---------- */
function ActionsSection({ actions, timeSaved }: { actions: ActionSettings; timeSaved: TimeSavedSettings }) {
  const a = useSectionForm(actions);
  const t = useSectionForm(timeSaved);
  const saveA = useSectionSave<ActionSettings>("actions", "Prochaines actions");
  const saveT = useSectionSave<TimeSavedSettings>("timeSaved", "Temps gagné");
  const gain = t.form.manualMinutes > 0 ? Math.round((1 - t.form.assistedMinutes / t.form.manualMinutes) * 100) : 0;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <Card title="Prochaines meilleures actions" subtitle="Priorité = probabilité de conversion × valeur potentielle × urgence.">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); saveA.mutate({ body: a.form }); }}>
          <FormError error={saveA.error} />
          <Input
            label="Valeur moyenne d'une affaire (Ar)"
            type="number"
            min={0}
            step={100000}
            value={a.form.averageDealValue == null ? "" : String(a.form.averageDealValue)}
            placeholder="calculée automatiquement"
            onChange={(e) => a.set({ averageDealValue: numOrNull(e.target.value) })}
            hint="Utilisée quand un prospect n'a pas de budget estimé. Laissez vide pour la moyenne des ventes confirmées."
          />
          <FormActions dirty={a.dirty} loading={saveA.isPending} onReset={a.reset} />
        </form>
      </Card>
      <Card title="Hypothèse de temps gagné" subtitle="Sert à estimer le temps économisé grâce à la rédaction assistée (tableau de bord).">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); saveT.mutate({ body: t.form }); }}>
          <FormError error={saveT.error} />
          <div className="form-grid">
            <Input label="Minutes pour rédiger un message à la main" type="number" min={1} max={240} value={String(t.form.manualMinutes)} onChange={(e) => t.set({ manualMinutes: Number(e.target.value) })} />
            <Input label="Minutes avec l'assistance (relecture comprise)" type="number" min={0} max={240} value={String(t.form.assistedMinutes)} onChange={(e) => t.set({ assistedMinutes: Number(e.target.value) })} />
          </div>
          <Callout tone="info">
            Hypothèse actuelle : {gain} % de temps gagné par message. Mesurez-la sur quelques messages réels pour qu'elle reste honnête.
          </Callout>
          <FormActions dirty={t.dirty} loading={saveT.isPending} onReset={t.reset} />
        </form>
      </Card>
    </div>
  );
}

/* ---------- Scoring (lecture) ---------- */
const WEIGHT_LABELS: Record<string, string> = { icp: "Adéquation au profil idéal", need: "Intensité du besoin", urgency: "Urgence", engagement: "Engagement" };
function ScoringSection({ scoring }: { scoring: Settings["scoring"] }) {
  return (
    <Card
      title="Scoring des prospects"
      subtitle="Méthode et seuils en vigueur. Ils se modifient depuis la page Scoring, où l'effet est prévisualisé avant application."
      actions={<Link to="/scoring" className="btn btn-sm btn-soft">Ouvrir le scoring</Link>}
    >
      {!scoring ? (
        <p className="muted small">Configuration par défaut (barème de règles).</p>
      ) : (
        <div className="stack">
          <KeyValues
            items={[
              ["Méthode active", scoring.method === "ml" ? <Badge tone="primary">Modèle d'apprentissage</Badge> : <Badge>Barème de règles</Badge>],
              ["Seuil « chaud »", `${scoring.hotThreshold} / 100`],
              ["Seuil « tiède »", `${scoring.warmThreshold} / 100`],
            ]}
          />
          <div className="stack-sm">
            <span className="field-label">Pondération du barème de règles</span>
            {Object.entries(scoring.weights).map(([k, v]) => (
              <div key={k}>
                <div className="spread small">
                  <span>{WEIGHT_LABELS[k] ?? k}</span>
                  <b className="num">{v} %</b>
                </div>
                <Progress value={v} label={WEIGHT_LABELS[k] ?? k} />
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

/* ---------- Envoi ---------- */
const PROVIDER_LABELS: Record<string, string> = { brevo: "Brevo (envoi réel)", smtp: "SMTP local (Mailpit)", console: "Simulation (journal du serveur)" };
function SendingSection({ sending }: { sending: Settings["sending"] }) {
  const qd = sending.quota;
  const test = useApiMutation<{ ok: boolean; detail: string }, void>("post", "/settings/integrations/email/test", {
    onSuccess: (r) => (r.ok ? toast.success("E-mail de test", r.detail) : toast.error("Échec de l'envoi de test", r.detail)),
  });
  return (
    <Card
      title="Envoi d'e-mails"
      subtitle="Configuration technique (variables d'environnement du serveur) et consommation du jour."
      actions={
        <Button size="sm" icon={<Mail size={15} />} loading={test.isPending} onClick={() => test.mutate()}>
          M'envoyer un e-mail de test
        </Button>
      }
    >
      <div className="stack">
        {sending.provider !== "brevo" && (
          <Callout tone="warning" title="Envoi non réel">
            Le fournisseur configuré est « {PROVIDER_LABELS[sending.provider] ?? sending.provider} » : aucun e-mail ne part réellement vers les prospects.
          </Callout>
        )}
        <KeyValues
          items={[
            ["Fournisseur", PROVIDER_LABELS[sending.provider] ?? sending.provider],
            ["Expéditeur", `${sending.fromName} <${sending.from}>`],
            ["Domaine de réponse", sending.replyDomain || "non configuré (réponses non captées automatiquement)"],
            ["Plafond quotidien de prospection", num(sending.dailyCap)],
          ]}
        />
        <div className="grid-2">
          <div>
            <div className="spread small">
              <span>Envois de prospection aujourd'hui</span>
              <b className="num">{num(qd.prospectingSentToday)} / {num(qd.prospectingCap)}</b>
            </div>
            <Progress value={qd.prospectingSentToday} max={qd.prospectingCap} label="Quota de prospection" />
          </div>
          <div>
            <div className="spread small">
              <span>Tous envois (limite du fournisseur)</span>
              <b className="num">{num(qd.sentToday)} / {num(qd.providerDailyLimit)}</b>
            </div>
            <Progress value={qd.sentToday} max={qd.providerDailyLimit} label="Limite du fournisseur" />
          </div>
        </div>
        <p className="xs muted" style={{ margin: 0 }}>
          Le plafond de prospection laisse une marge pour les e-mails transactionnels (devis, factures, invitations) dans la limite du fournisseur.
        </p>
      </div>
    </Card>
  );
}

/* ---------- Intégrations ---------- */
const TESTABLE = new Set(["gemini", "fallback_llm", "brevo", "cloudinary"]);
function IntegrationsSection() {
  const q = useApi<Integration[]>("/settings/integrations");
  const [results, setResults] = useState<Record<string, { ok: boolean; detail: string; latencyMs?: number }>>({});
  const [testing, setTesting] = useState<string | null>(null);
  const run = async (key: string) => {
    setTesting(key);
    try {
      const r = await api.post<{ ok: boolean; detail: string; latencyMs?: number }>(`/settings/integrations/${key}/test`);
      setResults((x) => ({ ...x, [key]: r }));
    } catch (e) {
      setResults((x) => ({ ...x, [key]: { ok: false, detail: (e as ApiError).userMessage ?? String(e) } }));
    } finally {
      setTesting(null);
    }
  };
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={300} />;
  return (
    <Card title="Intégrations" subtitle="Services externes. Les clés se configurent dans les variables d'environnement du serveur, jamais dans l'interface.">
      <div className="stack-sm">
        {q.data.map((i) => {
          const r = results[i.key];
          const connected = /connecté/.test(i.status) && !/non/.test(i.status);
          return (
            <div key={i.key} className="integration">
              <div className="grow">
                <div className="strong small">{i.name}</div>
                {i.detail && <div className="xs muted">{i.detail}</div>}
                {r && (
                  <div className="xs" style={{ color: r.ok ? "var(--success)" : "var(--danger)", marginTop: 4 }}>
                    {r.ok ? "Test réussi" : "Échec"} : {r.detail}
                    {r.latencyMs != null && ` (${r.latencyMs} ms)`}
                  </div>
                )}
              </div>
              <Badge tone={connected ? "success" : /local|simulation/.test(i.status) ? "info" : "outline"} dot={connected}>
                {i.status}
              </Badge>
              {TESTABLE.has(i.key) && (
                <Button size="sm" icon={<PlugZap size={14} />} loading={testing === i.key} disabled={!!testing && testing !== i.key} onClick={() => run(i.key)}>
                  Tester
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ---------- Données de démonstration ---------- */
const CONFIRM_WORD = "EFFACER";
function DemoSection() {
  const { user } = useAuth();
  const invalidate = useInvalidate();
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const reload = useApiMutation<Job, void>("post", "/settings/demo-data/reload", {
    success: "Rechargement lancé : comptez une à deux minutes.",
    onSuccess: (j) => setJobId(j.id),
  });
  const wipe = useApiMutation<{ message: string }, void>("del", "/settings/demo-data", {
    success: (r) => r.message,
    onSuccess: () => {
      setWipeOpen(false);
      setTyped("");
      invalidate(["/"]);
    },
  });
  useEffect(() => {
    if (job.data?.status === "done") invalidate(["/"]);
  }, [job.data?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const askReload = async () => {
    const ok = await confirm({
      title: "Recharger les données de démonstration ?",
      danger: true,
      confirmLabel: "Tout remplacer",
      message: (
        <>
          Toutes les données commerciales actuelles (comptes, contacts, devis, factures, messages, séquences…) seront <b>effacées puis remplacées</b> par le
          jeu de démonstration. Les comptes utilisateurs sont conservés. Les autres personnes connectées verront leurs écrans changer.
        </>
      ),
    });
    if (ok) reload.mutate();
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <Callout tone="warning" title="Zone sensible">
        Ces actions concernent toute l'organisation et ne peuvent pas être annulées. Elles sont disponibles uniquement en mode démonstration.
      </Callout>
      <Card title="Recharger le jeu de démonstration" subtitle="Remet l'application dans son état de présentation initial.">
        {job.data && (
          <div style={{ marginBottom: 12 }}>
            {job.data.status === "done" ? (
              <Callout tone="success">Données de démonstration rechargées.</Callout>
            ) : job.data.status === "failed" ? (
              <Callout tone="danger">Échec du rechargement : {job.data.error}</Callout>
            ) : (
              <Callout tone="ai" title="Rechargement en cours…">
                <Progress value={job.data.progress} max={job.data.total || 1} gradient label="Progression" />
              </Callout>
            )}
          </div>
        )}
        <Button variant="danger" icon={<RefreshCw size={15} />} loading={reload.isPending} onClick={askReload}>
          Recharger les données
        </Button>
      </Card>
      <Card title="Effacer toutes les données commerciales" subtitle="Pour démarrer avec vos propres données : seuls les utilisateurs et les paramètres sont conservés.">
        <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setWipeOpen(true)}>
          Effacer les données…
        </Button>
      </Card>
      <Modal
        open={wipeOpen}
        onClose={() => setWipeOpen(false)}
        title="Effacer toutes les données commerciales"
        footer={
          <>
            <Button onClick={() => setWipeOpen(false)}>Annuler</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} disabled={typed !== CONFIRM_WORD} loading={wipe.isPending} onClick={() => wipe.mutate()}>
              Effacer définitivement
            </Button>
          </>
        }
      >
        <div className="stack">
          <FormError error={wipe.error} />
          <p className="small" style={{ margin: 0 }}>
            Seront supprimés : comptes, contacts, consentements, opportunités, devis, factures, ventes, stock, messages, réponses, séquences, base de
            connaissances et signaux. Seront conservés : les utilisateurs, les paramètres et le journal d'audit (l'effacement y sera tracé au nom de{" "}
            {user?.fullName}).
          </p>
          <Input
            label={<>Pour confirmer, saisissez <b className="mono">{CONFIRM_WORD}</b></>}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
        </div>
      </Modal>
      <p className="xs muted">
        <Upload size={12} style={{ verticalAlign: -2 }} /> Pour importer vos propres prospects, utilisez ensuite la page{" "}
        <Link to="/prospects/import">Import de prospects</Link>.
      </p>
    </div>
  );
}
