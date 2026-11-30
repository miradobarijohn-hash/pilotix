/**
 * Éléments communs au domaine Ventes : types des réponses de l'API, réglages documentaires,
 * sélecteur de client, éditeur de lignes (devis / factures), totaux, PDF et envoi par e-mail.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, FileDown, Plus, Trash2, X } from "lucide-react";
import { ApiError, request, type Page } from "../../api/client";
import { invalidatePaths, useApi } from "../../api/hooks";
import { Button, Callout, Field, FormError, IconButton, Input, Modal, Spinner, Textarea, toast } from "../../components/ui";
import { cx, money, num, pct } from "../../lib/format";
import "./sales.css";

/* ------------------------------------------------------------------ types */
export type Kind = "Produit" | "Service";

export type DocLine = {
  id: string;
  position: number;
  productId: string | null;
  description: string;
  kind: string | null;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  lineTotal: number;
};

export type Quote = {
  id: string;
  number: string | null;
  revision: number;
  parentId: string | null;
  accountId: string;
  accountName: string | null;
  contactId: string | null;
  opportunityId: string | null;
  ownerId: string | null;
  status: string;
  issuedAt: string;
  validUntil: string;
  taxRate: number;
  subtotal: number;
  discountTotal: number;
  taxAmount: number;
  total: number;
  terms: string | null;
  notes: string | null;
  needsApproval: boolean;
  approvedAt: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  version: number;
  createdAt: string;
  lines: DocLine[];
  warnings?: string[];
};

export type Payment = { id: string; paidAt: string; amount: number; method: string; reference: string | null };

export type Invoice = {
  id: string;
  number: string | null;
  kind: "facture" | "avoir";
  creditedInvoiceId: string | null;
  quoteId: string | null;
  accountId: string;
  accountName: string | null;
  ownerId: string | null;
  status: string;
  issuedAt: string | null;
  dueAt: string | null;
  taxRate: number;
  subtotal: number;
  discountTotal: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  balance: number;
  terms: string | null;
  version: number;
  createdAt: string;
  lines: DocLine[];
  payments: Payment[];
};

export type Sale = {
  id: string;
  reference: string;
  accountId: string;
  accountName: string | null;
  item: string;
  productId: string | null;
  kind: string;
  quantity: number;
  soldAt: string;
  amount: number;
  status: string;
  cancelReason: string | null;
  ownerId: string | null;
  quoteId: string | null;
  invoiceId: string | null;
};

export type Product = {
  id: string;
  reference: string;
  name: string;
  category: string;
  kind: Kind;
  price: number;
  cost: number;
  margin: number;
  unit: string;
  description: string | null;
  imageUrl: string | null;
  active: boolean;
  sales?: { transactions: number; quantity: number | null; revenue: number | null };
};

export type AccountLite = { id: string; name: string; kind?: string; city?: string | null };

type Contact = { id: string; fullName: string; email: string | null; isPrimary: boolean; unsubscribed: boolean; jobTitle: string | null };
export type AccountDetail = AccountLite & { contacts: Contact[]; ownerId: string | null };

type TeamUser = { id: string; fullName: string; role: string; status: string };

/* ------------------------------------------------------------------ réglages */
export type DocSettings = {
  taxRate: number;
  quoteApprovalAmount: number;
  maxDiscountPct: number;
  paymentTermsDays: number;
  paymentTerms: string | null;
};

type SettingsResponse = {
  organization: { taxRate: number; paymentTerms: string | null };
  documents: { quoteApprovalAmount: number; maxDiscountPct: number; paymentTermsDays: number };
};

/** Taux de TVA et règles d'approbation de l'organisation (GET /settings). */
export function useDocSettings(): DocSettings | undefined {
  const q = useApi<SettingsResponse>("/settings", undefined, { staleTime: 5 * 60_000 });
  return useMemo(
    () =>
      q.data
        ? {
            taxRate: q.data.organization.taxRate,
            paymentTerms: q.data.organization.paymentTerms,
            ...q.data.documents,
          }
        : undefined,
    [q.data],
  );
}

/** Équipe : id → nom, et liste des commerciaux actifs. */
export function useTeam() {
  const q = useApi<TeamUser[]>("/users", undefined, { staleTime: 5 * 60_000 });
  return useMemo(() => {
    const users = q.data ?? [];
    const names = new Map(users.map((u) => [u.id, u.fullName]));
    const sellers = users.filter((u) => u.role !== "evaluateur" && u.status === "active");
    return { names, sellers, loading: q.isLoading };
  }, [q.data, q.isLoading]);
}

/** Catalogue actif (sélection de produits dans les formulaires). */
export function useActiveProducts() {
  const q = useApi<Page<Product>>("/products", { pageSize: 200, active: true }, { staleTime: 60_000 });
  return q.data?.items ?? [];
}

/* ------------------------------------------------------------------ outils */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function daysFromToday(d: string | null | undefined): number | null {
  if (!d) return null;
  const target = new Date(`${d.slice(0, 10)}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * POST avec en-tête Idempotency-Key : un double clic ou une nouvelle tentative réseau
 * ne crée pas deux devis, deux factures ou deux paiements.
 */
export function useIdempotentPost<TRes, TVars extends { path: string; body?: unknown; key: string }>(opts: {
  invalidate?: string[];
  success?: string | ((r: TRes) => string);
  onSuccess?: (r: TRes) => void;
}) {
  const qc = useQueryClient();
  return useMutation<TRes, ApiError, TVars>({
    mutationFn: (v) => request<TRes>("POST", v.path, { body: v.body ?? {}, headers: { "Idempotency-Key": v.key } }),
    onSuccess: (r) => {
      invalidatePaths(qc, opts.invalidate);
      const msg = typeof opts.success === "function" ? opts.success(r) : opts.success;
      if (msg) toast.success(msg);
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.error(e.userMessage),
  });
}

/* ------------------------------------------------------------------ PDF */
/**
 * Le backend génère le PDF et renvoie une URL signée (10 min). Si l'URL pointe vers notre API,
 * on récupère le fichier par le proxy (même origine) pour pouvoir signaler une erreur proprement.
 */
export async function openDocumentPdf(resource: "quotes" | "invoices", id: string, filename: string, mode: "preview" | "download") {
  const win = mode === "preview" ? window.open("", "_blank") : null;
  try {
    const { url } = await request<{ url: string }>("GET", `/${resource}/${id}/pdf`);
    const marker = "/api/v1/";
    const idx = url.indexOf(marker);
    const isOurs = idx >= 0 && url.includes("/files/local/");
    if (!isOurs) {
      if (mode === "preview" && win) win.location.href = url;
      else window.open(url, "_blank");
      return;
    }
    const blob = await request<Blob>("GET", `/${url.slice(idx + marker.length)}`, { as: "blob" });
    const objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    if (mode === "preview") {
      if (win) win.location.href = objectUrl;
      else window.open(objectUrl, "_blank");
    } else {
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch (e) {
    win?.close();
    const err = e as ApiError;
    toast.error(
      "PDF indisponible",
      err.status === 404 ? "Le PDF a été généré mais le fichier n'a pas pu être récupéré. Réessayez plus tard ou contactez l'administrateur." : err.userMessage,
    );
  }
}

/* ------------------------------------------------------------------ sélecteur de client */
export function AccountPicker({
  value,
  onChange,
  error,
  disabled,
  label = "Client",
  required,
}: {
  value: AccountLite | null;
  onChange: (a: AccountLite | null) => void;
  error?: string | null;
  disabled?: boolean;
  label?: string;
  required?: boolean;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(text, 250);
  const ref = useRef<HTMLDivElement>(null);
  const q = useApi<Page<AccountLite>>(open ? "/accounts" : null, { q: debounced || undefined, pageSize: 8, sort: "name" });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (value) {
    return (
      <Field label={label} required={required} error={error}>
        <div className="picked">
          <Building2 size={16} />
          <span className="grow truncate strong">{value.name}</span>
          {!disabled && <IconButton size="sm" label="Changer de client" icon={<X />} onClick={() => onChange(null)} />}
        </div>
      </Field>
    );
  }

  return (
    <Field label={label} required={required} error={error}>
      <div ref={ref} style={{ position: "relative" }}>
        <input
          className="input"
          value={text}
          placeholder="Rechercher un client ou un prospect…"
          aria-label={label}
          aria-invalid={!!error || undefined}
          disabled={disabled}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
        />
        {open && (
          <div className="menu" role="listbox" style={{ left: 0, right: 0, top: "calc(100% + 4px)" }}>
            {q.isLoading && (
              <div className="row muted small" style={{ padding: 8 }}>
                <Spinner size={14} /> Recherche…
              </div>
            )}
            {q.error && <div className="text-danger small" style={{ padding: 8 }}>{q.error.userMessage}</div>}
            {q.data && q.data.items.length === 0 && <div className="muted small" style={{ padding: 8 }}>Aucun compte ne correspond.</div>}
            {q.data?.items.map((a) => (
              <button
                key={a.id}
                type="button"
                role="option"
                aria-selected={false}
                className="menu-item"
                onClick={() => {
                  onChange({ id: a.id, name: a.name, kind: a.kind, city: a.city });
                  setOpen(false);
                  setText("");
                }}
              >
                <Building2 />
                <span className="grow truncate">{a.name}</span>
                <span className="faint xs">{[a.kind === "client" ? "Client" : "Prospect", a.city].filter(Boolean).join(" · ")}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Field>
  );
}

/* ------------------------------------------------------------------ lignes et totaux */
export type DraftLine = {
  key: string;
  productId: string | null;
  description: string;
  kind: Kind | null;
  quantity: number;
  unitPrice: number;
  discountPct: number;
};

export const emptyLine = (): DraftLine => ({ key: newKey(), productId: null, description: "", kind: "Service", quantity: 1, unitPrice: 0, discountPct: 0 });

export const lineFromDoc = (l: DocLine): DraftLine => ({
  key: l.id,
  productId: l.productId,
  description: l.description,
  kind: (l.kind as Kind | null) ?? null,
  quantity: l.quantity,
  unitPrice: l.unitPrice,
  discountPct: Number(l.discountPct) || 0,
});

/** Même calcul que le serveur : montants entiers en ariary, remise par ligne, TVA sur le net. */
export function lineNet(l: Pick<DraftLine, "quantity" | "unitPrice" | "discountPct">): number {
  return Math.round((l.quantity || 0) * (l.unitPrice || 0) * (1 - (l.discountPct || 0) / 100));
}

export function computeTotals(lines: Pick<DraftLine, "quantity" | "unitPrice" | "discountPct">[], taxRate: number) {
  const gross = lines.reduce((s, l) => s + (l.quantity || 0) * (l.unitPrice || 0), 0);
  const net = lines.reduce((s, l) => s + lineNet(l), 0);
  const tax = Math.round((net * taxRate) / 100);
  return { gross, discount: gross - net, net, tax, total: net + tax };
}

export function linesPayload(lines: DraftLine[]) {
  return lines.map((l) => ({
    productId: l.productId,
    description: l.description.trim() || null,
    kind: l.productId ? null : l.kind,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
  }));
}

/** Contrôles côté client (le serveur reste l'autorité). Renvoie les erreurs par clé de ligne. */
export function validateLines(lines: DraftLine[], maxDiscount: number | null): Record<string, string> {
  const errs: Record<string, string> = {};
  for (const l of lines) {
    if (!l.productId && !l.description.trim()) errs[l.key] = "Choisissez un produit ou saisissez une description.";
    else if (!Number.isInteger(l.quantity) || l.quantity < 1) errs[l.key] = "La quantité doit être un entier supérieur ou égal à 1.";
    else if (l.unitPrice < 0) errs[l.key] = "Le prix unitaire ne peut pas être négatif.";
    else if (l.discountPct < 0 || l.discountPct > 100) errs[l.key] = "La remise doit être comprise entre 0 et 100 %.";
    else if (maxDiscount !== null && l.discountPct > maxDiscount) errs[l.key] = `Remise limitée à ${num(maxDiscount)} % pour votre rôle.`;
  }
  return errs;
}

const toNum = (s: string) => {
  const n = Number(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export function LinesEditor({
  lines,
  onChange,
  products,
  errors,
  maxDiscountPct,
  discountCap,
}: {
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  products: Product[];
  errors: Record<string, string>;
  /** Plafond de remise sans approbation (réglages). */
  maxDiscountPct: number;
  /** Plafond dur imposé dans le formulaire (null = 100 %). */
  discountCap: number | null;
}) {
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const categories = useMemo(() => Array.from(new Set(products.map((p) => p.category))).sort((a, b) => a.localeCompare(b, "fr")), [products]);
  const update = (key: string, patch: Partial<DraftLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const pickProduct = (key: string, productId: string) => {
    if (!productId) return update(key, { productId: null });
    const p = byId.get(productId);
    if (p) update(key, { productId, description: p.name, kind: p.kind, unitPrice: p.price });
  };

  return (
    <div className="lines">
      <div className="lines-head" aria-hidden>
        <span>Produit ou service</span>
        <span className="right">Qté</span>
        <span className="right">Prix unitaire HT</span>
        <span className="right">Remise %</span>
        <span className="right">Total HT</span>
        <span />
      </div>
      {lines.map((l, i) => {
        const p = l.productId ? byId.get(l.productId) : undefined;
        const overCap = l.discountPct > maxDiscountPct;
        const priceChanged = p && p.price !== l.unitPrice;
        return (
          <div key={l.key} className={cx("line-row", errors[l.key] && "has-error")}>
            <div className="line-main">
              <select
                className="select"
                aria-label={`Produit de la ligne ${i + 1}`}
                value={l.productId ?? ""}
                onChange={(e) => pickProduct(l.key, e.target.value)}
              >
                <option value="">Ligne libre (sans catalogue)</option>
                {categories.map((c) => (
                  <optgroup key={c} label={c}>
                    {products
                      .filter((x) => x.category === c)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.reference} · {x.name} — {money(x.price)}
                        </option>
                      ))}
                  </optgroup>
                ))}
                {l.productId && !p && <option value={l.productId}>{l.description} (hors catalogue actif)</option>}
              </select>
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input"
                  aria-label={`Description de la ligne ${i + 1}`}
                  placeholder={p ? p.name : "Description de la prestation"}
                  value={l.description}
                  maxLength={500}
                  onChange={(e) => update(l.key, { description: e.target.value })}
                />
                {!l.productId && (
                  <select
                    className="select"
                    style={{ width: 110, flex: "none" }}
                    aria-label={`Type de la ligne ${i + 1}`}
                    value={l.kind ?? "Service"}
                    onChange={(e) => update(l.key, { kind: e.target.value as Kind })}
                  >
                    <option value="Service">Service</option>
                    <option value="Produit">Produit</option>
                  </select>
                )}
              </div>
            </div>
            <label className="line-cell">
              <span className="line-label">Qté</span>
              <input
                className="input num right"
                type="number"
                min={1}
                step={1}
                value={l.quantity}
                onChange={(e) => update(l.key, { quantity: Math.max(0, Math.round(toNum(e.target.value))) })}
              />
            </label>
            <label className="line-cell">
              <span className="line-label">Prix unitaire HT</span>
              <input
                className="input num right"
                type="number"
                min={0}
                step={1000}
                value={l.unitPrice}
                onChange={(e) => update(l.key, { unitPrice: Math.max(0, Math.round(toNum(e.target.value))) })}
              />
            </label>
            <label className="line-cell">
              <span className="line-label">Remise %</span>
              <input
                className={cx("input num right", overCap && "input-warn")}
                type="number"
                min={0}
                max={discountCap ?? 100}
                step={0.5}
                value={l.discountPct}
                onChange={(e) => update(l.key, { discountPct: Math.min(100, Math.max(0, toNum(e.target.value))) })}
              />
            </label>
            <div className="line-cell line-total">
              <span className="line-label">Total HT</span>
              <span className="num strong">{money(lineNet(l))}</span>
            </div>
            <div className="line-cell line-remove">
              <IconButton size="sm" label={`Supprimer la ligne ${i + 1}`} icon={<Trash2 />} disabled={lines.length <= 1} onClick={() => onChange(lines.filter((x) => x.key !== l.key))} />
            </div>
            {(errors[l.key] || overCap || priceChanged) && (
              <div className="line-note">
                {errors[l.key] ? (
                  <span className="field-error">{errors[l.key]}</span>
                ) : overCap ? (
                  <span className="text-warning xs">Remise au-delà de {num(maxDiscountPct)} % : le devis devra être approuvé par le Responsable.</span>
                ) : (
                  <span className="faint xs">Prix catalogue : {money(p!.price)} (modifié pour ce document).</span>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div>
        <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => onChange([...lines, emptyLine()])}>
          Ajouter une ligne
        </Button>
      </div>
    </div>
  );
}

export function TotalsBox({
  gross,
  discount,
  net,
  tax,
  total,
  taxRate,
  extra,
}: {
  gross: number;
  discount: number;
  net: number;
  tax: number;
  total: number;
  taxRate: number;
  extra?: ReactNode;
}) {
  return (
    <div className="totals">
      <div className="spread">
        <span className="muted">Total brut HT</span>
        <span className="num">{money(gross)}</span>
      </div>
      {discount !== 0 && (
        <div className="spread">
          <span className="muted">Remises</span>
          <span className="num">
            {discount > 0 ? "−" : "+"}
            {money(Math.abs(discount))}
          </span>
        </div>
      )}
      <div className="spread">
        <span className="muted">Total net HT</span>
        <span className="num">{money(net)}</span>
      </div>
      <div className="spread">
        <span className="muted">TVA ({pct(taxRate, 2)})</span>
        <span className="num">{money(tax)}</span>
      </div>
      <div className="spread totals-grand">
        <span>Total TTC</span>
        <span className="num">{money(total)}</span>
      </div>
      {extra}
    </div>
  );
}

/** Lignes en lecture seule (fiche devis / facture). */
export function LinesTable({ lines }: { lines: DocLine[] }) {
  return (
    <div className="table-wrap">
      <table className="table table-compact table-responsive">
        <thead>
          <tr>
            <th>Désignation</th>
            <th className="right">Qté</th>
            <th className="right">P.U. HT</th>
            <th className="right">Remise</th>
            <th className="right">Total HT</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td data-label="Désignation">
                <div className="cell-main">{l.description}</div>
                {l.kind && <div className="cell-sub">{l.kind}</div>}
              </td>
              <td data-label="Qté" className="right num">{num(l.quantity)}</td>
              <td data-label="P.U. HT" className="right num">{money(l.unitPrice)}</td>
              <td data-label="Remise" className="right num">{l.discountPct ? pct(l.discountPct) : "—"}</td>
              <td data-label="Total HT" className="right num strong">{money(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ envoi par e-mail */
export function SendDocModal({
  open,
  onClose,
  title,
  subtitle,
  defaultTo,
  defaultMessage = "",
  messageHint,
  onSend,
  pending,
  error,
  submitLabel = "Envoyer",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  defaultTo?: string | null;
  defaultMessage?: string;
  messageHint?: ReactNode;
  onSend: (body: { to: string | null; message: string | null }) => void;
  pending?: boolean;
  error?: ApiError | null;
  submitLabel?: string;
  children?: ReactNode;
}) {
  const [to, setTo] = useState(defaultTo ?? "");
  const [message, setMessage] = useState(defaultMessage);
  useEffect(() => {
    if (open) {
      setTo(defaultTo ?? "");
      setMessage(defaultMessage);
    }
  }, [open, defaultTo, defaultMessage]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" loading={pending} onClick={() => onSend({ to: to.trim() || null, message: message.trim() || null })} icon={<FileDown />}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          onSend({ to: to.trim() || null, message: message.trim() || null });
        }}
      >
        {children}
        <Input
          label="Destinataire"
          type="email"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="E-mail du contact principal"
          hint="Laissez vide pour utiliser l'adresse du contact principal du client."
          error={error?.fieldError("to")}
        />
        <Textarea
          label="Message"
          rows={7}
          maxLength={3000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          hint={messageHint ?? "Facultatif : sans message, un texte standard est utilisé. Le PDF est joint automatiquement."}
          error={error?.fieldError("message")}
        />
        <FormError error={error} />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ divers */
export function StockWarnings({ warnings }: { warnings?: string[] }) {
  if (!warnings?.length) return null;
  return (
    <Callout tone="warning" title="Disponibilité insuffisante">
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      La réservation est enregistrée quand même ; pensez à réapprovisionner.
    </Callout>
  );
}

export const PAGE_SIZE = 20;
