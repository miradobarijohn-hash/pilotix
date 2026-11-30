/**
 * Éléments communs aux pages IA (analyses, laboratoire) et réutilisés par l'administration :
 * rendu Markdown sûr, matrice de confusion, suivi d'une tâche de fond, sélecteur de compte, formats.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { FlaskConical } from "lucide-react";
import { useApi } from "../../api/hooks";
import type { Page } from "../../api/client";
import { Callout, SearchInput, Spinner } from "../../components/ui";
import { cx } from "../../lib/format";
import "./insights.css";

/* ---------- Formats ---------- */
const decFormats = new Map<number, Intl.NumberFormat>();
/** Nombre décimal à précision fixe (métriques : AUC 0,667). */
export function dec(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  let f = decFormats.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    decFormats.set(digits, f);
  }
  return f.format(v);
}
/** Ratio 0–1 affiché en pourcentage. */
export function ratioPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: digits }).format(v * 100)} %`;
}

/* Formateurs stables (les graphiques d3 se redessinent quand la fonction change). */
export const fmtRatioAxis = (v: number) => `${Math.round(v * 100)} %`;
export const fmtPctAxis = (v: number) => `${Math.round(v)} %`;
export const fmtDec2 = (v: number) => dec(v, 2);
export const fmtDec3 = (v: number) => dec(v, 3);
export const fmtInt = (v: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(v);

/** Libellés des variables du modèle (clés techniques renvoyées par l'API). */
export const FEATURE_LABELS: Record<string, string> = {
  sector: "Secteur",
  offer_type: "Type d'offre",
  origin: "Origine du prospect",
  log_employees: "Effectif (log)",
  log_budget: "Budget estimé (log)",
  icp_sector: "Secteur visé (ICP)",
  icp_size: "Taille visée (ICP)",
  icp_budget: "Budget visé (ICP)",
  icp_needs: "Besoins (ICP)",
  engagement: "Engagement",
  need_intensity: "Intensité du besoin",
  urgency: "Urgence",
  n_signals: "Nombre de signaux d'achat",
  max_signal_strength: "Force du meilleur signal",
  days_since_signal: "Ancienneté du signal",
  data_quality: "Qualité des données",
  days_since_contact: "Jours depuis le dernier contact",
};
export const featureLabel = (k: string) => FEATURE_LABELS[k] ?? k.replace(/_/g, " ");

/* ---------- Bandeau « données synthétiques » ---------- */
export function SyntheticBanner({ label, compact }: { label?: string | null; compact?: boolean }) {
  return (
    <Callout tone="warning" icon={<FlaskConical />} title="Données d'entraînement synthétiques" className="animate-fade">
      {compact ? (
        <>Les modèles sont entraînés sur des données d'exemple générées : les métriques valident la méthode, pas la performance réelle.</>
      ) : (
        <>
          Les modèles de ce laboratoire sont entraînés sur des données d'exemple générées{label ? ` (${label})` : ""}. Les métriques montrent que la
          chaîne de traitement fonctionne ; elles ne prédisent pas les résultats sur vos vrais prospects. Le score reste une aide au tri : aucune
          décision n'est prise automatiquement.
        </>
      )}
    </Callout>
  );
}

/* ---------- Matrice de confusion (2×2 ou N×N) ---------- */
export function ConfusionMatrix({
  labels,
  value,
  rowTitle = "Réel",
  colTitle = "Prédit",
  highlightDiagonal = true,
}: {
  labels: string[];
  /** value(ligne réelle, colonne prédite) */
  value: (r: number, c: number) => number;
  rowTitle?: string;
  colTitle?: string;
  highlightDiagonal?: boolean;
}) {
  const cells = labels.map((_, r) => labels.map((__, c) => value(r, c)));
  const max = Math.max(1, ...cells.flat());
  const total = cells.flat().reduce((a, b) => a + b, 0);
  return (
    <div className="cm-wrap">
      <table className="cm" aria-label="Matrice de confusion">
        <thead>
          <tr>
            <th className="cm-corner">
              <span className="xs muted">
                {rowTitle} ↓ · {colTitle} →
              </span>
            </th>
            {labels.map((l) => (
              <th key={l} scope="col">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cells.map((row, r) => (
            <tr key={labels[r]}>
              <th scope="row">{labels[r]}</th>
              {row.map((v, c) => {
                const diag = r === c;
                const intensity = v / max;
                return (
                  <td
                    key={c}
                    className={cx("num", highlightDiagonal && (diag ? "cm-good" : "cm-bad"))}
                    style={{ ["--cm-alpha" as string]: String(0.08 + intensity * 0.32) }}
                    title={`${rowTitle} « ${labels[r]} », ${colTitle.toLowerCase()} « ${labels[c]} » : ${v}`}
                  >
                    <b>{v}</b>
                    {total > 0 && <span className="xs">{Math.round((v / total) * 100)} %</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- Rendu Markdown (sous-ensemble, sans HTML injecté) ---------- */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>);
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const lines = text.replace(/\r/g, "").split("\n");
    const nodes: ReactNode[] = [];
    let i = 0;
    let k = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      if (!line.trim()) {
        i++;
        continue;
      }
      const h = /^(#{1,4})\s+(.*)$/.exec(line);
      if (h) {
        const level = h[1]!.length;
        const Tag = (`h${Math.min(level + 1, 5)}`) as "h2" | "h3" | "h4" | "h5";
        nodes.push(<Tag key={k++}>{inline(h[2]!, `h${k}`)}</Tag>);
        i++;
        continue;
      }
      if (line.trim().startsWith("|")) {
        const rows: string[][] = [];
        while (i < lines.length && lines[i]!.trim().startsWith("|")) {
          const cells = lines[i]!.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
          if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
          i++;
        }
        const [head, ...body] = rows;
        nodes.push(
          <div className="table-wrap" key={k++}>
            <table className="table table-compact">
              {head && (
                <thead>
                  <tr>{head.map((c, j) => <th key={j}>{inline(c, `th${k}-${j}`)}</th>)}</tr>
                </thead>
              )}
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c, `td${k}-${ri}-${j}`)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
        const ordered = /^\s*\d+\./.test(line);
        const items: string[] = [];
        while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) {
          items.push(lines[i]!.replace(/^\s*([-*]|\d+\.)\s+/, ""));
          i++;
        }
        const List = ordered ? "ol" : "ul";
        nodes.push(
          <List key={k++}>
            {items.map((it, j) => (
              <li key={j}>{inline(it, `li${k}-${j}`)}</li>
            ))}
          </List>,
        );
        continue;
      }
      const para: string[] = [];
      while (i < lines.length && lines[i]!.trim() && !/^(#{1,4}\s|\s*\||\s*([-*]|\d+\.)\s+)/.test(lines[i]!)) {
        para.push(lines[i]!);
        i++;
      }
      nodes.push(
        <p key={k++}>
          {para.map((p, j) => (
            <Fragment key={j}>
              {j > 0 && " "}
              {inline(p, `p${k}-${j}`)}
            </Fragment>
          ))}
        </p>,
      );
    }
    return nodes;
  }, [text]);
  return <div className="md">{blocks}</div>;
}

/* ---------- Suivi d'une tâche de fond (/jobs/{id}) ---------- */
export type Job = { id: string; kind: string; status: string; progress: number; total: number; result?: Record<string, unknown> | null; error?: string | null };

export function useJob(id: string | null) {
  return useApi<Job>(id ? `/jobs/${id}` : null, undefined, {
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "done" || s === "failed" || s === "error" ? false : 2000;
    },
  });
}

/* ---------- Sélecteur de compte (recherche /accounts?q=) ---------- */
export type AccountLite = { id: string; name: string; kind: string; city?: string | null; sector?: string | null; scoreValue?: number | null; scoreTier?: string | null };

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function AccountPicker({
  value,
  onChange,
  placeholder = "Rechercher un prospect ou un client…",
  kind,
}: {
  value: AccountLite | null;
  onChange: (a: AccountLite | null) => void;
  placeholder?: string;
  kind?: "prospect" | "client";
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q, 250);
  const res = useApi<Page<AccountLite>>(open ? "/accounts" : null, { q: dq || undefined, pageSize: 8, kind, sort: dq ? undefined : "-score" });
  return (
    <div className="picker" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      {value && !open ? (
        <button type="button" className="picker-value" onClick={() => setOpen(true)}>
          <span className="strong truncate">{value.name}</span>
          <span className="muted xs">
            {[value.sector, value.city].filter(Boolean).join(" · ")}
            {value.scoreValue != null ? ` · score ${value.scoreValue}` : ""}
          </span>
          <span className="xs" style={{ color: "var(--primary)", marginLeft: "auto" }}>
            Changer
          </span>
        </button>
      ) : (
        <div onFocus={() => setOpen(true)}>
          <SearchInput value={q} onChange={setQ} placeholder={placeholder} />
        </div>
      )}
      {open && (
        <div className="picker-menu" role="listbox">
          {res.isLoading && (
            <div className="row" style={{ padding: 10 }}>
              <Spinner size={14} /> <span className="muted small">Recherche…</span>
            </div>
          )}
          {res.data?.items.length === 0 && <div className="muted small" style={{ padding: 10 }}>Aucun compte ne correspond.</div>}
          {res.data?.items.map((a) => (
            <button
              key={a.id}
              type="button"
              role="option"
              className="picker-option"
              onClick={() => {
                onChange(a);
                setOpen(false);
                setQ("");
              }}
            >
              <span className="strong truncate">{a.name}</span>
              <span className="muted xs">
                {[a.kind === "client" ? "Client" : "Prospect", a.sector, a.city].filter(Boolean).join(" · ")}
              </span>
              {a.scoreValue != null && <span className="num small" style={{ marginLeft: "auto" }}>{a.scoreValue}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Petit libellé « méthode / source » placé sous une sortie d'IA. */
export function MethodLine({ children }: { children: ReactNode }) {
  return <p className="method-line xs muted">{children}</p>;
}
