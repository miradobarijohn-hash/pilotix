import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Inbox, RotateCw, Sparkles } from "lucide-react";
import type { ApiError } from "../../api/client";
import { cx } from "../../lib/format";
import { Button } from "./Button";

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} role="status" aria-label="Chargement" />;
}

/** Chargement d'une page : logo animé de la marque. */
export function PageLoader({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="page-loader" role="status" aria-label={label}>
      <div className="stack-sm" style={{ alignItems: "center" }}>
        <img src="/loader.svg" width={56} height={56} alt="" />
        <span className="muted small">{label}</span>
      </div>
    </div>
  );
}

export function Skeleton({ width = "100%", height = 14, style }: { width?: number | string; height?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ width, height, ...style }} />;
}

export function SkeletonRows({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="stack-sm" style={{ padding: 16 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="row" style={{ gap: 16 }}>
          {Array.from({ length: cols }).map((__, j) => (
            <Skeleton key={j} height={14} width={j === 0 ? "28%" : `${12 + ((i + j) % 3) * 4}%`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  image,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  /** Illustration en ligne (photo), affichée au-dessus du texte. */
  image?: string;
}) {
  return (
    <div className="empty animate-fade">
      {image ? (
        <img className="illustration" src={image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
      ) : (
        <div className="empty-icon">{icon ?? <Inbox />}</div>
      )}
      <div className="empty-title">{title}</div>
      {children && <div className="small" style={{ maxWidth: 440 }}>{children}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError | Error | null | undefined; onRetry?: () => void }) {
  const msg = error && "userMessage" in error ? (error as ApiError).userMessage : error?.message;
  const forbidden = error && "status" in error && ((error as ApiError).status === 403 || (error as ApiError).status === 404);
  return (
    <div className="empty">
      <div className="empty-icon" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
        <AlertCircle />
      </div>
      <div className="empty-title">{forbidden ? "Accès impossible" : "Impossible de charger ces données"}</div>
      <div className="small" style={{ maxWidth: 460 }}>
        {msg}
      </div>
      {onRetry && (
        <Button size="sm" icon={<RotateCw />} onClick={onRetry}>
          Réessayer
        </Button>
      )}
    </div>
  );
}

type CalloutTone = "info" | "warning" | "danger" | "success" | "ai";

export function Callout({ tone = "info", title, children, icon, className }: { tone?: CalloutTone; title?: ReactNode; children?: ReactNode; icon?: ReactNode; className?: string }) {
  const icons = { info: Info, warning: AlertTriangle, danger: AlertCircle, success: CheckCircle2, ai: Sparkles };
  const Icon = icons[tone];
  return (
    <div className={cx("callout", `callout-${tone}`, className)}>
      {icon ?? <Icon />}
      <div className="grow">
        {title && <div className="strong">{title}</div>}
        {children && <div className="small" style={{ marginTop: title ? 2 : 0 }}>{children}</div>}
      </div>
    </div>
  );
}

/** Affiche le résultat d'une requête : chargement, erreur ou contenu. */
export function QueryState<T>({
  query,
  children,
  loader,
  empty,
  isEmpty,
}: {
  query: { data: T | undefined; isLoading: boolean; error: ApiError | null; refetch: () => unknown };
  children: (data: T) => ReactNode;
  loader?: ReactNode;
  empty?: ReactNode;
  isEmpty?: (data: T) => boolean;
}) {
  if (query.isLoading) return <>{loader ?? <SkeletonRows />}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (query.data === undefined) return null;
  if (empty && isEmpty?.(query.data)) return <>{empty}</>;
  return <>{children(query.data)}</>;
}
