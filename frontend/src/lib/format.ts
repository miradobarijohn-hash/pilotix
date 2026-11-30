/** Formatage français (Madagascar) : montants en ariary, dates, pourcentages. */

const LOCALE = "fr-FR";

const nf0 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });

export function num(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return (digits === 0 ? nf0 : digits === 1 ? nf1 : nf2).format(v);
}

/** Montant en ariary : « 1 250 000 Ar ». */
export function money(v: number | null | undefined, currency = "MGA"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const s = nf0.format(Math.round(v));
  return currency === "MGA" ? `${s} Ar` : `${s} ${currency}`;
}

/** Montant abrégé pour les indicateurs et axes : « 439,3 M Ar », « 12 k Ar ». */
export function moneyShort(v: number | null | undefined, unit = "Ar"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e9) return `${nf1.format(v / 1e9)} Md ${unit}`;
  if (a >= 1e6) return `${nf1.format(v / 1e6)} M ${unit}`;
  if (a >= 1e3) return `${nf0.format(v / 1e3)} k ${unit}`;
  return `${nf0.format(v)} ${unit}`;
}

export function compact(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

/** Pourcentage : accepte 0,43 (ratio) ou 43 (déjà en %) selon `ratio`. */
export function pct(v: number | null | undefined, digits = 1, ratio = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const x = ratio ? v * 100 : v;
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits }).format(x)} %`;
}

function toDate(v: string | Date | null | undefined): Date | null {
  if (!v) return null;
  const d = typeof v === "string" ? new Date(v.length === 10 ? `${v}T00:00:00` : v) : v;
  return Number.isNaN(d.getTime()) ? null : d;
}

export function date(v: string | Date | null | undefined): string {
  const d = toDate(v);
  return d ? d.toLocaleDateString(LOCALE, { day: "2-digit", month: "short", year: "numeric" }) : "—";
}

export function dateShort(v: string | Date | null | undefined): string {
  const d = toDate(v);
  return d ? d.toLocaleDateString(LOCALE, { day: "2-digit", month: "short" }) : "—";
}

export function dateTime(v: string | Date | null | undefined): string {
  const d = toDate(v);
  return d
    ? d.toLocaleString(LOCALE, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

export function monthLabel(ym: string): string {
  const d = toDate(`${ym}-01`);
  return d ? d.toLocaleDateString(LOCALE, { month: "short", year: "2-digit" }) : ym;
}

const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

/** « il y a 3 heures », « dans 2 jours ». */
export function relative(v: string | Date | null | undefined): string {
  const d = toDate(v);
  if (!d) return "—";
  const diff = (d.getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return "à l'instant";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), "month");
  return rtf.format(Math.round(diff / (86400 * 365)), "year");
}

export function isoDay(d: Date = new Date()): string {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function initials(name?: string | null): string {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function plural(n: number, one: string, many?: string): string {
  return `${num(n)} ${n > 1 ? (many ?? `${one}s`) : one}`;
}

/** Concatène des classes CSS conditionnelles. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
