import { useState, type FormEvent } from "react";
import { useApiMutation } from "../../api/hooks";
import type { ApiError } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { Button, FormError, Input, Modal, Select, Textarea } from "../../components/ui";
import { ACCOUNT_STAGES, BASES, OFFER_TYPES, SECTORS, useTeam, type Account } from "./shared";

/** Création ou modification d'une fiche (prospect ou client). */
export function AccountForm({
  open,
  onClose,
  account,
  kind = "prospect",
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  account?: Account | null;
  kind?: "prospect" | "client";
  onSaved?: (a: Account) => void;
}) {
  const editing = !!account;
  const { isManager, user } = useAuth();
  const team = useTeam();
  const [levels, setLevels] = useState({
    engagement: account?.engagement ?? 0,
    needIntensity: account?.needIntensity ?? 0,
    urgency: account?.urgency ?? 0,
  });
  const [withContact, setWithContact] = useState(!editing);

  const create = useApiMutation<Account, Record<string, unknown>>("post", "/accounts", {
    invalidate: ["/accounts", "/dashboard"],
    success: (a) => `${a.kind === "client" ? "Client" : "Prospect"} « ${a.name} » créé.`,
    silentError: true,
    onSuccess: (a) => {
      onSaved?.(a);
      onClose();
    },
  });
  const update = useApiMutation<Account, Record<string, unknown>>("patch", `/accounts/${account?.id}`, {
    invalidate: ["/accounts", "/dashboard"],
    success: "Fiche mise à jour.",
    silentError: true,
    onSuccess: (a) => {
      onSaved?.(a);
      onClose();
    },
  });
  const m = editing ? update : create;
  const err = m.error as ApiError | null;
  const fe = (name: string) => err?.fieldError(name);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => {
      const v = String(f.get(k) ?? "").trim();
      return v === "" ? null : v;
    };
    const n = (k: string) => {
      const v = s(k);
      return v === null ? null : Number(v.replace(/\s/g, ""));
    };
    const body: Record<string, unknown> = {
      name: s("name"),
      sector: s("sector"),
      city: s("city"),
      website: s("website"),
      employees: n("employees"),
      estimatedBudget: n("estimatedBudget"),
      offerType: s("offerType"),
      expectedOffer: s("expectedOffer"),
      origin: s("origin"),
      stage: s("stage") ?? "Nouveau",
      needSummary: s("needSummary"),
      nextAction: s("nextAction"),
      tags: (s("tags") ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      ...levels,
    };
    if (isManager && f.has("ownerId")) body.ownerId = s("ownerId");
    if (editing) {
      body.version = account!.version;
      update.mutate(body);
      return;
    }
    body.kind = kind;
    if (withContact && (s("firstName") || s("lastName") || s("email"))) {
      body.contact = {
        firstName: s("firstName"),
        lastName: s("lastName"),
        jobTitle: s("jobTitle"),
        email: s("email"),
        phone: s("phone"),
        isPrimary: true,
        consent: { basis: s("basis") ?? "intérêt légitime", source: s("consentSource") ?? s("origin") ?? "Saisie manuelle" },
      };
    }
    create.mutate(body);
  };

  const label = kind === "client" ? "client" : "prospect";
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Modifier « ${account!.name} »` : `Nouveau ${label}`}
      subtitle={editing ? "Les modifications sont tracées dans le journal d'audit et le score est recalculé." : "Seul le nom est obligatoire ; plus la fiche est complète, plus le score est fiable."}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-account-form" loading={m.isPending}>
            {editing ? "Enregistrer" : `Créer le ${label}`}
          </Button>
        </>
      }
    >
      <form id="crm-account-form" className="stack" onSubmit={submit} noValidate>
        <FormError error={err} />
        <div className="form-grid">
          <Input name="name" label="Raison sociale" required defaultValue={account?.name} minLength={2} error={fe("name")} fieldClassName="full" autoFocus />
          <Select name="sector" label="Secteur" placeholder="Non renseigné" options={SECTORS} defaultValue={account?.sector ?? ""} error={fe("sector")} />
          <Input name="city" label="Ville" defaultValue={account?.city ?? ""} error={fe("city")} />
          <Input name="website" label="Site web" placeholder="https://…" defaultValue={account?.website ?? ""} error={fe("website")} />
          <Input name="employees" label="Effectif" type="number" min={0} defaultValue={account?.employees ?? ""} error={fe("employees")} />
          <Input name="estimatedBudget" label="Budget estimé (Ar)" type="number" min={0} step={100000} defaultValue={account?.estimatedBudget ?? ""} error={fe("estimatedBudget")} />
          <Select name="offerType" label="Type d'offre" placeholder="Non précisé" options={[...OFFER_TYPES]} defaultValue={account?.offerType ?? ""} error={fe("offerType")} />
          <Input name="expectedOffer" label="Offre envisagée" defaultValue={account?.expectedOffer ?? ""} error={fe("expectedOffer")} />
          <Input name="origin" label="Origine" placeholder="Salon, recommandation, site web…" defaultValue={account?.origin ?? ""} error={fe("origin")} />
          <Select name="stage" label="Étape" options={[...ACCOUNT_STAGES]} defaultValue={account?.stage ?? "Nouveau"} error={fe("stage")} />
          {isManager && (
            <Select
              name="ownerId"
              label="Propriétaire"
              placeholder="Non attribué"
              options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))}
              defaultValue={account?.ownerId ?? (editing ? "" : user?.id ?? "")}
              error={fe("ownerId")}
            />
          )}
          <Textarea name="needSummary" label="Besoin exprimé" rows={2} defaultValue={account?.needSummary ?? ""} fieldClassName="full" error={fe("needSummary")} />
          <Input name="nextAction" label="Prochaine action" defaultValue={account?.nextAction ?? ""} fieldClassName="full" />
          <Input name="tags" label="Étiquettes" hint="Séparées par des virgules" defaultValue={account?.tags.join(", ") ?? ""} fieldClassName="full" />
        </div>

        <fieldset className="crm-box stack-sm" style={{ margin: 0 }}>
          <legend className="crm-section-title" style={{ padding: "0 4px" }}>
            Appréciation commerciale (0 à 100)
          </legend>
          {(
            [
              ["engagement", "Engagement"],
              ["needIntensity", "Intensité du besoin"],
              ["urgency", "Urgence"],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="crm-weight" style={{ gridTemplateColumns: "minmax(130px,1fr) 2fr 48px" }}>
              <span className="small">{l}</span>
              <input
                className="range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={levels[k]}
                onChange={(e) => setLevels((v) => ({ ...v, [k]: Number(e.target.value) }))}
                aria-label={l}
              />
              <span className="num strong" style={{ textAlign: "right" }}>
                {levels[k]}
              </span>
            </label>
          ))}
        </fieldset>

        {!editing && (
          <fieldset className="crm-box stack-sm" style={{ margin: 0 }}>
            <legend className="crm-section-title" style={{ padding: "0 4px" }}>
              Contact principal
            </legend>
            <label className="check">
              <input type="checkbox" checked={withContact} onChange={(e) => setWithContact(e.target.checked)} />
              <span>Ajouter un contact dès maintenant</span>
            </label>
            {withContact && (
              <div className="form-grid">
                <Input name="firstName" label="Prénom" />
                <Input name="lastName" label="Nom" />
                <Input name="jobTitle" label="Fonction" />
                <Input name="email" label="E-mail" type="email" error={fe("email")} />
                <Input name="phone" label="Téléphone" type="tel" />
                <Select name="basis" label="Base légale" options={[...BASES]} defaultValue="intérêt légitime" />
                <Input name="consentSource" label="Source des données" placeholder="Ex. carte de visite, salon 2026" fieldClassName="full" />
              </div>
            )}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
