import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Search } from "lucide-react";
import { cx } from "../../lib/format";
import type { ApiError } from "../../api/client";

/** Champ avec libellé, aide et erreur. L'enfant reçoit l'id via `htmlFor`. */
export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
  htmlFor,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cx("field", className)}>
      {label && (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required && <span className="req" aria-hidden>*</span>}
        </label>
      )}
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode; error?: string | null; fieldClassName?: string };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, required, fieldClassName, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  const input = <input ref={ref} id={fid} className={cx("input", className)} aria-invalid={!!error || undefined} required={required} {...rest} />;
  if (!label && !hint && !error) return input;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={fid} className={fieldClassName}>
      {input}
    </Field>
  );
});

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  options?: (string | { value: string; label: string })[];
  placeholder?: string;
  fieldClassName?: string;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, options, placeholder, required, fieldClassName, className, id, children, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  const select = (
    <select ref={ref} id={fid} className={cx("select", className)} aria-invalid={!!error || undefined} required={required} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options?.map((o) =>
        typeof o === "string" ? (
          <option key={o} value={o}>
            {o}
          </option>
        ) : (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ),
      )}
      {children}
    </select>
  );
  if (!label && !hint && !error) return select;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={fid} className={fieldClassName}>
      {select}
    </Field>
  );
});

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: ReactNode; hint?: ReactNode; error?: string | null; fieldClassName?: string };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, required, fieldClassName, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  const ta = <textarea ref={ref} id={fid} className={cx("textarea", className)} aria-invalid={!!error || undefined} required={required} {...rest} />;
  if (!label && !hint && !error) return ta;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={fid} className={fieldClassName}>
      {ta}
    </Field>
  );
});

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Rechercher…",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cx("input-group", className)}>
      <Search />
      <input className="input" type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} aria-label={placeholder} />
    </div>
  );
}

/** Erreur de formulaire renvoyée par l'API (avec le détail des champs). */
export function FormError({ error }: { error: ApiError | null | undefined }) {
  if (!error) return null;
  return (
    <div className="callout callout-danger" role="alert">
      <div>
        <div className="strong">{error.title}</div>
        {error.detail && error.detail !== error.title && <div className="small">{error.detail}</div>}
        {error.errors.length > 0 && (
          <ul className="small" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {error.errors.map((e, i) => (
              <li key={i}>
                {e.field ? <b>{e.field} : </b> : null}
                {e.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Lit un formulaire HTML en objet (les champs vides deviennent null, les nombres sont convertis si `data-num`). */
export function formToObject(form: HTMLFormElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const el of Array.from(form.elements) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[]) {
    if (!el.name || el.disabled) continue;
    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      out[el.name] = el.checked;
      continue;
    }
    const v = el.value.trim();
    if (v === "") out[el.name] = null;
    else if (el.dataset.num !== undefined) out[el.name] = Number(v.replace(/\s/g, "").replace(",", "."));
    else out[el.name] = v;
  }
  return out;
}
