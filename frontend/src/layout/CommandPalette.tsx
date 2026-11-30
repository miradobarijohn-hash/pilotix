import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Building2, CornerDownLeft } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { useApi } from "../api/hooks";
import type { Page } from "../api/client";
import { EXTRA_COMMANDS, NAV, allowed } from "./nav";
import { TierBadge } from "../components/ui";

type AccountHit = { id: string; name: string; kind: "prospect" | "client"; city?: string; sector?: string; scoreTier?: string };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Recherche globale (Ctrl+K) : pages, actions rapides et comptes. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 220);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);

  const accounts = useApi<Page<AccountHit>>(open && debounced.length >= 2 ? "/accounts" : null, { q: debounced, pageSize: 6 });

  const results = useMemo(() => {
    const items = [...NAV.flatMap((g) => g.items), ...EXTRA_COMMANDS].filter((i) => allowed(i, user?.role));
    const n = norm(q);
    const pages = (n ? items.filter((i) => norm(`${i.label} ${i.keywords ?? ""}`).includes(n)) : items.slice(0, 8)).map((i) => ({
      key: i.to,
      label: i.label,
      icon: <i.icon />,
      to: i.to,
      extra: null as React.ReactNode,
    }));
    const accs = (accounts.data?.items ?? []).map((a) => ({
      key: a.id,
      label: a.name,
      icon: <Building2 />,
      to: `/${a.kind === "client" ? "clients" : "prospects"}/${a.id}`,
      extra: (
        <span className="row" style={{ marginLeft: "auto" }}>
          <span className="muted xs">{[a.kind === "client" ? "Client" : "Prospect", a.city].filter(Boolean).join(" · ")}</span>
          {a.kind === "prospect" && <TierBadge tier={a.scoreTier} />}
        </span>
      ),
    }));
    return [...accs, ...pages];
  }, [q, accounts.data, user?.role]);

  useEffect(() => setActive(0), [results.length]);

  if (!open) return null;
  const go = (to: string) => {
    onClose();
    navigate(to);
  };
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label="Recherche globale">
        <input
          className="input"
          autoFocus
          placeholder="Rechercher une page, une action ou un compte…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(results.length - 1, a + 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            }
            if (e.key === "Enter" && results[active]) go(results[active].to);
          }}
        />
        <div className="palette-results" role="listbox">
          {results.length === 0 && <div className="muted small" style={{ padding: 12 }}>Aucun résultat.</div>}
          {results.map((r, i) => (
            <button key={r.key} className="palette-item" role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(r.to)}>
              {r.icon}
              <span className="truncate">{r.label}</span>
              {r.extra}
              {i === active && !r.extra && <CornerDownLeft style={{ marginLeft: "auto" }} />}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
