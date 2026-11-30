import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { cx } from "../../lib/format";

type Variant = "default" | "primary" | "gradient" | "ghost" | "danger" | "soft";
type Size = "sm" | "md" | "lg";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  iconRight?: ReactNode;
  loading?: boolean;
  block?: boolean;
};

const variantClass: Record<Variant, string> = {
  default: "",
  primary: "btn-primary",
  gradient: "btn-gradient",
  ghost: "btn-ghost",
  danger: "btn-danger",
  soft: "btn-soft",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "default", size = "md", icon, iconRight, loading, block, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx("btn", variantClass[variant], size !== "md" && `btn-${size}`, block && "btn-block", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden /> : icon}
      {children}
      {iconRight}
    </button>
  );
});

/** Bouton carré avec seulement une icône : `label` est obligatoire pour l'accessibilité. */
export function IconButton({
  label,
  icon,
  size = "md",
  variant = "ghost",
  className,
  ...rest
}: Omit<ButtonProps, "children"> & { label: string; icon: ReactNode }) {
  return (
    <Button
      variant={variant}
      size={size}
      className={cx("btn-icon", className)}
      aria-label={label}
      title={label}
      icon={icon}
      {...rest}
    />
  );
}

export function ButtonLink({
  variant = "default",
  size = "md",
  icon,
  className,
  children,
  ...rest
}: LinkProps & { variant?: Variant; size?: Size; icon?: ReactNode }) {
  return (
    <Link className={cx("btn", variantClass[variant], size !== "md" && `btn-${size}`, className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}
