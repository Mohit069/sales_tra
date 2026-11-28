import { forwardRef, useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import { Loader2, X } from 'lucide-react';
import { createStore } from '../lib/store';
import { useClickOutside } from '../lib/hooks';
import { STATUS_LABEL, STATUS_TONE } from '@shared/status';
import { formatMoney } from '@shared/format';
import type { DisplayStatus } from '@shared/types';

export const cn = clsx;

/* ---------------------------------------------------------------- Button */

type Variant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' | 'link';
type Size = 'xs' | 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-ink-2 shadow-soft',
  gold: 'bg-gold text-white hover:bg-gold-dark shadow-soft',
  secondary: 'bg-white text-ink border border-line-strong hover:border-[#c9c0b0] hover:bg-sand-50',
  ghost: 'text-ink-2 hover:bg-sand-100',
  danger: 'bg-white text-red-700 border border-red-200 hover:bg-red-50',
  link: 'text-gold-dark hover:text-ink underline-offset-4 hover:underline px-0',
};
const sizes: Record<Size, string> = {
  xs: 'h-7 px-2.5 text-[12px] gap-1.5 rounded-md',
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-md',
  md: 'h-10 px-4 text-[14px] gap-2 rounded-md',
  lg: 'h-12 px-6 text-[15px] gap-2.5 rounded-md',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium tracking-[0.01em] transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant], variant !== 'link' && sizes[size], variant === 'link' && 'gap-1.5 text-[13px]', className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn('inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-sand-100 hover:text-ink disabled:opacity-40', className)} {...rest}>
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- Form fields */

export function Field({ label, hint, error, children, className, required, htmlFor }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string; required?: boolean; htmlFor?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {label ? (
        <label htmlFor={htmlFor} className="text-[12px] font-medium tracking-[0.02em] text-ink-2">
          {label}{required ? <span className="text-gold-dark"> *</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <p className="text-[12px] text-red-700">{error}</p> : hint ? <p className="text-[12px] leading-snug text-muted">{hint}</p> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { sm?: boolean }>(function Input({ className, sm, ...rest }, ref) {
  return <input ref={ref} className={cn('field', sm && 'field-sm', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={cn('field', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { sm?: boolean }>(function Select({ className, sm, children, ...rest }, ref) {
  return <select ref={ref} className={cn('field', sm && 'field-sm', className)} {...rest}>{children}</select>;
});

/** Number input that keeps what the user types (e.g. "12." while typing) and reports numbers. */
export function NumberInput({ value, onChange, sm, className, min = 0, step = 'any', placeholder, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number | null; onChange: (v: number | null) => void; sm?: boolean }) {
  const [text, setText] = useState(value === null || value === undefined ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value === null || value === undefined ? '' : String(value));
  }, [value]);
  return (
    <input
      inputMode="decimal"
      type="text"
      className={cn('field num', sm && 'field-sm', className)}
      value={text}
      placeholder={placeholder}
      onFocus={(e) => { focused.current = true; e.currentTarget.select(); }}
      onBlur={() => { focused.current = false; setText(value === null || value === undefined ? '' : String(value)); }}
      onChange={(e) => {
        const t = e.target.value.replace(/,/g, '');
        if (!/^-?\d*\.?\d*$/.test(t)) return;
        setText(t);
        if (t === '' || t === '.' || t === '-') onChange(null);
        else {
          const n = parseFloat(t);
          onChange(Number.isFinite(n) ? (min !== undefined && n < Number(min) ? Number(min) : n) : null);
        }
      }}
      data-step={step}
      {...rest}
    />
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cn('flex cursor-pointer items-start gap-3', disabled && 'cursor-not-allowed opacity-60')}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-md transition-colors', checked ? 'bg-gold' : 'bg-sand-300')}
      >
        <span className={cn('absolute top-0.5 size-4 rounded-md bg-white shadow transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
      </button>
      <span className="min-w-0">
        <span className="block text-[13.5px] text-ink">{label}</span>
        {hint ? <span className="block text-[12px] text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/* ---------------------------------------------------------------- Badges */

const tones = {
  neutral: 'bg-sand-100 text-ink-2 ring-sand-300',
  info: 'bg-sky-50 text-sky-800 ring-sky-200',
  violet: 'bg-violet-50 text-violet-800 ring-violet-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  gold: 'bg-gold-50 text-gold-dark ring-gold-light',
  muted: 'bg-white text-faint ring-line',
};
const dots = {
  neutral: 'bg-faint', info: 'bg-sky-500', violet: 'bg-violet-500', success: 'bg-emerald-500', danger: 'bg-red-500', warning: 'bg-amber-500', gold: 'bg-gold', muted: 'bg-sand-300',
};

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: keyof typeof tones; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[11.5px] font-medium ring-1 ring-inset', tones[tone], className)}>
      {dot ? <span className={cn('size-1.5 rounded-md', dots[tone])} /> : null}
      {children}
    </span>
  );
}

export function StatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  return <Badge tone={STATUS_TONE[status]} dot className={className}>{STATUS_LABEL[status]}</Badge>;
}

export function Money({ value, currency = 'INR', className }: { value: number; currency?: string; className?: string }) {
  return <span className={cn('num', className)}>{formatMoney(value, currency)}</span>;
}

/* ---------------------------------------------------------------- Layout bits */

export function PageHeader({ eyebrow, title, subtitle, actions, className }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-6 flex flex-col gap-4 sm:mb-8 md:flex-row md:items-end md:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow ? <div className="eyebrow mb-2">{eyebrow}</div> : null}
        <h1 className="display text-[34px] text-ink sm:text-[40px]">{title}</h1>
        {subtitle ? <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Section({ title, description, actions, children, className, bodyClass }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cn('card', className)}>
      {title || actions ? (
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] font-medium text-ink">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-[12.5px] text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn('p-5', bodyClass)}>{children}</div>
    </section>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-5 animate-spin text-gold', className)} />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-[13px] text-muted">
      <Spinner className="size-6" />
      {label}
    </div>
  );
}

export function EmptyState({ icon, title, children, action, className }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      {icon ? <div className="mb-4 flex size-12 items-center justify-center rounded-md bg-sand-100 text-gold-dark">{icon}</div> : null}
      <h3 className="display text-[22px] text-ink">{title}</h3>
      {children ? <p className="mt-2 max-w-sm text-[13.5px] leading-relaxed text-muted">{children}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <EmptyState title="Couldn’t load this" action={onRetry ? <Button onClick={onRetry}>Try again</Button> : undefined}>
      {(error as Error)?.message || 'Something went wrong.'}
    </EmptyState>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = 'md', className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; size?: 'sm' | 'md'; className?: string }) {
  return (
    <div className={cn('inline-flex max-w-full overflow-x-auto rounded-md bg-sand-100 p-1 scroll-thin', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-all',
            size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3.5 text-[13px]',
            value === o.value ? 'bg-white text-ink shadow-soft' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
          {o.count !== undefined ? <span className="num text-[11px] text-faint">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, onClick, children, className }: { active?: boolean; onClick?: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3.5 text-[13px] transition-colors',
        active ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white text-ink-2 hover:border-ink-2',
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- Modal & drawer */

export function Modal({ open, onClose, title, description, children, footer, size = 'md', className, bare }: {
  open: boolean; onClose: () => void; title?: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full'; className?: string; bare?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-6xl', full: 'max-w-[1500px]' }[size];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="animate-fade absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cn('animate-rise relative flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-md bg-white shadow-lift sm:rounded-md', width, className)}>
        {bare ? children : (
          <>
            {title ? (
              <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
                <div className="min-w-0">
                  <h2 className="display text-[24px] text-ink">{title}</h2>
                  {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
                </div>
                <IconButton label="Close" onClick={onClose} className="-mr-2"><X className="size-5" /></IconButton>
              </div>
            ) : null}
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
            {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-sand-50 px-6 py-3.5">{footer}</div> : null}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------------------------------------- Confirm dialog (promise-based) */

interface ConfirmState { open: boolean; title: string; message?: ReactNode; confirmLabel?: string; tone?: 'danger' | 'gold' | 'primary'; resolve?: (v: boolean) => void }
const confirmStore = createStore<ConfirmState>('artizia.confirm.v1', { open: false, title: '' });
confirmStore.set({ open: false, title: '' });

export function confirm(opts: { title: string; message?: ReactNode; confirmLabel?: string; tone?: 'danger' | 'gold' | 'primary' }): Promise<boolean> {
  return new Promise((resolve) => confirmStore.set({ ...opts, open: true, resolve }));
}

export function ConfirmHost() {
  const s = confirmStore.useStore();
  const close = useCallback((v: boolean) => { s.resolve?.(v); confirmStore.set({ open: false, title: '' }); }, [s]);
  return (
    <Modal open={s.open} onClose={() => close(false)} title={s.title} size="sm"
      footer={<>
        <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
        <Button variant={s.tone === 'danger' ? 'danger' : s.tone === 'gold' ? 'gold' : 'primary'} onClick={() => close(true)} autoFocus>{s.confirmLabel || 'Confirm'}</Button>
      </>}>
      <div className="text-[14px] leading-relaxed text-ink-2">{s.message}</div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Dropdown menu */

export function Menu({ trigger, children, align = 'right', width = 'w-60' }: { trigger: (open: boolean, toggle: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; width?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useClickOutside<HTMLDivElement>(close);
  return (
    <div className="relative" ref={ref}>
      {trigger(open, () => setOpen((o) => !o))}
      {open ? (
        <div className={cn('animate-rise absolute z-40 mt-1.5 overflow-hidden rounded-md border border-line bg-white py-1 shadow-lift', width, align === 'right' ? 'right-0' : 'left-0')}>
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({ icon, children, onClick, danger, disabled, hint }: { icon?: ReactNode; children: ReactNode; onClick?: () => void; danger?: boolean; disabled?: boolean; hint?: ReactNode }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={cn('flex w-full items-start gap-2.5 px-3.5 py-2 text-left text-[13.5px] transition-colors hover:bg-sand-100 disabled:opacity-40', danger ? 'text-red-700' : 'text-ink')}>
      {icon ? <span className="mt-0.5 shrink-0 text-muted [&_svg]:size-4">{icon}</span> : null}
      <span className="min-w-0">
        <span className="block">{children}</span>
        {hint ? <span className="block text-[11.5px] text-muted">{hint}</span> : null}
      </span>
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line-strong bg-white px-1.5 py-0.5 font-sans text-[10.5px] text-muted">{children}</kbd>;
}
