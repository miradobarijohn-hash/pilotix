import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { cx, num } from "../../lib/format";
import { Button } from "./Button";
import { EmptyState, ErrorState, SkeletonRows } from "./States";
import type { ApiError } from "../../api/client";

export type Column<T> = {
  key: string;
  header: ReactNode;
  /** Contenu de la cellule ; par défaut la propriété `key` de la ligne. */
  render?: (row: T) => ReactNode;
  /** Valeur de tri côté client (sinon pas de tri). */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: "left" | "right" | "center";
  width?: number | string;
  /** Masquée sous cette largeur d'écran (px). */
  hideBelow?: number;
  /** Tri côté serveur : si au moins une colonne le précise, seules celles à `true` sont triables. */
  sortable?: boolean;
  className?: string;
};

export type Sort = { key: string; dir: "asc" | "desc" } | null;

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  onRowClick,
  selectedKey,
  empty,
  compact,
  initialSort = null,
  sort: controlledSort,
  onSortChange,
  footer,
  rowClassName,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: ApiError | null;
  onRetry?: () => void;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  empty?: ReactNode;
  compact?: boolean;
  initialSort?: Sort;
  /** Tri piloté par le parent (tri côté serveur). */
  sort?: Sort;
  onSortChange?: (s: Sort) => void;
  footer?: ReactNode;
  /** Classe CSS par ligne (ex. mise en évidence des factures en retard). */
  rowClassName?: (row: T) => string | false | null | undefined;
}) {
  const [localSort, setLocalSort] = useState<Sort>(initialSort);
  const sort = controlledSort !== undefined ? controlledSort : localSort;
  const width = useViewportWidth();
  const explicit = columns.some((c) => c.sortable !== undefined);
  const isSortable = (c: Column<T>) => (explicit ? !!c.sortable : !!c.sortValue || !!onSortChange);
  const visible = columns.filter((c) => !c.hideBelow || width >= c.hideBelow);

  const sorted = useMemo(() => {
    if (!rows || !sort || onSortChange) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return rows;
    const f = col.sortValue;
    return [...rows].sort((a, b) => {
      const x = f(a);
      const y = f(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fr");
      return sort.dir === "asc" ? r : -r;
    });
  }, [rows, sort, columns, onSortChange]);

  const toggle = (c: Column<T>) => {
    if (!isSortable(c)) return;
    const next: Sort = sort?.key === c.key ? (sort.dir === "desc" ? { key: c.key, dir: "asc" } : null) : { key: c.key, dir: "desc" };
    if (onSortChange) onSortChange(next);
    else setLocalSort(next);
  };

  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading && !rows) return <SkeletonRows cols={Math.min(visible.length, 6)} />;
  if (!sorted?.length) return <>{empty ?? <EmptyState title="Aucun élément">Modifiez les filtres ou créez un premier élément.</EmptyState>}</>;

  return (
    <>
      <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1, transition: "opacity 150ms" }}>
        <table className={cx("table", "table-responsive", compact && "table-compact")}>
          <thead>
            <tr>
              {visible.map((c) => {
                const sortable = isSortable(c);
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    className={cx(sortable && "sortable", c.align === "right" && "right", c.align === "center" && "center")}
                    style={{ width: c.width }}
                    onClick={() => toggle(c)}
                    aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                  >
                    <span className="row" style={{ gap: 4, display: "inline-flex" }}>
                      {c.header}
                      {active && (sort!.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => {
              const k = rowKey(row);
              return (
                <tr
                  key={k}
                  className={cx(onRowClick && "clickable", selectedKey === k && "selected", rowClassName?.(row))}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(row) : undefined}
                >
                  {visible.map((c) => (
                    <td
                      key={c.key}
                      data-label={typeof c.header === "string" ? c.header : ""}
                      className={cx(c.align === "right" && "right num", c.align === "center" && "center", c.className)}
                    >
                      {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? "—")}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer}
    </>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize && page === 1) {
    return <div className="pagination">{num(total)} élément{total > 1 ? "s" : ""}</div>;
  }
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pagination">
      <span>
        {num(from)}–{num(to)} sur {num(total)}
      </span>
      <div className="row">
        <Button size="sm" variant="ghost" className="btn-icon" aria-label="Page précédente" disabled={page <= 1} onClick={() => onPage(page - 1)} icon={<ChevronLeft />} />
        <span className="num">
          {page} / {pages}
        </span>
        <Button size="sm" variant="ghost" className="btn-icon" aria-label="Page suivante" disabled={page >= pages} onClick={() => onPage(page + 1)} icon={<ChevronRight />} />
      </div>
    </div>
  );
}

function useViewportWidth() {
  const [w, setW] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1400));
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const on = () => {
      clearTimeout(t);
      t = setTimeout(() => setW(window.innerWidth), 120);
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}
