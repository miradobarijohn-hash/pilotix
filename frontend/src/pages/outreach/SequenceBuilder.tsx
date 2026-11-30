import { useState } from "react";
import { ArrowDown, ArrowUp, Linkedin, Mail, Phone, Plus, Trash2 } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import { Badge, Button, Callout, Checkbox, FormError, IconButton, Input, Modal, Select, Textarea } from "../../components/ui";
import { TONES } from "./shared";

export type Step = {
  id?: string;
  order?: number;
  channel: "email" | "linkedin" | "appel";
  delayDays: number;
  condition: "toujours" | "sans réponse" | "a ouvert" | "a cliqué";
  subjectTemplate: string | null;
  bodyTemplate: string | null;
  useAi: boolean;
};
export type SequenceStats = {
  enrolled: number;
  byStatus: Record<string, number>;
  sent: number;
  opened: number;
  clicked: number;
  bounced: number;
  replies: number;
  replyRate: number;
  meetings: number;
  unsubscribed: number;
  repliesByLabel: Record<string, number>;
  note: string;
};
export type Sequence = {
  id: string;
  name: string;
  active: boolean;
  archived: boolean;
  stopOnReply: boolean;
  sendDays: number[];
  sendFrom: string;
  sendTo: string;
  timezone: string;
  dailyCap: number;
  tone: string;
  experimentId: string | null;
  version: number;
  createdAt: string;
  steps: Step[];
  stats?: SequenceStats;
};

export const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
export const CONDITIONS = [
  { value: "toujours", label: "Toujours" },
  { value: "sans réponse", label: "Si pas de réponse" },
  { value: "a ouvert", label: "Si le dernier e-mail a été ouvert" },
  { value: "a cliqué", label: "Si un lien a été cliqué" },
];
export const STEP_CHANNELS = [
  { value: "email", label: "E-mail" },
  { value: "linkedin", label: "LinkedIn (tâche manuelle)" },
  { value: "appel", label: "Appel (tâche)" },
];
export const channelIcon = (c: string) => (c === "email" ? <Mail size={15} /> : c === "linkedin" ? <Linkedin size={15} /> : <Phone size={15} />);
const VARIABLES = ["{{prenom}}", "{{nom}}", "{{entreprise}}", "{{secteur}}", "{{ville}}", "{{offre}}"];

const emptyStep = (first: boolean): Step => ({
  channel: "email",
  delayDays: first ? 0 : 3,
  condition: first ? "toujours" : "sans réponse",
  subjectTemplate: "",
  bodyTemplate: "",
  useAi: false,
});

type Form = Omit<Sequence, "id" | "active" | "archived" | "version" | "createdAt" | "stats">;

export function SequenceBuilder({ initial, onClose, onSaved }: { initial?: Sequence; onClose: () => void; onSaved: (s: Sequence) => void }) {
  const [f, setF] = useState<Form>(() =>
    initial
      ? {
          name: initial.name,
          stopOnReply: initial.stopOnReply,
          sendDays: initial.sendDays,
          sendFrom: initial.sendFrom,
          sendTo: initial.sendTo,
          timezone: initial.timezone,
          dailyCap: initial.dailyCap,
          tone: initial.tone,
          experimentId: initial.experimentId,
          steps: initial.steps.map((s) => ({ ...s })),
        }
      : {
          name: "",
          stopOnReply: true,
          sendDays: [1, 2, 3, 4, 5],
          sendFrom: "08:30",
          sendTo: "17:30",
          timezone: "Indian/Antananarivo",
          dailyCap: 50,
          tone: "direct",
          experimentId: null,
          steps: [emptyStep(true)],
        },
  );
  const experiments = useApi<{ id: string; name: string; status: string }[]>("/experiments");
  const save = useApiMutation<Sequence, { body: unknown }>(initial ? "put" : "post", initial ? `/sequences/${initial.id}` : "/sequences", {
    invalidate: ["/sequences"],
    success: initial ? "Séquence enregistrée" : "Séquence créée",
    onSuccess: onSaved,
  });

  const setStep = (i: number, patch: Partial<Step>) => setF({ ...f, steps: f.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => {
    const steps = [...f.steps];
    const [s] = steps.splice(i, 1);
    steps.splice(i + d, 0, s!);
    setF({ ...f, steps });
  };
  const toggleDay = (d: number) => setF({ ...f, sendDays: f.sendDays.includes(d) ? f.sendDays.filter((x) => x !== d) : [...f.sendDays, d].sort() });

  const incomplete = f.steps.map((s, i) => (s.channel === "email" && !s.useAi && !(s.subjectTemplate?.trim() && s.bodyTemplate?.trim()) ? i + 1 : 0)).filter(Boolean);
  let cumul = 0;
  const submit = () =>
    save.mutate({
      body: {
        ...f,
        name: f.name.trim(),
        steps: f.steps.map((s) => ({
          channel: s.channel,
          delayDays: s.delayDays,
          condition: s.condition,
          subjectTemplate: s.channel === "email" ? s.subjectTemplate?.trim() || null : null,
          bodyTemplate: s.bodyTemplate?.trim() || null,
          useAi: s.useAi,
        })),
      },
    });

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={initial ? `Modifier « ${initial.name} »` : "Nouvelle séquence"}
      subtitle="Une suite d'étapes espacées dans le temps, dans une fenêtre d'envoi, avec arrêt automatique à la réponse."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} loading={save.isPending} disabled={f.name.trim().length < 2 || !f.sendDays.length}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="stack">
        {initial?.active && <Callout tone="warning">Cette séquence est active : l'enregistrement la met en pause. Réactivez-la après relecture.</Callout>}
        <div className="form-grid">
          <Input label="Nom" required value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} error={save.error?.fieldError("name")} />
          <Select label="Ton" value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value })} options={TONES} />
          <div className="field">
            <span className="field-label">Jours d'envoi</span>
            <div className="ox-weekdays">
              {WEEKDAYS.map((d, i) => (
                <button key={d} type="button" className="chip" aria-pressed={f.sendDays.includes(i + 1)} onClick={() => toggleDay(i + 1)}>
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <Input label="De" type="time" value={f.sendFrom} onChange={(e) => setF({ ...f, sendFrom: e.target.value })} fieldClassName="grow" />
            <Input label="À" type="time" value={f.sendTo} onChange={(e) => setF({ ...f, sendTo: e.target.value })} fieldClassName="grow" />
          </div>
          <Input
            label="Plafond quotidien"
            type="number"
            min={1}
            max={300}
            value={f.dailyCap}
            onChange={(e) => setF({ ...f, dailyCap: Number(e.target.value) })}
            hint={`E-mails par jour pour cette séquence (fuseau ${f.timezone}).`}
            error={save.error?.fieldError("dailyCap")}
          />
          <Select
            label="Expérience A/B liée"
            value={f.experimentId ?? ""}
            onChange={(e) => setF({ ...f, experimentId: e.target.value || null })}
            hint="Les e-mails utiliseront alors les variantes de l'expérience (si elle est en cours)."
          >
            <option value="">Aucune</option>
            {experiments.data
              ?.filter((x) => x.status !== "terminée" || x.id === f.experimentId)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.status})
                </option>
              ))}
          </Select>
          <div className="full">
            <Checkbox label="Arrêter la séquence dès qu'une réponse est reçue" checked={f.stopOnReply} onChange={(e) => setF({ ...f, stopOnReply: e.target.checked })} />
          </div>
        </div>

        <div>
          <div className="spread" style={{ marginBottom: 8 }}>
            <div className="ox-section-title" style={{ margin: 0 }}>
              Étapes
            </div>
            <span className="muted xs">Variables : {VARIABLES.join(" ")}</span>
          </div>
          <div className="stack-sm">
            {f.steps.map((s, i) => {
              cumul += s.delayDays;
              return (
                <div key={i}>
                  {i > 0 && <div className="ox-delay">↓ {s.delayDays} jour{s.delayDays > 1 ? "s" : ""} plus tard</div>}
                  <div className="ox-step animate-fade">
                    <div className="spread" style={{ marginBottom: 10 }}>
                      <div className="row">
                        <span className="ox-step-num">{i + 1}</span>
                        {channelIcon(s.channel)}
                        <span className="strong small">J+{cumul}</span>
                        {s.useAi && <Badge tone="primary">IA + validation</Badge>}
                      </div>
                      <div className="row" style={{ gap: 2 }}>
                        <IconButton size="sm" label="Monter" icon={<ArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} />
                        <IconButton size="sm" label="Descendre" icon={<ArrowDown />} disabled={i === f.steps.length - 1} onClick={() => move(i, 1)} />
                        <IconButton
                          size="sm"
                          label="Supprimer l'étape"
                          icon={<Trash2 />}
                          disabled={f.steps.length === 1}
                          onClick={() => setF({ ...f, steps: f.steps.filter((_, j) => j !== i) })}
                        />
                      </div>
                    </div>
                    <div className="ox-step-grid">
                      <Select label="Canal" value={s.channel} onChange={(e) => setStep(i, { channel: e.target.value as Step["channel"] })} options={STEP_CHANNELS} />
                      <Input
                        label="Délai (jours)"
                        type="number"
                        min={0}
                        max={90}
                        value={s.delayDays}
                        onChange={(e) => setStep(i, { delayDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })}
                      />
                      <Select label="Condition" value={s.condition} onChange={(e) => setStep(i, { condition: e.target.value as Step["condition"] })} options={CONDITIONS} />
                    </div>
                    <div className="stack-sm" style={{ marginTop: 10 }}>
                      {s.channel === "email" && (
                        <Checkbox
                          label="Rédaction par l'IA pour chaque prospect (chaque message attend une validation humaine)"
                          checked={s.useAi}
                          onChange={(e) => setStep(i, { useAi: e.target.checked })}
                        />
                      )}
                      {s.channel === "email" && (
                        <Input
                          label={s.useAi ? "Objet (facultatif, l'IA le rédige)" : "Objet"}
                          value={s.subjectTemplate ?? ""}
                          maxLength={300}
                          onChange={(e) => setStep(i, { subjectTemplate: e.target.value })}
                        />
                      )}
                      <Textarea
                        label={s.channel === "email" ? (s.useAi ? "Consignes ou modèle de repli" : "Modèle du message") : "Instructions pour la tâche"}
                        rows={s.channel === "email" ? 5 : 2}
                        maxLength={10000}
                        value={s.bodyTemplate ?? ""}
                        onChange={(e) => setStep(i, { bodyTemplate: e.target.value })}
                        placeholder={s.channel === "email" ? "Bonjour {{prenom}},\n\n…" : "Ex. appeler pour qualifier le besoin."}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <Button
            style={{ marginTop: 10 }}
            icon={<Plus />}
            onClick={() => setF({ ...f, steps: [...f.steps, emptyStep(false)] })}
            disabled={f.steps.length >= 12}
          >
            Ajouter une étape
          </Button>
        </div>
        {incomplete.length > 0 && (
          <Callout tone="warning">
            Étape{incomplete.length > 1 ? "s" : ""} {incomplete.join(", ")} : e-mail sans objet ou sans texte. Vous pouvez enregistrer, mais l'activation sera refusée tant
            que ces modèles ne sont pas complétés (ou confiés à l'IA).
          </Callout>
        )}
        <FormError error={save.error} />
      </div>
    </Modal>
  );
}
