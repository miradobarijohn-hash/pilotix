import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumbs,
  icon,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: { label: string; to?: string }[];
  icon?: ReactNode;
}) {
  useEffect(() => {
    if (typeof title === "string") document.title = `${title} · Pilotix`;
  }, [title]);
  return (
    <header className="page-header">
      <div className="grow">
        {breadcrumbs && (
          <nav className="breadcrumbs" aria-label="Fil d'Ariane">
            {breadcrumbs.map((b, i) => (
              <span key={i} className="row" style={{ gap: 6 }}>
                {b.to ? <Link to={b.to}>{b.label}</Link> : <span>{b.label}</span>}
                {i < breadcrumbs.length - 1 && <ChevronRight size={13} />}
              </span>
            ))}
          </nav>
        )}
        <div className="page-title">
          {icon}
          <h1>{title}</h1>
        </div>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

/** Menu déroulant ancré à un bouton ; se ferme au clic extérieur et avec Échap. */
export function Dropdown({
  trigger,
  children,
  align = "right",
  width,
}: {
  trigger: (props: { onClick: () => void; "aria-expanded": boolean }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="menu-anchor" style={{ position: "relative" }}>
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open })}
      {open && (
        <div className="menu" role="menu" style={{ [align]: 0, top: "calc(100% + 6px)", width }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
