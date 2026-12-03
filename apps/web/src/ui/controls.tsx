import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { useId } from "react";
import { t } from "../lib/i18n";

type Variant = "primary" | "secondary" | "danger" | "ghost" | "dangerGhost";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-strong disabled:bg-faint",
  secondary: "bg-raised text-ink ring-1 ring-control hover:bg-hover disabled:text-faint",
  danger: "bg-raised text-danger ring-1 ring-danger-edge hover:bg-danger-soft disabled:text-faint",
  ghost: "text-ink-soft hover:bg-chip/60 disabled:text-faint",
  /** A row's Delete or Remove: red text, no box. */
  dangerGhost: "text-danger hover:bg-danger-soft disabled:text-faint",
};

export function Button({
  variant = "secondary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

const fieldClass =
  "block w-full rounded-lg border border-control bg-raised px-3 py-2 text-base text-ink shadow-xs focus:border-focus focus:outline-2 focus:outline-focus/30 disabled:bg-sunken sm:text-sm";

/** A labelled form field; `hint` goes under it, `error` replaces the hint in red. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-label">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : hint ? (
        <p className="text-sm text-quiet">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${fieldClass} ${props.className ?? ""}`} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={`${fieldClass} ${props.className ?? ""}`} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${fieldClass} ${props.className ?? ""}`} />;
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1 text-sm text-label">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/** Cancel and Save, at the foot of a form. */
export function FormButtons({
  pending,
  onCancel,
  onDelete,
  deleteLabel = t("office.delete"),
  saveLabel = t("office.save"),
}: {
  pending: boolean;
  /** What Save says where another word fits better ("Receive"). */
  saveLabel?: string;
  onCancel: () => void;
  /** Shown on the left, for something that already exists. */
  onDelete?: (() => void) | undefined;
  deleteLabel?: string;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-3 pt-2">
      {onDelete && (
        <Button variant="danger" className="mr-auto" onClick={onDelete} disabled={pending}>
          {deleteLabel}
        </Button>
      )}
      <Button onClick={onCancel}>{t("office.cancel")}</Button>
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? t("office.saving") : saveLabel}
      </Button>
    </div>
  );
}

/** The name in a table row, as a button that opens its editor: the way in on phones too. */
export function RowButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left font-medium text-ink underline-offset-2 hover:text-primary hover:underline"
    >
      {children}
    </button>
  );
}
