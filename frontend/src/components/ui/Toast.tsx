import { useSyncExternalStore } from "react";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";

type Kind = "success" | "error" | "info";
type ToastItem = { id: number; kind: Kind; title: string; detail?: string };

let items: ToastItem[] = [];
let seq = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function push(kind: Kind, title: string, detail?: string, ms = kind === "error" ? 7000 : 4000) {
  const id = seq++;
  items = [...items.slice(-3), { id, kind, title, detail }];
  emit();
  setTimeout(() => dismiss(id), ms);
}
function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

/** Notifications éphémères, utilisables partout (y compris hors composants). */
export const toast = {
  success: (title: string, detail?: string) => push("success", title, detail),
  error: (title: string, detail?: string) => push("error", title, detail),
  info: (title: string, detail?: string) => push("info", title, detail),
};

export function Toaster() {
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items,
  );
  const icons = { success: CheckCircle2, error: XCircle, info: Info };
  return (
    <div className="toasts" aria-live="polite" role="status">
      {list.map((t) => {
        const Icon = icons[t.kind];
        return (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon />
            <div className="grow">
              <div className="toast-title">{t.title}</div>
              {t.detail && <div className="muted small">{t.detail}</div>}
            </div>
            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Fermer" onClick={() => dismiss(t.id)}>
              <X />
            </button>
          </div>
        );
      })}
    </div>
  );
}
