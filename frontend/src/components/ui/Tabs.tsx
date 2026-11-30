import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

export type TabItem = { key: string; label: ReactNode; count?: number; icon?: ReactNode; hidden?: boolean };

export function Tabs({ items, value, onChange, className }: { items: TabItem[]; value: string; onChange: (k: string) => void; className?: string }) {
  return (
    <div className={`tabs ${className ?? ""}`} role="tablist">
      {items
        .filter((t) => !t.hidden)
        .map((t) => (
          <button key={t.key} role="tab" className="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}>
            {t.icon}
            {t.label}
            {t.count !== undefined && <span className="badge">{t.count}</span>}
          </button>
        ))}
    </div>
  );
}

/** Onglet actif mémorisé dans l'URL (?onglet=…) : partageable et conservé au rechargement. */
export function useTabParam(defaultKey: string, param = "onglet"): [string, (k: string) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(param) ?? defaultKey;
  const set = (k: string) => {
    const next = new URLSearchParams(params);
    if (k === defaultKey) next.delete(param);
    else next.set(param, k);
    setParams(next, { replace: true });
  };
  return [value, set];
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="row-wrap">
      {options.map((o) => (
        <button key={o.value} type="button" className="chip" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span className="faint num">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
