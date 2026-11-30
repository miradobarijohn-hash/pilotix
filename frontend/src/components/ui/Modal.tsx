import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import { cx } from "../../lib/format";
import { Button } from "./Button";

/** Pile des dialogues ouverts : Échap et le piège du focus ne concernent que celui du dessus. */
const dialogStack: symbol[] = [];

function useDialogBehaviour(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const id = Symbol("dialog");
    dialogStack.push(id);
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== id) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key === "Tab" && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (!f.length) return;
        const first = f[0]!;
        const last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          last.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === last) {
          first.focus();
          e.preventDefault();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    setTimeout(() => {
      const target = ref.current?.querySelector<HTMLElement>("[autofocus], input, select, textarea, button.btn-primary");
      (target ?? ref.current)?.focus();
    }, 30);
    return () => {
      document.removeEventListener("keydown", onKey);
      dialogStack.splice(dialogStack.indexOf(id), 1);
      if (!dialogStack.length) document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open, onClose]);
  return ref;
}

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg" | "xl";
};

export function Modal({ open, onClose, title, subtitle, children, footer, size = "md" }: DialogProps) {
  const ref = useDialogBehaviour(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={cx("modal", size !== "md" && `modal-${size}`)} role="dialog" aria-modal="true" tabIndex={-1}>
        <div className="modal-header">
          <div className="grow">
            <h2 style={{ fontSize: "var(--text-lg)" }}>{title}</h2>
            {subtitle && <p className="muted small" style={{ marginTop: 4 }}>{subtitle}</p>}
          </div>
          <Button variant="ghost" size="sm" className="btn-icon" aria-label="Fermer" onClick={onClose} icon={<X />} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Panneau latéral pour les fiches détaillées (compte, devis, réponse…). */
export function Drawer({ open, onClose, title, subtitle, children, footer, wide }: Omit<DialogProps, "size"> & { wide?: boolean }) {
  const ref = useDialogBehaviour(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="overlay drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside ref={ref} className={cx("drawer", wide && "drawer-wide")} role="dialog" aria-modal="true" tabIndex={-1}>
        <div className="modal-header" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 14 }}>
          <div className="grow" style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: "var(--text-lg)" }} className="truncate">
              {title}
            </h2>
            {subtitle && <div className="muted small" style={{ marginTop: 4 }}>{subtitle}</div>}
          </div>
          <Button variant="ghost" size="sm" className="btn-icon" aria-label="Fermer" onClick={onClose} icon={<X />} />
        </div>
        <div className="modal-body" style={{ paddingTop: 16 }}>
          {children}
        </div>
        {footer && <div className="modal-footer">{footer}</div>}
      </aside>
    </div>,
    document.body,
  );
}

/* ---------- Confirmation ---------- */
type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
};
let openConfirm: ((o: ConfirmOptions) => Promise<boolean>) | null = null;

/** `if (await confirm({ title: "Supprimer ?", danger: true })) …` */
export function confirm(o: ConfirmOptions): Promise<boolean> {
  return openConfirm ? openConfirm(o) : Promise.resolve(window.confirm(o.title));
}

export function ConfirmHost() {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  useEffect(() => {
    openConfirm = (o) => new Promise<boolean>((resolve) => setState({ ...o, resolve }));
    return () => {
      openConfirm = null;
    };
  }, []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <Modal
      open={!!state}
      onClose={() => close(false)}
      title={
        <span className="row">
          {state?.danger && <AlertTriangle size={18} color="var(--danger)" />}
          {state?.title}
        </span>
      }
      footer={
        <>
          <Button onClick={() => close(false)}>Annuler</Button>
          <Button variant={state?.danger ? "danger" : "primary"} onClick={() => close(true)}>
            {state?.confirmLabel ?? "Confirmer"}
          </Button>
        </>
      }
    >
      <div className="muted">{state?.message}</div>
    </Modal>
  );
}
