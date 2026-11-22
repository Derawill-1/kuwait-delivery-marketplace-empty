import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes
} from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';
  loading?: boolean;
};

export function M3Button({
  variant = 'filled',
  loading = false,
  disabled,
  children,
  className = '',
  onClick,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      onClick={(event) => {
        onClick?.(event);
        if (event.detail > 0) event.currentTarget.blur();
      }}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`m3-button m3-button--${variant} ${className}`.trim()}
    >
      {loading ? <span className="m3-button__spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

type CardProps = HTMLAttributes<HTMLDivElement> & {
  elevated?: boolean;
  children: ReactNode;
};

export function M3Card({
  elevated = false,
  className = '',
  children,
  ...props
}: CardProps) {
  return (
    <section
      {...props}
      className={`m3-card ${elevated ? 'm3-card--elevated' : ''} ${className}`.trim()}
    >
      {children}
    </section>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
  id: string;
  children: ReactNode;
};

export function M3Field({ label, hint, error, id, children }: FieldProps) {
  return (
    <div className={`m3-field ${error ? 'm3-field--error' : ''}`}>
      <label className="m3-field__label" htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <span className="m3-field__message" role="alert">{error}</span>
      ) : hint ? (
        <span className="m3-field__hint">{hint}</span>
      ) : null}
    </div>
  );
}

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
};

export function M3TextField({
  label, hint, error, id, className = '', ...props
}: TextFieldProps) {
  const fieldId = id || props.name;
  if (!fieldId) throw new Error('M3TextField requires an id or name.');
  return (
    <M3Field label={label} hint={hint} error={error} id={fieldId}>
      <input {...props} id={fieldId} className={`m3-input ${className}`.trim()} />
    </M3Field>
  );
}

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
};

export function M3SelectField({
  label, hint, error, id, className = '', children, ...props
}: SelectFieldProps) {
  const fieldId = id || props.name;
  if (!fieldId) throw new Error('M3SelectField requires an id or name.');
  return (
    <M3Field label={label} hint={hint} error={error} id={fieldId}>
      <select {...props} id={fieldId} className={`m3-input m3-select ${className}`.trim()}>
        {children}
      </select>
    </M3Field>
  );
}

type TextareaFieldProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  hint?: string;
  error?: string;
};

export function M3TextareaField({
  label, hint, error, id, className = '', ...props
}: TextareaFieldProps) {
  const fieldId = id || props.name;
  if (!fieldId) throw new Error('M3TextareaField requires an id or name.');
  return (
    <M3Field label={label} hint={hint} error={error} id={fieldId}>
      <textarea {...props} id={fieldId} className={`m3-input m3-textarea ${className}`.trim()} />
    </M3Field>
  );
}

type StatusBadgeProps = HTMLAttributes<HTMLSpanElement> & {
  status: 'success' | 'warning' | 'error' | 'info' | 'neutral';
};

export function M3StatusBadge({
  status, className = '', children, ...props
}: StatusBadgeProps) {
  return (
    <span
      {...props}
      className={`m3-status m3-status--${status} ${className}`.trim()}
    >
      {children}
    </span>
  );
}

type DataTableProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  label?: string;
};

export function M3DataTable({
  children, label = 'Data table', className = '', ...props
}: DataTableProps) {
  return (
    <div {...props} className={`m3-table-wrap ${className}`.trim()}>
      <table className="m3-table" aria-label={label}>{children}</table>
    </div>
  );
}
