import type { HTMLAttributes, ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { cx, num } from "../../lib/format";

export function Card({
  title,
  subtitle,
  actions,
  footer,
  flush,
  interactive,
  className,
  children,
  bodyClassName,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  flush?: boolean;
  interactive?: boolean;
  bodyClassName?: string;
}) {
  return (
    <section className={cx("card", flush && "card-flush", interactive && "card-interactive", className)} {...rest}>
      {(title || actions) && (
        <header className="card-header">
          <div className="grow">
            {title && <h3 className="card-title">{title}</h3>}
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </header>
      )}
      <div className={cx("card-body", bodyClassName)}>{children}</div>
      {footer && <footer className="card-footer">{footer}</footer>}
    </section>
  );
}

/** Variation en % : vert si hausse (ou baisse quand `inverse`), rouge sinon. */
export function Delta({ value, inverse, suffix = " %" }: { value: number | null | undefined; inverse?: boolean; suffix?: string }) {
  if (value === null || value === undefined) return null;
  const good = inverse ? value < 0 : value > 0;
  const cls = Math.abs(value) < 0.05 ? "flat" : good ? "up" : "down";
  const Icon = Math.abs(value) < 0.05 ? ArrowRight : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`delta ${cls}`}>
      <Icon size={12} />
      {value > 0 ? "+" : ""}
      {num(value, 1)}
      {suffix}
    </span>
  );
}

/** Tuile d'indicateur clé. */
export function Stat({
  label,
  value,
  icon,
  delta,
  deltaInverse,
  foot,
  spark,
  onClick,
  loading,
}: {
  label: ReactNode;
  value: ReactNode;
  icon?: ReactNode;
  delta?: number | null;
  deltaInverse?: boolean;
  foot?: ReactNode;
  spark?: ReactNode;
  onClick?: () => void;
  loading?: boolean;
}) {
  return (
    <div
      className={cx("card stat", onClick && "card-interactive")}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && onClick() : undefined}
    >
      <div className="stat-label">
        {icon}
        {label}
      </div>
      {loading ? (
        <div className="skeleton" style={{ height: 28, width: "60%", marginTop: 8 }} />
      ) : (
        <div className="stat-value">{value}</div>
      )}
      {(delta !== undefined || foot) && (
        <div className="stat-foot">
          <Delta value={delta} inverse={deltaInverse} />
          {foot}
        </div>
      )}
      {spark && <div className="stat-spark">{spark}</div>}
    </div>
  );
}

export function KeyValues({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Progress({ value, max = 100, gradient, label }: { value: number; max?: number; gradient?: boolean; label?: string }) {
  const w = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  return (
    <div
      className={cx("progress", gradient && "gradient")}
      role="progressbar"
      aria-valuenow={Math.round(w)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <span style={{ width: `${w}%` }} />
    </div>
  );
}
