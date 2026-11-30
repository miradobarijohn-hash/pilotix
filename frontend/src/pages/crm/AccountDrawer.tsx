import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRightLeft,
  BadgeCheck,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  FileText,
  Mail,
  MailX,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  Radar,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  XCircle,
  Zap,
} from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { ApiError, Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { ContributionChart } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Drawer,
  Dropdown,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  Input,
  KeyValues,
  Modal,
  Progress,
  ScoreRing,
  Segmented,
  Skeleton,
  SkeletonRows,
  StatusBadge,
  Tabs,
  Textarea,
  TierBadge,
  confirm,
} from "../../components/ui";
import { cx, date, dateTime, money, num, pct, relative } from "../../lib/format";
import { AccountForm } from "./AccountForm";
import { ContactForm } from "./ContactForm";
import { TaskForm } from "./TaskForm";
import {
  AiMeta,
  EmailStatus,
  FIELD_LABELS,
  OwnerChip,
  capitalize,
  consentState,
  useTeam,
  type AccountDetail,
  type Contact,
  type ScoreResult,
  type Signal,
} from "./shared";
import "./crm.css";

type TabKey = "fiche" | "contacts" | "score" | "enrichissement" | "historique" | "similaires" | "ventes";

/**
 * Fiche compte partagée par les pages Prospects et Clients. Liée au paramètre `:id` de l'URL :
 * la page parente l'ouvre en naviguant vers `/<route>/<id>` et la ferme en revenant à `/<route>`.
 */
export function AccountDrawer({ accountId, onClose, onOpenAccount }: { accountId: string | undefined; onClose: () => void; onOpenAccount: (id: string) => void }) {
  const { canWrite } = useAuth();
  const navigate = useNavigate();
  const team = useTeam();
  const q = useApi<AccountDetail>(accountId ? `/accounts/${accountId}` : null);
  const a = q.data && q.data.id === accountId ? q.data : undefined;
  const [tab, setTab] = useState<TabKey>("fiche");
  const [editing, setEditing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [planning, setPlanning] = useState(false);

  useEffect(() => setTab("fiche"), [accountId]);
  // Le panneau place le focus sur le premier champ (ici une case de qualification, plus bas) : on le ramène
  // sur l'onglet actif pour que la fiche s'ouvre en haut.
  const loadedId = a?.id;
  useEffect(() => {
    if (!loadedId) return;
    const t = setTimeout(() => document.querySelector<HTMLElement>('.drawer [role="tab"][aria-selected="true"]')?.focus(), 80);
    return () => clearTimeout(t);
  }, [loadedId]);

  const del = useApiMutation<{ message: string }, void>("del", `/accounts/${accountId}`, {
    invalidate: ["/accounts", "/dashboard", "/opportunities"],
    success: (r) => r.message,
    onSuccess: onClose,
  });

  const remove = async () => {
    if (!a) return;
    const ok = await confirm({
      title: `Supprimer « ${a.name} » ?`,
      message: "La fiche, ses contacts et son historique seront supprimés. Les adresses e-mail sont ajoutées à la liste d'exclusion pour ne plus jamais être recontactées. Cette action est irréversible.",
      confirmLabel: "Supprimer définitivement",
      danger: true,
    });
    if (ok) del.mutate();
  };

  const isClient = a?.kind === "client";
  const tabs = [
    { key: "fiche", label: "Fiche" },
    { key: "contacts", label: "Contacts", count: a?.contacts.length },
    { key: "score", label: "Score" },
    { key: "enrichissement", label: "Enrichissement" },
    { key: "historique", label: "Historique" },
    { key: "similaires", label: "Similaires" },
    { key: "ventes", label: "Ventes", hidden: !isClient && !(a && a.lifetimeRevenue > 0) },
  ];

  return (
    <Drawer
      open={!!accountId}
      onClose={onClose}
      wide
      title={a?.name ?? (q.error ? "Fiche indisponible" : "Chargement…")}
      subtitle={
        a && (
          <span className="row-wrap" style={{ gap: 6 }}>
            <Badge tone={isClient ? "success" : "outline"}>{isClient ? "Client" : "Prospect"}</Badge>
            <StatusBadge status={a.stage} />
            <TierBadge tier={a.scoreTier} />
            <span className="muted xs">· {team.name(a.ownerId)}</span>
          </span>
        )
      }
      footer={
        a &&
        canWrite && (
          <div className="row-wrap" style={{ width: "100%", justifyContent: "space-between" }}>
            <Button variant="ghost" icon={<Trash2 />} onClick={remove} loading={del.isPending} style={{ color: "var(--danger)" }}>
              Supprimer
            </Button>
            <div className="row-wrap">
              <Button icon={<CalendarPlus />} onClick={() => setPlanning(true)}>
                Planifier
              </Button>
              <Button icon={<Pencil />} onClick={() => setEditing(true)}>
                Modifier
              </Button>
              {isClient ? (
                <Button variant="primary" icon={<Plus />} onClick={() => navigate(`/pipeline?compte=${a.id}`)}>
                  Opportunité
                </Button>
              ) : (
                a.stage !== "Converti" && (
                  <Button variant="primary" icon={<ArrowRightLeft />} onClick={() => setConverting(true)}>
                    Convertir
                  </Button>
                )
              )}
            </div>
          </div>
        )
      }
    >
      {q.error && !a ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !a ? (
        <div className="stack">
          <Skeleton height={90} />
          <SkeletonRows rows={8} cols={2} />
        </div>
      ) : (
        <div className="stack">
          <Tabs items={tabs} value={tab} onChange={(k) => setTab(k as TabKey)} />
          <div className="animate-fade" key={tab}>
            {tab === "fiche" && <OverviewPanel a={a} />}
            {tab === "contacts" && <ContactsPanel a={a} />}
            {tab === "score" && <ScorePanel accountId={a.id} />}
            {tab === "enrichissement" && <EnrichmentPanel a={a} />}
            {tab === "historique" && <HistoryPanel accountId={a.id} />}
            {tab === "similaires" && <SimilarPanel accountId={a.id} onOpen={onOpenAccount} />}
            {tab === "ventes" && <SalesPanel accountId={a.id} lifetimeRevenue={a.lifetimeRevenue} />}
          </div>
        </div>
      )}
      {editing && a && <AccountForm open account={a} kind={a.kind} onClose={() => setEditing(false)} />}
      {converting && a && <ConvertModal a={a} onClose={() => setConverting(false)} />}
      {planning && a && <TaskForm account={{ id: a.id, name: a.name }} onClose={() => setPlanning(false)} />}
    </Drawer>
  );
}

/* ---------- Fiche ---------- */
function OverviewPanel({ a }: { a: AccountDetail }) {
  const { canWrite } = useAuth();
  const team = useTeam();
  const [summary, setSummary] = useState<{ summary: string; method: string; generatedAt: string; simulation: boolean } | null>(null);
  const gen = useApiMutation<{ summary: string; method: string; generatedAt: string; simulation: boolean }, void>("post", `/accounts/${a.id}/summary`, {
    invalidate: [`/accounts/${a.id}`],
    success: "Résumé généré.",
    onSuccess: setSummary,
  });
  const patch = useApiMutation<AccountDetail, Record<string, unknown>>("patch", `/accounts/${a.id}`, {
    invalidate: [`/accounts/${a.id}`, "/accounts"],
    success: "Qualification mise à jour.",
  });
  const text = summary?.summary ?? a.aiSummary;
  const consent = consentState(a.contacts);
  const dq = a.dataQualityDetail;

  return (
    <div className="stack">
      <div className="callout callout-ai">
        <Sparkles />
        <div className="grow stack-sm">
          <div className="spread">
            <span className="strong">Résumé IA</span>
            {canWrite && (
              <Button size="sm" variant="soft" icon={<Sparkles />} loading={gen.isPending} onClick={() => gen.mutate()}>
                {text ? "Régénérer" : "Générer"}
              </Button>
            )}
          </div>
          {text ? (
            <>
              <p className="small" style={{ margin: 0 }}>{text}</p>
              <div className="row-wrap xs muted">
                {summary ? <AiMeta method={summary.method} simulation={summary.simulation} /> : null}
                <span>Généré {relative(summary?.generatedAt ?? a.aiSummaryAt)} à partir des seuls faits de la fiche.</span>
              </div>
            </>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Trois phrases : qui est l'entreprise, pourquoi la contacter maintenant, quel angle adopter. Les noms des contacts sont masqués avant l'envoi au modèle.
            </p>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="crm-box">
          <h4 className="crm-section-title">Entreprise</h4>
          <KeyValues
            items={[
              ["Secteur", a.sector],
              ["Ville", a.city],
              ["Effectif", a.employees != null ? `${num(a.employees)} salariés` : null],
              ["Budget estimé", a.estimatedBudget != null ? money(a.estimatedBudget) : null],
              ["Site web", a.website ? <a href={a.website.startsWith("http") ? a.website : `https://${a.website}`} target="_blank" rel="noreferrer">{a.domain ?? a.website}</a> : a.domain],
              ["Origine", a.origin],
            ]}
          />
        </div>
        <div className="crm-box">
          <h4 className="crm-section-title">Suivi commercial</h4>
          <KeyValues
            items={[
              ["Étape", <StatusBadge status={a.stage} />],
              ["Propriétaire", <OwnerChip name={team.name(a.ownerId)} />],
              ["Offre envisagée", a.expectedOffer ? `${a.expectedOffer}${a.offerType ? ` (${a.offerType.toLowerCase()})` : ""}` : a.offerType],
              ["Dernier contact", a.lastContactAt ? <span title={dateTime(a.lastContactAt)}>{relative(a.lastContactAt)}</span> : "Jamais"],
              ...(a.kind === "client" || a.lifetimeRevenue > 0 ? ([["CA cumulé", <b className="num">{money(a.lifetimeRevenue)}</b>]] as [ReactNode, ReactNode][]) : []),
              ["Créé le", date(a.createdAt)],
            ]}
          />
        </div>
      </div>

      {(a.needSummary || a.nextAction) && (
        <div className="crm-box stack-sm">
          {a.needSummary && (
            <div>
              <h4 className="crm-section-title">Besoin exprimé</h4>
              <p className="small" style={{ margin: 0 }}>{a.needSummary}</p>
            </div>
          )}
          {a.nextAction && (
            <div>
              <h4 className="crm-section-title">Prochaine action</h4>
              <p className="small" style={{ margin: 0 }}>{a.nextAction}</p>
            </div>
          )}
        </div>
      )}

      <div className="grid-2">
        <div className="crm-box stack-sm">
          <h4 className="crm-section-title">Appréciation</h4>
          {(
            [
              ["Engagement", a.engagement],
              ["Intensité du besoin", a.needIntensity],
              ["Urgence", a.urgency],
            ] as const
          ).map(([l, v]) => (
            <div key={l}>
              <div className="spread xs">
                <span>{l}</span>
                <b className="num">{v}</b>
              </div>
              <Progress value={v} label={l} />
            </div>
          ))}
        </div>
        <div className="crm-box stack-sm">
          <h4 className="crm-section-title">Qualification</h4>
          <div className="crm-qual">
            {Object.entries(a.qualificationItems).map(([k, label]) => (
              <Checkbox
                key={k}
                label={<span className="small">{label}</span>}
                checked={!!a.qualification?.[k]}
                disabled={!canWrite || patch.isPending}
                onChange={(e) => patch.mutate({ version: a.version, qualification: { ...a.qualification, [k]: e.target.checked } })}
              />
            ))}
          </div>
          <div className="muted xs">
            {Object.keys(a.qualificationItems).filter((k) => a.qualification?.[k]).length} / {Object.keys(a.qualificationItems).length} points vérifiés
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="crm-box stack-sm">
          <div className="spread">
            <h4 className="crm-section-title" style={{ margin: 0 }}>Qualité des données</h4>
            <b className="num">{dq.score} %</b>
          </div>
          <Progress value={dq.score} label="Qualité des données" />
          {dq.missing.length ? (
            <div className="crm-tags">
              {dq.missing.map((m) => (
                <Badge key={m} tone="warning">{m}</Badge>
              ))}
            </div>
          ) : (
            <span className="small text-success row"><CheckCircle2 size={14} /> Fiche complète</span>
          )}
        </div>
        <div className="crm-box stack-sm">
          <h4 className="crm-section-title">Consentement (RGPD)</h4>
          <Badge tone={consent.tone} icon={<ShieldCheck size={13} />}>{consent.label}</Badge>
          {a.contacts.slice(0, 3).map((c) => {
            const k = c.consents[0];
            return (
              <div key={c.id} className="xs muted">
                <b style={{ color: "var(--text-2)" }}>{c.fullName}</b> :{" "}
                {c.unsubscribed ? "désinscrit" : k ? `${k.basis}, source « ${k.source} », conservé jusqu'au ${date(k.retentionUntil)}` : "aucune base légale"}
              </div>
            );
          })}
        </div>
      </div>

      {a.tags.length > 0 && (
        <div className="crm-tags">
          {a.tags.map((t) => (
            <Badge key={t} tone="primary">#{t}</Badge>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Contacts ---------- */
type Verify = { email: string; status: string; reason?: string };

function ContactsPanel({ a }: { a: AccountDetail }) {
  const { canWrite } = useAuth();
  const [form, setForm] = useState<{ contact: Contact | null } | null>(null);
  const [checks, setChecks] = useState<Record<string, Verify>>({});
  const inv = [`/accounts/${a.id}`, "/accounts"];
  const verify = useApiMutation<Verify[], { emails: string[] }>("post", "/emails/verify", {
    onSuccess: (res) => setChecks((c) => ({ ...c, ...Object.fromEntries(res.map((r) => [r.email, r])) })),
    success: (res) => (res.length === 1 ? `Vérification : ${res[0]!.reason ?? res[0]!.status}` : `${res.length} adresses vérifiées.`),
  });
  const primary = useApiMutation<Contact, { id: string; body: { isPrimary: boolean } }>("patch", (v) => `/contacts/${v.id}`, { invalidate: inv, success: "Contact principal modifié." });
  const unsub = useApiMutation<{ message: string }, { id: string }>("post", (v) => `/contacts/${v.id}/unsubscribe`, { invalidate: inv, success: (r) => r.message });
  const del = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/contacts/${v.id}`, { invalidate: inv, success: (r) => r.message });

  const emails = a.contacts.map((c) => c.email).filter((e): e is string => !!e);

  return (
    <div className="stack">
      {canWrite && (
        <div className="row-wrap" style={{ justifyContent: "flex-end" }}>
          {emails.length > 1 && (
            <Button size="sm" icon={<BadgeCheck />} loading={verify.isPending} onClick={() => verify.mutate({ emails })}>
              Vérifier toutes les adresses
            </Button>
          )}
          <Button size="sm" variant="primary" icon={<UserPlus />} onClick={() => setForm({ contact: null })}>
            Ajouter un contact
          </Button>
        </div>
      )}
      {a.contacts.length === 0 ? (
        <EmptyState icon={<UserPlus />} title="Aucun contact">
          Ajoutez au moins un interlocuteur avec sa base légale pour pouvoir lui écrire et convertir la fiche.
        </EmptyState>
      ) : (
        <div className="stack-sm">
          {a.contacts.map((c) => {
            const v = c.email ? checks[c.email] : undefined;
            return (
              <div key={c.id} className="crm-box crm-contact animate-in">
                <span className="avatar" aria-hidden>
                  {(c.firstName?.[0] ?? c.fullName[0] ?? "?").toUpperCase()}
                  {(c.lastName?.[0] ?? "").toUpperCase()}
                </span>
                <div className="grow stack-sm" style={{ gap: 4, minWidth: 0 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <span className="strong">{c.fullName}</span>
                    {c.isPrimary && <Badge tone="primary" icon={<Star size={12} />}>Principal</Badge>}
                    {c.unsubscribed && <Badge tone="danger" icon={<MailX size={12} />}>Désinscrit</Badge>}
                  </div>
                  {c.jobTitle && <span className="muted small">{c.jobTitle}</span>}
                  <div className="row-wrap small" style={{ gap: 10 }}>
                    {c.email && (
                      <span className="row" style={{ gap: 6 }}>
                        <Mail size={14} className="faint" />
                        <a href={`mailto:${c.email}`} className="truncate">{c.email}</a>
                        <EmailStatus status={v?.status ?? c.emailStatus} />
                      </span>
                    )}
                    {c.phone && (
                      <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="row" style={{ gap: 6 }}>
                        <Phone size={14} className="faint" />
                        {c.phone}
                      </a>
                    )}
                    {c.linkedinUrl && (
                      <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="row" style={{ gap: 6 }}>
                        <ExternalLink size={14} /> LinkedIn
                      </a>
                    )}
                  </div>
                  {v?.reason && <span className="xs muted">Vérification : {v.reason}</span>}
                  <span className="xs muted">
                    {c.consents[0] ? `Base légale : ${c.consents[0].basis} · source « ${c.consents[0].source} »` : "Aucune base légale enregistrée"}
                  </span>
                </div>
                {canWrite && (
                  <Dropdown
                    trigger={(p) => <IconButton label={`Actions pour ${c.fullName}`} icon={<MoreHorizontal />} size="sm" {...p} />}
                    width={240}
                  >
                    {(close) => (
                      <>
                        <button className="menu-item" onClick={() => { close(); setForm({ contact: c }); }}>
                          <Pencil /> Modifier
                        </button>
                        {!c.isPrimary && (
                          <button className="menu-item" onClick={() => { close(); primary.mutate({ id: c.id, body: { isPrimary: true } }); }}>
                            <Star /> Définir comme principal
                          </button>
                        )}
                        {c.email && (
                          <button className="menu-item" onClick={() => { close(); verify.mutate({ emails: [c.email!] }); }}>
                            <BadgeCheck /> Vérifier l'e-mail
                          </button>
                        )}
                        {!c.unsubscribed && (
                          <button
                            className="menu-item"
                            onClick={async () => {
                              close();
                              if (await confirm({ title: `Désinscrire ${c.fullName} ?`, message: "Le contact ne recevra plus aucun message et sera retiré de toutes les séquences en cours.", confirmLabel: "Désinscrire", danger: true }))
                                unsub.mutate({ id: c.id });
                            }}
                          >
                            <MailX /> Désinscrire
                          </button>
                        )}
                        <div className="menu-sep" />
                        <button
                          className="menu-item"
                          style={{ color: "var(--danger)" }}
                          onClick={async () => {
                            close();
                            if (await confirm({ title: `Supprimer ${c.fullName} ?`, message: "Son adresse e-mail sera ajoutée à la liste d'exclusion. Cette action est irréversible.", confirmLabel: "Supprimer", danger: true }))
                              del.mutate({ id: c.id });
                          }}
                        >
                          <Trash2 /> Supprimer
                        </button>
                      </>
                    )}
                  </Dropdown>
                )}
              </div>
            );
          })}
        </div>
      )}
      {form && <ContactForm accountId={a.id} domain={a.domain} contact={form.contact} onClose={() => setForm(null)} />}
    </div>
  );
}

/* ---------- Score ---------- */
type ScoreResponse = { active: "rules" | "ml"; thresholds: { hot: number; warm: number }; rules?: ScoreResult; ml?: ScoreResult | null };

export function ScoreExplanation({ s, thresholds }: { s: ScoreResult; thresholds?: { hot: number; warm: number } }) {
  const sum = s.baseValue + s.contributions.reduce((acc, c) => acc + c.impact, 0);
  const capped = Math.abs(sum - s.value) >= 1;
  return (
    <div className="stack">
      <div className="crm-score-head">
        <ScoreRing value={s.value} size={68} />
        <div className="stack-sm" style={{ gap: 4 }}>
          <div className="row-wrap">
            <TierBadge tier={s.tier} />
            <AiMeta method={s.method} extra={<Badge tone="outline">{s.modelVersion}</Badge>} />
          </div>
          {s.method === "ml" && s.probability != null && (
            <span className="small">
              Probabilité de conversion : <b className="num">{pct(s.probability, 1, true)}</b>
              {s.ciLow != null && s.ciHigh != null && (
                <span className="muted"> (intervalle {pct(s.ciLow, 0, true)} à {pct(s.ciHigh, 0, true)})</span>
              )}
            </span>
          )}
          {thresholds && (
            <span className="muted xs">
              Chaud à partir de {thresholds.hot}, tiède à partir de {thresholds.warm}.{s.computedAt ? ` Calculé ${relative(s.computedAt)}.` : ""}
            </span>
          )}
        </div>
      </div>
      <ContributionChart
        base={s.baseValue}
        baseLabel={s.method === "ml" ? "Valeur moyenne" : "Base"}
        contributions={s.contributions.map((c) => ({ label: c.label, impact: c.impact, detail: c.explanation }))}
        total={s.value}
      />
      {capped && <span className="muted xs">Le score est borné entre 0 et 100 : la somme brute des contributions ({num(sum, 1)}) a été ramenée à {s.value}.</span>}
      <ul className="stack-sm small" style={{ margin: 0, paddingLeft: 18 }}>
        {s.contributions.slice(0, 6).map((c) => (
          <li key={c.feature}>
            <span className={c.impact >= 0 ? "text-success" : "text-danger"}>{c.impact >= 0 ? "▲" : "▼"}</span> {c.explanation}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScorePanel({ accountId }: { accountId: string }) {
  const q = useApi<ScoreResponse>(`/accounts/${accountId}/score`);
  const [view, setView] = useState<"rules" | "ml" | null>(null);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={320} />;
  const d = q.data;
  const current = view ?? (d.active === "ml" && d.ml ? "ml" : "rules");
  const s = current === "ml" ? d.ml : d.rules;
  return (
    <div className="stack">
      <div className="spread">
        <span className="small muted">
          Méthode active : <b>{d.active === "ml" ? "apprentissage automatique" : "règles pondérées"}</b>
        </span>
        <Segmented
          label="Méthode affichée"
          value={current}
          onChange={setView}
          options={[
            { value: "rules", label: "Règles" },
            ...(d.ml ? [{ value: "ml" as const, label: "Modèle ML" }] : []),
          ]}
        />
      </div>
      {s ? <ScoreExplanation s={s} thresholds={d.thresholds} /> : <EmptyState title="Score indisponible">Aucun score n'a encore été calculé pour cette fiche.</EmptyState>}
      <Link to="/scoring" className="small">Régler les pondérations et les seuils du scoring</Link>
    </div>
  );
}

/* ---------- Enrichissement ---------- */
type Proposal = { id: string; field: string; value: string; source: string; confidence: number; status: string; method: string; createdAt: string };

function EnrichmentPanel({ a }: { a: AccountDetail }) {
  const { canWrite } = useAuth();
  const list = useApi<Proposal[]>(`/accounts/${a.id}/enrichment`);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showText, setShowText] = useState(false);
  const inv = [`/accounts/${a.id}`, "/accounts"];
  const run = useApiMutation<{ proposals: Proposal[]; warnings: string[] }, Record<string, unknown>>("post", `/accounts/${a.id}/enrich`, {
    invalidate: [`/accounts/${a.id}/enrichment`],
    success: (r) => (r.proposals.length ? `${r.proposals.length} proposition(s) à valider.` : "Aucune nouvelle information trouvée."),
    onSuccess: (r) => setWarnings(r.warnings),
    silentError: true,
  });
  const accept = useApiMutation<Proposal, { id: string }>("post", (v) => `/enrichment/${v.id}/accept`, { invalidate: inv, success: (r) => `${FIELD_LABELS[r.field] ?? r.field} mis à jour sur la fiche.` });
  const reject = useApiMutation<Proposal, { id: string }>("post", (v) => `/enrichment/${v.id}/reject`, { invalidate: [`/accounts/${a.id}/enrichment`], success: "Proposition rejetée." });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const url = String(f.get("url") ?? "").trim();
    const text = String(f.get("text") ?? "").trim();
    run.mutate({ url: url || null, text: text || null, frenchRegistry: f.get("frenchRegistry") === "on" });
  };

  const items = list.data ?? [];
  const pending = items.filter((p) => p.status === "proposed");
  const done = items.filter((p) => p.status !== "proposed");

  return (
    <div className="stack">
      {canWrite && (
        <form className="crm-box stack-sm" onSubmit={submit}>
          <h4 className="crm-section-title">Rechercher des informations</h4>
          <Input name="url" label="Page à analyser" placeholder="https://…" defaultValue={a.website ?? ""} hint="Par défaut le site de l'entreprise. Rien n'est modifié sans votre validation." />
          {showText ? (
            <Textarea name="text" label="Ou collez un texte (article, page « À propos »…)" rows={4} />
          ) : (
            <button type="button" className="crm-link small" onClick={() => setShowText(true)}>
              Coller un texte plutôt qu'une adresse
            </button>
          )}
          <Checkbox name="frenchRegistry" label={<span className="small">Interroger aussi l'annuaire des entreprises françaises</span>} />
          <FormError error={run.error as ApiError | null} />
          <div>
            <Button type="submit" variant="primary" icon={<Zap />} loading={run.isPending}>
              Lancer l'enrichissement
            </Button>
          </div>
        </form>
      )}
      {warnings.length > 0 && (
        <Callout tone="warning" title="À noter">
          {warnings.join(" ")}
        </Callout>
      )}
      {list.isLoading ? (
        <SkeletonRows rows={3} cols={3} />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Zap />} title="Aucune proposition">
          Chaque valeur trouvée est présentée avec sa source et sa confiance ; une valeur sans source est écartée.
        </EmptyState>
      ) : (
        <>
          {pending.length > 0 && <h4 className="crm-section-title">À valider ({pending.length})</h4>}
          <div className="crm-list">
            {[...pending, ...done].map((p) => (
              <div key={p.id} className="crm-list-item" style={{ alignItems: "flex-start" }}>
                <div className="grow stack-sm" style={{ gap: 2, minWidth: 0 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <span className="strong small">{FIELD_LABELS[p.field] ?? capitalize(p.field)}</span>
                    <Badge tone={p.confidence >= 70 ? "success" : p.confidence >= 50 ? "warning" : "outline"}>Confiance {p.confidence} %</Badge>
                    <AiMeta method={p.method} />
                    {p.status !== "proposed" && <StatusBadge status={p.status} />}
                  </div>
                  <span className="small" style={{ overflowWrap: "anywhere" }}>{p.value}</span>
                  <span className="xs muted truncate">
                    Source :{" "}
                    {p.source.startsWith("http") ? (
                      <a href={p.source} target="_blank" rel="noreferrer">{p.source}</a>
                    ) : (
                      p.source
                    )}{" "}
                    · {relative(p.createdAt)}
                  </span>
                </div>
                {p.status === "proposed" && canWrite && (
                  <div className="row" style={{ flex: "none" }}>
                    <IconButton label="Rejeter" icon={<XCircle />} size="sm" onClick={() => reject.mutate({ id: p.id })} disabled={reject.isPending} />
                    <Button size="sm" variant="soft" icon={<CheckCircle2 />} onClick={() => accept.mutate({ id: p.id })} loading={accept.isPending && accept.variables?.id === p.id}>
                      Accepter
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Historique et signaux ---------- */
type TimelineEvent = { at: string; kind: string; title: string; actor?: string; aiInvolved?: boolean; done?: boolean; id?: string };

const EVENT_ICON: Record<string, ReactNode> = {
  message: <Mail size={14} />,
  reply: <MessageSquare size={14} />,
  task: <CalendarPlus size={14} />,
  signal: <Radar size={14} />,
  audit: <FileText size={14} />,
};
const EVENT_LABEL: Record<string, string> = { message: "Message", reply: "Réponse", task: "Tâche", signal: "Signal", audit: "Journal" };

/** Libellés lisibles des actions d'audit les plus courantes. */
const AUDIT_LABELS: Record<string, string> = {
  "account.created": "Fiche créée",
  "account.updated": "Fiche modifiée",
  "account.converted": "Prospect converti en opportunité",
  "account.merged": "Fusion de doublons",
  "account.enrichment_requested": "Enrichissement lancé",
  "account.enrichment_accepted": "Proposition d'enrichissement acceptée",
  "account.summary_generated": "Résumé IA généré",
  "account.imported": "Import",
  "contact.created": "Contact ajouté",
  "contact.updated": "Contact modifié",
  "contact.deleted": "Contact supprimé",
};

export function SignalActions({ s, compact }: { s: Signal; compact?: boolean }) {
  const { canWrite } = useAuth();
  const verify = useApiMutation<Signal, { id: string; body: { valid: boolean } }>("post", (v) => `/signals/${v.id}/verify`, {
    invalidate: ["/signals", `/accounts/${s.accountId}`, "/accounts"],
    success: (r) => (r.verified ? "Signal confirmé : le score du compte est recalculé." : "Signal écarté."),
  });
  if (!canWrite) return null;
  const confirmBtn = (label: string) =>
    compact ? (
      <IconButton size="sm" variant="soft" label={label} icon={<CheckCircle2 />} onClick={() => verify.mutate({ id: s.id, body: { valid: true } })} loading={verify.isPending && verify.variables?.body.valid === true} />
    ) : (
      <Button size="sm" variant="soft" icon={<CheckCircle2 />} onClick={() => verify.mutate({ id: s.id, body: { valid: true } })} loading={verify.isPending && verify.variables?.body.valid === true}>
        {label}
      </Button>
    );
  const rejectBtn = (label: string) =>
    compact ? (
      <IconButton size="sm" label={label} icon={<XCircle />} onClick={() => verify.mutate({ id: s.id, body: { valid: false } })} loading={verify.isPending && verify.variables?.body.valid === false} />
    ) : (
      <Button size="sm" variant="ghost" icon={<XCircle />} onClick={() => verify.mutate({ id: s.id, body: { valid: false } })} loading={verify.isPending && verify.variables?.body.valid === false}>
        {label}
      </Button>
    );
  return (
    <div className="row" style={{ gap: 4, flex: "none" }}>
      {s.verified !== true && confirmBtn("Confirmer le signal")}
      {s.verified !== false && rejectBtn("Écarter le signal")}
    </div>
  );
}

export function SignalStatus({ verified }: { verified: boolean | null }) {
  if (verified === true) return <Badge tone="success">Confirmé</Badge>;
  if (verified === false) return <Badge tone="danger">Écarté</Badge>;
  return <Badge tone="warning">À vérifier</Badge>;
}

function HistoryPanel({ accountId }: { accountId: string }) {
  const tl = useApi<TimelineEvent[]>(`/accounts/${accountId}/timeline`);
  const sig = useApi<Page<Signal>>("/signals", { accountId, pageSize: 20 });
  return (
    <div className="stack">
      <div>
        <h4 className="crm-section-title">Signaux d'achat</h4>
        {sig.isLoading ? (
          <Skeleton height={60} />
        ) : !sig.data?.items.length ? (
          <p className="muted small">Aucun signal détecté pour ce compte.</p>
        ) : (
          <div className="crm-list">
            {sig.data.items.map((s) => (
              <div key={s.id} className="crm-list-item" style={{ alignItems: "flex-start" }}>
                <Radar size={16} color="var(--primary)" style={{ marginTop: 3, flex: "none" }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <Badge tone="info">{capitalize(s.type)}</Badge>
                    <SignalStatus verified={s.verified} />
                    <span className="xs muted">force {num(s.strength * 100)} % · {relative(s.detectedAt)}</span>
                  </div>
                  <div className="small" style={{ marginTop: 4 }}>{s.title}</div>
                  <div className="xs muted">
                    {s.sourceUrl ? <a href={s.sourceUrl} target="_blank" rel="noreferrer">{s.sourceLabel ?? s.sourceUrl}</a> : s.sourceLabel} · méthode {s.method}
                  </div>
                </div>
                <SignalActions s={s} compact />
              </div>
            ))}
          </div>
        )}
      </div>
      <div>
        <h4 className="crm-section-title">Chronologie</h4>
        {tl.isLoading ? (
          <SkeletonRows rows={5} cols={2} />
        ) : tl.error ? (
          <ErrorState error={tl.error} onRetry={() => tl.refetch()} />
        ) : !tl.data?.length ? (
          <p className="muted small">Aucun événement pour l'instant.</p>
        ) : (
          <div className="timeline">
            {tl.data.slice(0, 60).map((e, i) => (
              <div key={`${e.kind}-${e.id ?? i}-${e.at}`} className="timeline-item">
                <div className="row-wrap" style={{ gap: 6 }}>
                  <span className="row muted xs" style={{ gap: 4 }}>
                    {EVENT_ICON[e.kind] ?? <FileText size={14} />}
                    {EVENT_LABEL[e.kind] ?? e.kind}
                  </span>
                  <span className="xs faint" title={dateTime(e.at)}>{relative(e.at)}</span>
                  {e.aiInvolved && <Badge tone="accent" icon={<Sparkles size={11} />}>IA</Badge>}
                  {e.kind === "task" && (e.done ? <Badge tone="success">Faite</Badge> : <Badge tone="outline">À faire</Badge>)}
                </div>
                <div className={cx("small", e.kind === "audit" && "muted")}>
                  {e.kind === "audit" ? AUDIT_LABELS[e.title] ?? e.title : e.title}
                  {e.actor && <span className="xs muted"> · {e.actor}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Comptes similaires ---------- */
type Similar = { id: string; name: string; sector: string | null; employees: number | null; outcome: string; similarity: number; scoreValue: number | null };

function SimilarPanel({ accountId, onOpen }: { accountId: string; onOpen: (id: string) => void }) {
  const q = useApi<Similar[]>(`/accounts/${accountId}/similar`);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonRows rows={5} cols={3} />;
  if (!q.data.length) return <EmptyState title="Aucun compte comparable">Il faut des comptes du même type d'offre pour établir une comparaison.</EmptyState>;
  const won = q.data.filter((s) => s.outcome === "gagné").length;
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>
        Comptes au profil le plus proche (secteur, taille, budget, engagement) et leur issue : {won} sur {q.data.length} sont devenus clients.
      </p>
      <div className="crm-list">
        {q.data.map((s) => (
          <button key={s.id} type="button" className="crm-list-item menu-item" style={{ borderRadius: 0 }} onClick={() => onOpen(s.id)}>
            <ScoreRing value={s.scoreValue} size={32} />
            <span className="grow" style={{ textAlign: "left", minWidth: 0 }}>
              <span className="strong small truncate" style={{ display: "block" }}>{s.name}</span>
              <span className="xs muted">
                {s.sector ?? "Secteur inconnu"} · {s.employees != null ? `${num(s.employees)} salariés` : "effectif inconnu"}
              </span>
            </span>
            <span className="stack-sm" style={{ alignItems: "flex-end", gap: 2 }}>
              <StatusBadge status={s.outcome} tone={s.outcome === "gagné" ? "success" : s.outcome === "perdu" ? "danger" : "info"} />
              <span className="xs muted num">similarité {pct(s.similarity, 0, true)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Ventes (clients) ---------- */
type Quote = { id: string; number: string; status: string; issuedAt: string | null; total: number };
type Invoice = { id: string; number: string; status: string; issuedAt: string | null; dueAt: string | null; total: number; balance: number };

function SalesPanel({ accountId, lifetimeRevenue }: { accountId: string; lifetimeRevenue: number }) {
  const quotes = useApi<Page<Quote>>("/quotes", { accountId, pageSize: 10 });
  const invoices = useApi<Page<Invoice>>("/invoices", { accountId, pageSize: 10 });
  const balance = (invoices.data?.items ?? []).reduce((s, i) => s + (i.balance ?? 0), 0);
  return (
    <div className="stack">
      <div className="grid-2">
        <div className="crm-box">
          <div className="muted xs">Chiffre d'affaires cumulé</div>
          <div className="stat-value" style={{ marginTop: 4 }}>{money(lifetimeRevenue)}</div>
        </div>
        <div className="crm-box">
          <div className="muted xs">Reste à encaisser (10 dernières factures)</div>
          <div className={cx("stat-value", balance > 0 && "text-warning")} style={{ marginTop: 4 }}>{invoices.data ? money(balance) : "…"}</div>
        </div>
      </div>
      <DocList title="Devis" q={quotes} to={(id) => `/devis/${id}`} all="/devis" render={(d: Quote) => [d.number, d.issuedAt, d.total, d.status]} />
      <DocList title="Factures" q={invoices} to={(id) => `/facturation/${id}`} all="/facturation" render={(d: Invoice) => [d.number, d.issuedAt, d.total, d.status]} />
    </div>
  );
}

function DocList<T extends { id: string }>({
  title,
  q,
  to,
  all,
  render,
}: {
  title: string;
  q: { data?: Page<T>; isLoading: boolean; error: ApiError | null; refetch: () => unknown };
  to: (id: string) => string;
  all: string;
  render: (d: T) => [string, string | null, number, string];
}) {
  return (
    <div>
      <div className="spread">
        <h4 className="crm-section-title">
          {title} {q.data ? `(${q.data.total})` : ""}
        </h4>
        <Link to={all} className="xs">Tous les {title.toLowerCase()}</Link>
      </div>
      {q.isLoading ? (
        <Skeleton height={60} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.items.length ? (
        <p className="muted small">Aucun document.</p>
      ) : (
        <div className="crm-list">
          {q.data.items.map((d) => {
            const [num_, at, total, status] = render(d);
            return (
              <Link key={d.id} to={to(d.id)} className="crm-list-item" style={{ color: "inherit", textDecoration: "none" }}>
                <span className="mono small">{num_}</span>
                <span className="muted xs grow">{date(at)}</span>
                <span className="num small">{money(total)}</span>
                <StatusBadge status={status} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------- Conversion prospect → opportunité ---------- */
function ConvertModal({ a, onClose }: { a: AccountDetail; onClose: () => void }) {
  const navigate = useNavigate();
  const m = useApiMutation<{ opportunityId: string; name: string; stage: string }, Record<string, unknown>>("post", `/accounts/${a.id}/convert`, {
    invalidate: ["/accounts", "/opportunities", "/dashboard"],
    success: (r) => `Opportunité « ${r.name} » créée en ${r.stage}.`,
    silentError: true,
    onSuccess: (r) => {
      onClose();
      navigate(`/pipeline/${r.opportunityId}`);
    },
  });
  const err = m.error as ApiError | null;
  const primary = a.contacts.find((c) => c.isPrimary);
  const checks = [
    { ok: !!primary, label: "Un contact principal est identifié" },
    { ok: !!a.needSummary, label: "Le besoin est renseigné" },
    { ok: !!primary && primary.consents.length > 0 && !primary.consents[0]!.optedOut, label: "La base légale du contact est documentée" },
  ];
  const ready = checks.every((c) => c.ok);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amount = String(f.get("amount") ?? "").trim();
    m.mutate({ name: String(f.get("name") ?? "").trim() || null, amount: amount ? Number(amount) : 0, dueDate: String(f.get("dueDate") ?? "") || null });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Convertir en opportunité"
      subtitle="La fiche passe à l'étape « Converti » et une opportunité est ouverte en Découverte dans le pipeline."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-convert" loading={m.isPending} disabled={!ready}>
            Convertir
          </Button>
        </>
      }
    >
      <form id="crm-convert" className="stack" onSubmit={submit}>
        <div className="crm-box stack-sm">
          {checks.map((c) => (
            <span key={c.label} className={cx("row small", c.ok ? "text-success" : "text-danger")}>
              {c.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />} {c.label}
            </span>
          ))}
          {!ready && <span className="xs muted">Complétez la fiche (onglets Fiche et Contacts) avant de convertir.</span>}
        </div>
        <FormError error={err} />
        <Input name="name" label="Nom de l'opportunité" defaultValue={`${a.expectedOffer ?? "Opportunité"} — ${a.name}`} />
        <div className="form-grid">
          <Input name="amount" label="Montant estimé (Ar)" type="number" min={0} step={100000} defaultValue={a.estimatedBudget ?? ""} />
          <Input name="dueDate" label="Date de décision prévue" type="date" />
        </div>
      </form>
    </Modal>
  );
}
