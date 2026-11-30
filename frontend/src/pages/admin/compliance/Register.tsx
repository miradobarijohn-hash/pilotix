import { useState, type FormEvent } from "react";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import { download, type ApiError } from "../../../api/client";
import { useApi, useApiMutation } from "../../../api/hooks";
import { useAuth } from "../../../auth/AuthProvider";
import { Badge, Button, Card, Drawer, EmptyState, ErrorState, FormError, IconButton, Input, Select, SkeletonRows, Textarea, confirm, toast } from "../../../components/ui";
import { date } from "../../../lib/format";

export type Processing = {
  id: string;
  name: string;
  purpose: string;
  legalBasis: string;
  dataCategories: string[];
  retention: string;
  recipients: string[];
  processors: string[];
  transfers: string | null;
  securityMeasures: string | null;
  updatedAt: string;
};

const BASES = ["intérêt légitime", "consentement", "contrat", "obligation légale", "mission d'intérêt public", "intérêts vitaux"];
const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

export async function downloadMd(path: string, filename: string) {
  try {
    await download(path, filename);
  } catch (e) {
    toast.error("Téléchargement impossible", (e as ApiError).userMessage ?? String(e));
  }
}

export function RegisterTab() {
  const { isManager } = useAuth();
  const q = useApi<Processing[]>("/compliance/register");
  const [editing, setEditing] = useState<Processing | "new" | null>(null);
  const del = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/compliance/register/${v.id}`, {
    invalidate: ["/compliance/register"],
    success: "Traitement retiré du registre.",
  });
  const remove = async (p: Processing) => {
    if (await confirm({ title: `Supprimer « ${p.name} » du registre ?`, danger: true, confirmLabel: "Supprimer", message: "Le traitement ne figurera plus dans le registre ni dans ses exports. Cette action est définitive." }))
      del.mutate({ id: p.id });
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 10 }}>
        <p className="muted small" style={{ margin: 0, maxWidth: 680 }}>
          Le registre décrit chaque traitement de données personnelles : finalité, base légale, données, durée de conservation, destinataires et sous-traitants.
        </p>
        <div className="row-wrap">
          <Button icon={<Download size={15} />} onClick={() => downloadMd("/compliance/register/export.md", "registre-des-traitements.md")}>
            Exporter (Markdown)
          </Button>
          {isManager && (
            <Button variant="primary" icon={<Plus size={15} />} onClick={() => setEditing("new")}>
              Ajouter un traitement
            </Button>
          )}
        </div>
      </div>
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading && <SkeletonRows rows={4} />}
      {q.data?.length === 0 && <EmptyState title="Registre vide">Ajoutez le premier traitement.</EmptyState>}
      <div className="grid-2">
        {q.data?.map((p, i) => (
          <Card
            key={p.id}
            className="animate-in"
            style={{ animationDelay: `${i * 40}ms` }}
            title={p.name}
            subtitle={`Mis à jour le ${date(p.updatedAt)}`}
            actions={
              isManager && (
                <>
                  <IconButton size="sm" label="Modifier" icon={<Pencil size={15} />} onClick={() => setEditing(p)} />
                  <IconButton size="sm" label="Supprimer" icon={<Trash2 size={15} />} onClick={() => remove(p)} />
                </>
              )
            }
          >
            <p className="small" style={{ marginTop: 0 }}>{p.purpose}</p>
            <dl className="kv" style={{ fontSize: "var(--text-sm)" }}>
              <dt>Base légale</dt>
              <dd><Badge tone="primary">{p.legalBasis}</Badge></dd>
              <dt>Données</dt>
              <dd>{p.dataCategories.join(", ") || "—"}</dd>
              <dt>Conservation</dt>
              <dd>{p.retention}</dd>
              <dt>Destinataires</dt>
              <dd>{p.recipients.join(", ") || "—"}</dd>
              <dt>Sous-traitants</dt>
              <dd>{p.processors.join(", ") || "—"}</dd>
              <dt>Transferts</dt>
              <dd>{p.transfers || "Aucun"}</dd>
              <dt>Sécurité</dt>
              <dd>{p.securityMeasures || "—"}</dd>
            </dl>
          </Card>
        ))}
      </div>
      {editing && <ProcessingDrawer p={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ProcessingDrawer({ p, onClose }: { p: Processing | null; onClose: () => void }) {
  const [f, setF] = useState({
    name: p?.name ?? "",
    purpose: p?.purpose ?? "",
    legalBasis: p?.legalBasis ?? "intérêt légitime",
    dataCategories: p?.dataCategories.join(", ") ?? "",
    retention: p?.retention ?? "",
    recipients: p?.recipients.join(", ") ?? "",
    processors: p?.processors.join(", ") ?? "",
    transfers: p?.transfers ?? "",
    securityMeasures: p?.securityMeasures ?? "",
  });
  const save = useApiMutation<Processing, { body: Record<string, unknown> }>(p ? "put" : "post", p ? `/compliance/register/${p.id}` : "/compliance/register", {
    invalidate: ["/compliance/register"],
    success: p ? "Traitement mis à jour." : "Traitement ajouté au registre.",
    silentError: true,
    onSuccess: onClose,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      body: {
        name: f.name.trim(),
        purpose: f.purpose.trim(),
        legalBasis: f.legalBasis,
        dataCategories: list(f.dataCategories),
        retention: f.retention.trim(),
        recipients: list(f.recipients),
        processors: list(f.processors),
        transfers: f.transfers.trim() || null,
        securityMeasures: f.securityMeasures.trim() || null,
      },
    });
  };
  const err = save.error as ApiError | null;
  return (
    <Drawer
      open
      onClose={onClose}
      title={p ? `Modifier « ${p.name} »` : "Nouveau traitement"}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="processing-form" loading={save.isPending}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="processing-form" className="stack" onSubmit={submit}>
        <FormError error={err} />
        <Input label="Nom du traitement" required minLength={2} maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Textarea label="Finalité" required rows={3} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} />
        <div className="form-grid">
          <Select label="Base légale" value={f.legalBasis} onChange={(e) => setF({ ...f, legalBasis: e.target.value })} options={BASES.includes(f.legalBasis) ? BASES : [f.legalBasis, ...BASES]} />
          <Input label="Durée de conservation" required value={f.retention} placeholder="ex. 3 ans après le dernier contact" onChange={(e) => setF({ ...f, retention: e.target.value })} />
        </div>
        <Textarea label="Catégories de données" rows={2} value={f.dataCategories} onChange={(e) => setF({ ...f, dataCategories: e.target.value })} hint="Séparées par des virgules." />
        <Input label="Destinataires" value={f.recipients} onChange={(e) => setF({ ...f, recipients: e.target.value })} hint="Séparés par des virgules." />
        <Textarea label="Sous-traitants" rows={2} value={f.processors} onChange={(e) => setF({ ...f, processors: e.target.value })} hint="Séparés par des virgules (hébergeur, envoi d'e-mails, IA…)." />
        <Textarea label="Transferts hors de Madagascar" rows={2} value={f.transfers} onChange={(e) => setF({ ...f, transfers: e.target.value })} placeholder="Aucun" />
        <Textarea label="Mesures de sécurité" rows={2} value={f.securityMeasures} onChange={(e) => setF({ ...f, securityMeasures: e.target.value })} />
      </form>
    </Drawer>
  );
}
