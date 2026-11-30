import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Ban, CheckCircle2, Pencil, RefreshCw, Send, ShieldCheck, Wand2, XCircle } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Card,
  Drawer,
  ErrorState,
  FormError,
  Input,
  KeyValues,
  Modal,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  confirm,
} from "../../components/ui";
import { date, dateTime, num, relative } from "../../lib/format";
import {
  Check3,
  CitedText,
  MethodBadge,
  QualityPanel,
  SourceList,
  cap,
  channelLabel,
  citeMap,
  useLlmAvailable,
  type AccountLite,
  type OutreachMessage,
} from "./shared";

export type OrgSettings = {
  ai: { minQuality: number; maxMessagesPer14Days: number; aiDisclosure: boolean };
  sending: { provider: string; dailyCap: number; quota: { sentToday: number; prospectingSentToday: number; prospectingCap: number; providerDailyLimit: number } };
};

const REWRITES = [
  { value: "shorten", label: "Raccourcir d'environ 40 %", local: true },
  { value: "lengthen", label: "Développer" },
  { value: "more_personal", label: "Rendre plus personnel" },
  { value: "tone_direct", label: "Passer au ton direct" },
  { value: "tone_formel", label: "Passer au ton formel" },
  { value: "tone_chaleureux", label: "Passer au ton chaleureux" },
  { value: "tone_expert", label: "Passer au ton expert" },
  { value: "translate_en", label: "Traduire en anglais" },
  { value: "translate_fr", label: "Traduire en français" },
];

const REJECT_REASONS = ["Ton inadapté", "Information inexacte", "Trop générique", "Mauvais interlocuteur", "Pas le bon moment"];

export function MessageDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { canWrite } = useAuth();
  const q = useApi<OutreachMessage>(`/messages/${id}`);
  const m = q.data;
  const account = useApi<AccountLite>(m ? `/accounts/${m.accountId}` : null);
  const settings = useApi<OrgSettings>("/settings", undefined, { staleTime: 60_000 });
  const recent = useApi<Page<OutreachMessage>>(m?.contactId ? "/messages" : null, { accountId: m?.accountId, status: "envoyé", pageSize: 100 });
  const llm = useLlmAvailable();

  const [active, setActive] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ subject: "", body: "" });
  const [rewriteAction, setRewriteAction] = useState("shorten");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const inv = ["/messages", "/dashboard"];
  const patch = useApiMutation<OutreachMessage, { body: { version: number; subject: string | null; body: string } }>("patch", `/messages/${id}`, {
    invalidate: inv,
    success: "Modifications enregistrées, qualité recalculée",
    onSuccess: () => setEditing(false),
  });
  const rewrite = useApiMutation<OutreachMessage, { action: string }>("post", `/messages/${id}/rewrite`, { invalidate: inv, success: "Message réécrit, qualité recalculée" });
  const requality = useApiMutation<unknown, void>("post", `/messages/${id}/quality`, { invalidate: inv, success: "Qualité recalculée" });
  const submit = useApiMutation<OutreachMessage, void>("post", `/messages/${id}/submit`, { invalidate: inv, success: "Message soumis à validation" });
  const validate = useApiMutation<OutreachMessage, void>("post", `/messages/${id}/validate`, { invalidate: inv, success: "Message validé : il peut maintenant être envoyé" });
  const reject = useApiMutation<OutreachMessage, { reason: string | null }>("post", `/messages/${id}/reject`, {
    invalidate: inv,
    success: "Message rejeté",
    onSuccess: () => setRejecting(false),
  });
  const send = useApiMutation<OutreachMessage, void>("post", `/messages/${id}/send`, {
    invalidate: [...inv, "/settings", "/accounts", "/sequences"],
    success: (r) => (r.channel === "linkedin" ? "Tâche LinkedIn créée avec le message préparé" : "Message envoyé"),
  });

  const cites = useMemo(() => citeMap(m?.citations), [m?.citations]);
  const contact = account.data?.contacts.find((c) => c.id === m?.contactId) ?? null;

  const focusSource = (n: number) => {
    setActive(n);
    document.getElementById(`source-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  /* ---------- contrôles avant envoi (indicatifs : le serveur revérifie tout) ---------- */
  const checks = useMemo(() => {
    if (!m) return [];
    const out: { state: "ok" | "ko" | "warn" | "info"; text: string }[] = [];
    out.push(
      m.status === "validé" || m.status === "envoyé"
        ? { state: "ok", text: `Validé par un humain${m.validatedAt ? ` le ${dateTime(m.validatedAt)}` : ""}.` }
        : { state: "ko", text: "Le message doit d'abord être validé par un humain." },
    );
    out.push(
      m.quality?.sendable
        ? { state: "ok", text: `Qualité ${m.quality.globalScore ?? "—"}/100, au-dessus du seuil, sans alerte bloquante.` }
        : { state: "ko", text: "Qualité sous le seuil ou alerte bloquante : corrigez le message." },
    );
    if (account.data) {
      if (!contact) out.push({ state: "ko", text: "Aucun contact rattaché à ce message." });
      else {
        if (m.channel === "email") {
          if (!contact.email) out.push({ state: "ko", text: "Le contact n'a pas d'adresse e-mail." });
          else if (contact.emailStatus === "invalid") out.push({ state: "ko", text: "Adresse e-mail invalide." });
          else if (contact.emailStatus === "valid") out.push({ state: "ok", text: "Adresse e-mail vérifiée." });
          else out.push({ state: "warn", text: "Adresse e-mail présente mais non vérifiée (risque de rebond)." });
        }
        out.push(contact.unsubscribed ? { state: "ko", text: "Le contact s'est désinscrit." } : { state: "ok", text: "Contact non désinscrit." });
        const consent = contact.consents[0];
        if (!consent) out.push({ state: "ko", text: "Aucune base légale enregistrée pour ce contact." });
        else if (consent.optedOut) out.push({ state: "ko", text: "Le contact s'est opposé au traitement." });
        else if (consent.retentionUntil < new Date().toISOString().slice(0, 10))
          out.push({ state: "ko", text: `Durée de conservation dépassée (${date(consent.retentionUntil)}).` });
        else out.push({ state: "ok", text: `Base légale : ${consent.basis}, conservation jusqu'au ${date(consent.retentionUntil)}.` });
      }
    }
    if (settings.data && recent.data && m.contactId) {
      const limit = settings.data.ai.maxMessagesPer14Days;
      const since = Date.now() - 14 * 86400_000;
      const n = recent.data.items.filter((x) => x.contactId === m.contactId && x.sentAt && new Date(x.sentAt).getTime() >= since && x.id !== m.id).length;
      out.push(
        n >= limit
          ? { state: "ko", text: `Pression commerciale : déjà ${n} messages envoyés à ce contact en 14 jours (maximum ${limit}).` }
          : { state: "ok", text: `Pression commerciale : ${n} message${n > 1 ? "s" : ""} envoyé${n > 1 ? "s" : ""} sur 14 jours (maximum ${limit}).` },
      );
    }
    if (settings.data && m.channel === "email") {
      const qd = settings.data.sending.quota;
      out.push(
        qd.prospectingSentToday >= qd.prospectingCap
          ? { state: "ko", text: `Plafond quotidien atteint (${num(qd.prospectingSentToday)}/${num(qd.prospectingCap)} e-mails de prospection) : l'envoi reprendra demain.` }
          : { state: "ok", text: `Quota du jour : ${num(qd.prospectingSentToday)}/${num(qd.prospectingCap)} e-mails de prospection envoyés.` },
      );
    }
    out.push({ state: "info", text: "Liste d'exclusion : vérifiée par le serveur au moment de l'envoi." });
    if (m.channel === "linkedin") out.push({ state: "info", text: "LinkedIn interdit l'envoi automatisé : une tâche manuelle sera créée avec le texte préparé." });
    else
      out.push({
        state: "info",
        text: `Ajouts automatiques : lien de désinscription, mention de l'origine des données${settings.data?.ai.aiDisclosure ? ", mention « rédigé avec l'aide d'une IA »" : ""} ; les repères [n] sont retirés.`,
      });
    return out;
  }, [m, account.data, contact, settings.data, recent.data]);

  const blockers = checks.filter((c) => c.state === "ko");

  const doSend = async () => {
    if (!m) return;
    const ok = await confirm({
      title: m.channel === "linkedin" ? "Préparer l'envoi LinkedIn ?" : `Envoyer ce message à ${contact?.fullName ?? "ce contact"} ?`,
      danger: true,
      confirmLabel: m.channel === "linkedin" ? "Créer la tâche" : "Envoyer définitivement",
      message: (
        <div className="stack-sm">
          <p>Un e-mail envoyé ne peut pas être rappelé. Contrôles effectués :</p>
          <ul className="ox-checks">
            {checks.map((c, i) => (
              <Check3 key={i} state={c.state}>
                {c.text}
              </Check3>
            ))}
          </ul>
          {blockers.length > 0 && <p className="text-danger small">Des contrôles sont bloquants : le serveur refusera probablement l'envoi.</p>}
        </div>
      ),
    });
    if (ok) send.mutate();
  };

  const startEdit = () => {
    if (!m) return;
    setDraft({ subject: m.subject ?? "", body: m.body });
    setEditing(true);
  };

  const status = m?.status;
  const editable = canWrite && m && status !== "envoyé" && status !== "rejeté";
  const footer =
    canWrite && m && status !== "envoyé" && status !== "rejeté" ? (
      <>
        <Button variant="ghost" icon={<XCircle />} onClick={() => setRejecting(true)}>
          Rejeter
        </Button>
        {status === "brouillon" && (
          <Button icon={<ShieldCheck />} onClick={() => submit.mutate()} loading={submit.isPending}>
            Soumettre à validation
          </Button>
        )}
        {(status === "brouillon" || status === "à valider") && (
          <Button
            variant="primary"
            icon={<CheckCircle2 />}
            onClick={() => validate.mutate()}
            loading={validate.isPending}
            disabled={!m.quality?.sendable || editing}
            title={!m.quality?.sendable ? "Qualité sous le seuil ou alerte bloquante : corrigez le message avant de le valider." : undefined}
          >
            Valider
          </Button>
        )}
        {status === "validé" && (
          <Button variant="gradient" icon={<Send />} onClick={doSend} loading={send.isPending} disabled={editing}>
            {m.channel === "linkedin" ? "Préparer l'envoi LinkedIn" : "Envoyer"}
          </Button>
        )}
      </>
    ) : undefined;

  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={m ? (m.subject ?? `Message ${channelLabel(m.channel)}`) : "Message"}
      subtitle={
        m && (
          <span className="row-wrap">
            <StatusBadge status={m.status} />
            <Badge tone="outline">{channelLabel(m.channel)}</Badge>
            {m.tone && <Badge tone="outline">Ton {m.tone}</Badge>}
            {m.variant && <Badge tone="accent">Variante {m.variant}</Badge>}
            <span>créé {relative(m.createdAt)}</span>
          </span>
        )
      }
      footer={footer}
    >
      {q.error && !m ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !m ? (
        <div className="stack">
          <Skeleton height={20} width="50%" />
          <Skeleton height={220} />
          <Skeleton height={140} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          {status === "rejeté" && (
            <Callout tone="danger" title="Message rejeté">
              {m.rejectedReason ? `Motif : ${m.rejectedReason}.` : "Aucun motif indiqué."} Un message rejeté n'est plus modifiable : générez-en un nouveau si besoin.
            </Callout>
          )}
          {status === "envoyé" && (
            <Callout tone="success" title={`Envoyé le ${dateTime(m.sentAt)}`}>
              Le message ne peut plus être modifié.
            </Callout>
          )}
          {status === "validé" && (
            <Callout tone="info">Toute modification du texte remettra le message « à valider » : une nouvelle validation humaine sera nécessaire.</Callout>
          )}

          <div className="spread" style={{ flexWrap: "wrap" }}>
            <div className="row-wrap">
              <MethodBadge method={m.generationMethod} model={m.model} simulation={m.simulation} />
              {m.editedByHuman && <Badge tone="success">Modifié par un humain</Badge>}
            </div>
            <div className="row-wrap small">
              <Link to={`/prospects/${m.accountId}`}>{account.data?.name ?? m.accountName ?? "Compte"}</Link>
              {contact && (
                <span className="muted">
                  · {contact.fullName}
                  {contact.jobTitle ? `, ${contact.jobTitle}` : ""}
                </span>
              )}
            </div>
          </div>

          {/* ---------- texte ---------- */}
          {editing ? (
            <form
              className="stack-sm"
              onSubmit={(e) => {
                e.preventDefault();
                patch.mutate({ body: { version: m.version, subject: m.channel === "email" ? draft.subject : null, body: draft.body } });
              }}
            >
              {m.channel === "email" && (
                <Input label="Objet" value={draft.subject} maxLength={300} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
              )}
              <Textarea
                label="Texte"
                rows={14}
                value={draft.body}
                maxLength={10000}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                hint="Conservez les repères [n] devant les informations issues des sources : ils permettent la vérification. Ils sont retirés à l'envoi."
              />
              <FormError error={patch.error} />
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <Button onClick={() => setEditing(false)}>Annuler</Button>
                <Button type="submit" variant="primary" loading={patch.isPending} disabled={!draft.body.trim()}>
                  Enregistrer et réévaluer
                </Button>
              </div>
            </form>
          ) : (
            <div className="ox-paper animate-fade">
              {m.subject && <div className="ox-subject">{m.subject}</div>}
              <CitedText text={m.body} cites={cites} active={active} onCite={focusSource} />
            </div>
          )}

          {editable && !editing && (
            <div className="row-wrap">
              <Button size="sm" icon={<Pencil />} onClick={startEdit}>
                Modifier le texte
              </Button>
              <div className="row" style={{ gap: 6 }}>
                <Select aria-label="Réécriture" value={rewriteAction} onChange={(e) => setRewriteAction(e.target.value)} style={{ height: 32, maxWidth: 260 }}>
                  {REWRITES.map((r) => (
                    <option key={r.value} value={r.value} disabled={llm === false && !r.local}>
                      {r.label}
                      {llm === false && !r.local ? " (IA requise)" : ""}
                    </option>
                  ))}
                </Select>
                <Button size="sm" icon={<Wand2 />} onClick={() => rewrite.mutate({ action: rewriteAction })} loading={rewrite.isPending}>
                  Réécrire
                </Button>
              </div>
              <Button size="sm" variant="ghost" icon={<RefreshCw />} onClick={() => requality.mutate()} loading={requality.isPending}>
                Recalculer la qualité
              </Button>
            </div>
          )}
          {editable && !editing && llm === false && (
            <p className="muted xs" style={{ marginTop: -8 }}>
              IA générative non configurée : seule la réduction par règles (raccourcir) fonctionne ; la qualité est recalculée sans IA juge.
            </p>
          )}

          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card title="Qualité" subtitle="Évaluation automatique, recalculée à chaque modification.">
              <QualityPanel quality={m.quality} />
            </Card>
            <Card title={`Sources citées (${cites.size})`} subtitle="Chaque [n] renvoie à un passage de la base de connaissances.">
              <SourceList citations={m.citations} active={active} onSelect={setActive} />
            </Card>
          </div>

          {status !== "rejeté" && (
            <Card title="Contrôles avant envoi" subtitle="Indicatifs : le serveur revérifie chaque garde-fou au moment de l'envoi.">
              {account.isLoading ? (
                <Skeleton height={120} />
              ) : (
                <ul className="ox-checks">
                  {checks.map((c, i) => (
                    <Check3 key={i} state={c.state}>
                      {c.text}
                    </Check3>
                  ))}
                </ul>
              )}
              {send.error && (
                <div style={{ marginTop: 12 }}>
                  <FormError error={send.error} />
                </div>
              )}
            </Card>
          )}

          <details className="ox-details">
            <summary>Détails techniques de la génération</summary>
            <KeyValues
              items={[
                ["Méthode", cap(m.generationMethod)],
                ["Modèle", m.model ?? "—"],
                ["Version du prompt", m.promptVersion ?? "—"],
                ["Langue", m.language ?? "—"],
                ["Version du message", m.version],
                ["Validé le", m.validatedAt ? dateTime(m.validatedAt) : "—"],
              ]}
            />
            {m.promptUsed && (
              <>
                <div className="ox-section-title" style={{ marginTop: 12 }}>
                  Prompt utilisé
                </div>
                <pre className="ox-pre">{m.promptUsed}</pre>
              </>
            )}
          </details>
        </div>
      )}

      <Modal
        open={rejecting}
        onClose={() => setRejecting(false)}
        title="Rejeter ce message"
        subtitle="Le motif est conservé dans le journal et aide à améliorer les prochaines générations."
        footer={
          <>
            <Button onClick={() => setRejecting(false)}>Annuler</Button>
            <Button variant="danger" icon={<Ban />} loading={reject.isPending} onClick={() => reject.mutate({ reason: reason.trim() || null })}>
              Rejeter
            </Button>
          </>
        }
      >
        <div className="stack-sm">
          <div className="row-wrap">
            {REJECT_REASONS.map((r) => (
              <button key={r} type="button" className="chip" aria-pressed={reason === r} onClick={() => setReason(r)}>
                {r}
              </button>
            ))}
          </div>
          <Textarea label="Motif" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Précisez ce qui ne convient pas…" />
          <FormError error={reject.error} />
        </div>
      </Modal>
    </Drawer>
  );
}
