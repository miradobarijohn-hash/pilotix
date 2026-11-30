import { useState, type FormEvent } from "react";
import { Wand2 } from "lucide-react";
import { useApiMutation } from "../../api/hooks";
import { api, type ApiError } from "../../api/client";
import { Badge, Button, Checkbox, FormError, Input, Modal, Select } from "../../components/ui";
import { BASES, type Contact } from "./shared";

type Guess = { email: string; confidence: number; status: string };

/** Ajout ou modification d'un contact, avec suggestion d'adresse e-mail à partir du domaine. */
export function ContactForm({
  accountId,
  domain,
  contact,
  onClose,
}: {
  accountId: string;
  domain: string | null;
  contact?: Contact | null;
  onClose: () => void;
}) {
  const editing = !!contact;
  const [first, setFirst] = useState(contact?.firstName ?? "");
  const [last, setLast] = useState(contact?.lastName ?? "");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [guesses, setGuesses] = useState<Guess[] | null>(null);
  const [guessing, setGuessing] = useState(false);
  const [guessError, setGuessError] = useState<string | null>(null);

  const inv = [`/accounts/${accountId}`, "/accounts"];
  const create = useApiMutation<Contact, Record<string, unknown>>("post", `/accounts/${accountId}/contacts`, {
    invalidate: inv,
    success: "Contact ajouté.",
    silentError: true,
    onSuccess: onClose,
  });
  const update = useApiMutation<Contact, Record<string, unknown>>("patch", `/contacts/${contact?.id}`, {
    invalidate: inv,
    success: "Contact mis à jour.",
    silentError: true,
    onSuccess: onClose,
  });
  const m = editing ? update : create;
  const err = m.error as ApiError | null;

  const guess = async () => {
    if (!domain || !first || !last) return;
    setGuessing(true);
    setGuessError(null);
    try {
      setGuesses(await api.get<Guess[]>("/emails/guess", { firstName: first, lastName: last, domain }));
    } catch (e) {
      setGuessError((e as ApiError).userMessage ?? "Suggestion impossible.");
    } finally {
      setGuessing(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => {
      const v = String(f.get(k) ?? "").trim();
      return v === "" ? null : v;
    };
    const body: Record<string, unknown> = {
      firstName: s("firstName"),
      lastName: s("lastName"),
      jobTitle: s("jobTitle"),
      email: s("email"),
      phone: s("phone"),
      linkedinUrl: s("linkedinUrl"),
      isPrimary: f.get("isPrimary") === "on",
    };
    if (editing) update.mutate(body);
    else create.mutate({ ...body, consent: { basis: s("basis") ?? "intérêt légitime", source: s("source") ?? "Saisie manuelle" } });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Modifier ${contact!.fullName}` : "Nouveau contact"}
      subtitle={editing ? "Changer l'e-mail remet son statut de vérification à « non vérifié »." : "La base légale et la source sont enregistrées avec le contact (RGPD)."}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-contact-form" loading={m.isPending}>
            {editing ? "Enregistrer" : "Ajouter le contact"}
          </Button>
        </>
      }
    >
      <form id="crm-contact-form" className="stack" onSubmit={submit} noValidate>
        <FormError error={err} />
        <div className="form-grid">
          <Input name="firstName" label="Prénom" value={first} onChange={(e) => setFirst(e.target.value)} error={err?.fieldError("firstName")} />
          <Input name="lastName" label="Nom" value={last} onChange={(e) => setLast(e.target.value)} error={err?.fieldError("lastName")} />
          <Input name="jobTitle" label="Fonction" defaultValue={contact?.jobTitle ?? ""} fieldClassName="full" />
          <div className="full stack-sm">
            <Input name="email" label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={err?.fieldError("email")} />
            {domain ? (
              <div className="row-wrap">
                <Button size="sm" variant="soft" icon={<Wand2 />} onClick={guess} loading={guessing} disabled={!first || !last}>
                  Suggérer une adresse (@{domain})
                </Button>
                {(!first || !last) && <span className="muted xs">Renseignez le prénom et le nom.</span>}
              </div>
            ) : (
              <span className="muted xs">Ajoutez un site web à la fiche pour obtenir des suggestions d'adresse.</span>
            )}
            {guessError && <span className="field-error">{guessError}</span>}
            {guesses && (
              <div className="row-wrap" aria-label="Adresses suggérées">
                {guesses.map((g) => (
                  <button key={g.email} type="button" className="chip" aria-pressed={email === g.email} onClick={() => setEmail(g.email)} title="Utiliser cette adresse">
                    <span className="mono xs">{g.email}</span>
                    <Badge tone={g.confidence >= 40 ? "success" : "outline"}>{g.confidence} %</Badge>
                  </button>
                ))}
                <span className="muted xs">Probabilité estimée d'après les formats courants ; vérifiez l'adresse avant tout envoi.</span>
              </div>
            )}
          </div>
          <Input name="phone" label="Téléphone" type="tel" defaultValue={contact?.phone ?? ""} />
          <Input name="linkedinUrl" label="Profil LinkedIn" defaultValue={contact?.linkedinUrl ?? ""} />
          {!editing && (
            <>
              <Select name="basis" label="Base légale" options={[...BASES]} defaultValue="intérêt légitime" />
              <Input name="source" label="Source des données" placeholder="Ex. carte de visite" />
            </>
          )}
          <div className="full">
            <Checkbox name="isPrimary" label="Contact principal du compte" defaultChecked={contact?.isPrimary ?? false} />
          </div>
        </div>
      </form>
    </Modal>
  );
}
