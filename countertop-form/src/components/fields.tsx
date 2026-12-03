import { AlertCircle, Check, Info, TriangleAlert, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { COUNTRIES, dialCode } from '../../shared/countries';
import type { Option } from '../../shared/options';
import type { Measurement, PhoneValue, Unit } from '../../shared/types';
import { conversionHint, mmOrNull } from '../../shared/units';
import { getIn } from '../state/path';
import { fieldId, useForm } from '../state/FormContext';

// ---------------------------------------------------------------- Field shell

interface FieldShellProps {
  path: string;
  label: ReactNode;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  hintAfter?: ReactNode;
  className?: string;
  children: ReactNode;
  /** Render as <fieldset>/<legend> (for groups of inputs). */
  group?: boolean;
  labelFor?: string;
}

export function describedBy(path: string, hint?: unknown, error?: unknown): string | undefined {
  const ids = [hint ? `${fieldId(path)}-hint` : '', error ? `${fieldId(path)}-error` : ''].filter(Boolean);
  return ids.length ? ids.join(' ') : undefined;
}

export function FieldError({ path, message }: { path: string; message?: string }) {
  if (!message) return null;
  return (
    <p className="field__error" id={`${fieldId(path)}-error`}>
      <AlertCircle size={15} aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

function LabelText({ label, required, optional }: { label: ReactNode; required?: boolean; optional?: boolean }) {
  return (
    <>
      {label}
      {required && <span className="req" aria-hidden="true">*</span>}
      {required && <span className="sr-only"> (required)</span>}
      {optional && <span className="opt">Optional</span>}
    </>
  );
}

export function FieldShell({ path, label, required, optional, hint, hintAfter, className, children, group, labelFor }: FieldShellProps) {
  const { errors } = useForm();
  const error = errors[path];
  const Tag = group ? 'fieldset' : 'div';
  return (
    <Tag className={`field ${className ?? ''}`} aria-describedby={group ? describedBy(path, hint, error) : undefined}>
      {group ? (
        <legend className="field__label"><LabelText label={label} required={required} optional={optional} /></legend>
      ) : (
        <label className="field__label" htmlFor={labelFor ?? fieldId(path)}><LabelText label={label} required={required} optional={optional} /></label>
      )}
      {hint && <p className="field__hint" id={`${fieldId(path)}-hint`}>{hint}</p>}
      {children}
      {hintAfter && <p className="field__hint field__hint--after">{hintAfter}</p>}
      <FieldError path={path} message={error} />
    </Tag>
  );
}

// ---------------------------------------------------------------- Text inputs

interface TextFieldProps {
  path: string;
  label: ReactNode;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  maxLength?: number;
  className?: string;
  suffix?: string;
  list?: string;
  min?: string;
}

export function TextField(props: TextFieldProps) {
  const { form, set, errors } = useForm();
  const { path, hint, suffix } = props;
  const value = (getIn(form, path) as string) ?? '';
  const error = errors[path];
  const input = (
    <input
      id={fieldId(path)}
      className="input"
      type={props.type ?? 'text'}
      value={value}
      onChange={(e) => set(path, e.target.value)}
      placeholder={props.placeholder}
      autoComplete={props.autoComplete}
      inputMode={props.inputMode}
      maxLength={props.maxLength ?? 200}
      list={props.list}
      min={props.min}
      aria-required={props.required || undefined}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(path, hint, error)}
    />
  );
  return (
    <FieldShell path={path} label={props.label} required={props.required} optional={props.optional} hint={hint} className={props.className}>
      {suffix ? <div className="input-affix">{input}<span className="input-affix__suffix" aria-hidden="true">{suffix}</span></div> : input}
    </FieldShell>
  );
}

export function TextAreaField(props: Omit<TextFieldProps, 'type' | 'suffix'> & { rows?: number }) {
  const { form, set, errors } = useForm();
  const { path, hint } = props;
  const value = (getIn(form, path) as string) ?? '';
  const error = errors[path];
  return (
    <FieldShell path={path} label={props.label} required={props.required} optional={props.optional} hint={hint} className={props.className}>
      <textarea
        id={fieldId(path)}
        className="textarea"
        value={value}
        rows={props.rows ?? 3}
        onChange={(e) => set(path, e.target.value)}
        placeholder={props.placeholder}
        maxLength={props.maxLength ?? 4000}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(path, hint, error)}
      />
    </FieldShell>
  );
}

interface SelectFieldProps {
  path: string;
  label: ReactNode;
  options: Option[];
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  placeholder?: string;
  className?: string;
  onChange?: (value: string) => void;
}

export function SelectField(props: SelectFieldProps) {
  const { form, set, errors } = useForm();
  const { path, hint } = props;
  const value = (getIn(form, path) as string) ?? '';
  const error = errors[path];
  return (
    <FieldShell path={path} label={props.label} required={props.required} optional={props.optional} hint={hint} className={props.className}>
      <select
        id={fieldId(path)}
        className="select"
        value={value}
        onChange={(e) => (props.onChange ? props.onChange(e.target.value) : set(path, e.target.value))}
        aria-required={props.required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(path, hint, error)}
      >
        <option value="">{props.placeholder ?? 'Please select'}</option>
        {props.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </FieldShell>
  );
}

// ---------------------------------------------------------------- Choice cards

interface ChoiceGroupProps {
  path: string;
  label: ReactNode;
  options: (Option & { icon?: ReactNode })[];
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
  /** Override the selected value / change handler (defaults to the value at `path`). */
  value?: string;
  onChange?: (value: string) => void;
  /** Allow clicking the selected option again to clear (for optional single choices). */
  allowDeselect?: boolean;
}

export function ChoiceGroup(props: ChoiceGroupProps) {
  const { form, set, errors } = useForm();
  const { path, hint } = props;
  const value = props.value ?? ((getIn(form, path) as string) ?? '');
  const error = errors[path];
  const change = (v: string) => (props.onChange ? props.onChange(v) : set(path, v));
  return (
    <FieldShell path={path} label={props.label} required={props.required} optional={props.optional} hint={hint} className={props.className} group>
      <div className={`choices choices--${props.columns ?? 3}`} role="radiogroup" aria-invalid={error ? true : undefined} aria-required={props.required || undefined}>
        {props.options.map((o, i) => (
          <label key={o.value} className={`choice ${o.icon ? 'choice--icon' : ''}`}>
            <input
              type="radio"
              id={i === 0 ? fieldId(path) : undefined}
              name={fieldId(path)}
              value={o.value}
              checked={value === o.value}
              onChange={() => change(o.value)}
              onClick={() => { if (props.allowDeselect && value === o.value) change(''); }}
            />
            {o.icon && <span className="choice__icon" aria-hidden="true">{o.icon}</span>}
            <span className="choice__mark" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
            <span className="choice__body">
              <span className="choice__label">{o.label}</span>
              {o.hint && <span className="choice__hint">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </FieldShell>
  );
}

interface CheckboxGroupProps {
  path: string;
  label: ReactNode;
  options: Option[];
  values: string[];
  onToggle: (value: string, checked: boolean) => void;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  columns?: 2 | 3 | 4;
  extra?: ReactNode;
}

export function CheckboxGroup(props: CheckboxGroupProps) {
  const { errors } = useForm();
  const error = errors[props.path];
  return (
    <FieldShell path={props.path} label={props.label} required={props.required} optional={props.optional} hint={props.hint} group>
      <div className={`choices choices--${props.columns ?? 3}`} aria-invalid={error ? true : undefined}>
        {props.options.map((o, i) => (
          <label key={o.value} className="choice choice--check">
            <input
              type="checkbox"
              id={i === 0 ? fieldId(props.path) : undefined}
              value={o.value}
              checked={props.values.includes(o.value)}
              onChange={(e) => props.onToggle(o.value, e.target.checked)}
            />
            <span className="choice__mark" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
            <span className="choice__body">
              <span className="choice__label">{o.label}</span>
              {o.hint && <span className="choice__hint">{o.hint}</span>}
            </span>
          </label>
        ))}
        {props.extra}
      </div>
    </FieldShell>
  );
}

export function Checkbox({ id, checked, onChange, children }: { id?: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="checkbox">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

// ---------------------------------------------------------------- Phone

const COUNTRY_OPTIONS = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name));

export function PhoneField({ path, label, required, optional, hint, disabled }: {
  path: string; label: ReactNode; required?: boolean; optional?: boolean; hint?: ReactNode; disabled?: boolean;
}) {
  const { form, set, errors } = useForm();
  const value = getIn(form, path) as PhoneValue;
  const error = errors[path];
  return (
    <FieldShell path={path} label={label} required={required} optional={optional} hint={hint} labelFor={`${fieldId(path)}-number`}>
      <div className="phone">
        <div className="phone__code">
          <span className="phone__code-display" aria-hidden="true">
            {value.country ? <>{value.country} <strong>+{dialCode(value.country)}</strong></> : 'Code'}
          </span>
          <select
            id={fieldId(path)}
            aria-label="Country code"
            value={value.country}
            disabled={disabled}
            onChange={(e) => set(`${path}.country`, e.target.value)}
            aria-invalid={error && !value.country ? true : undefined}
          >
            <option value="">Select country code</option>
            {COUNTRY_OPTIONS.map((c) => <option key={c.code} value={c.code}>{c.name} (+{c.dial})</option>)}
          </select>
        </div>
        <div className="input-affix">
          <input
            id={`${fieldId(path)}-number`}
            className="input"
            type="tel"
            inputMode="tel"
            autoComplete={path.endsWith('mobile') ? 'tel-national' : 'off'}
            value={value.number}
            disabled={disabled}
            maxLength={24}
            placeholder={value.country ? `Number without +${dialCode(value.country)}` : 'Mobile number'}
            onChange={(e) => set(`${path}.number`, e.target.value)}
            aria-required={required || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(path, hint, error)}
          />
        </div>
      </div>
    </FieldShell>
  );
}

// ---------------------------------------------------------------- Measurement

interface MeasurementFieldProps {
  path: string;
  label: ReactNode;
  unit: Unit | '';
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  className?: string;
  /** Show a gentle "did you mean" note for suspiciously small mm values. */
  checkSmall?: boolean;
}

export function MeasurementField({ path, label, unit, required, optional, hint, className, checkSmall }: MeasurementFieldProps) {
  const { form, set, errors } = useForm();
  const value = (getIn(form, path) as Measurement) ?? { main: '', inches: '' };
  const error = errors[path];
  const conv = error ? null : conversionHint(value, unit);
  const mm = mmOrNull(value, unit);
  const smallWarning = checkSmall && unit === 'mm' && mm !== null && mm > 0 && mm < 30
    ? `That is only ${value.main.trim()} mm — if you meant metres, choose "Metres" above.` : null;
  const largeWarning = checkSmall && unit === 'm' && mm !== null && mm > 20000
    ? 'That is very large for metres — if you meant millimetres, choose "Millimetres" above.' : null;
  const disabled = !unit;
  const common = {
    className: 'input',
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy(path, hint, error),
    maxLength: 12,
  } as const;
  return (
    <FieldShell path={path} label={label} required={required} optional={optional} hint={hint} className={className}>
      {unit === 'ftin' ? (
        <div className="measure measure--ftin">
          <div className="input-affix">
            <input {...common} id={fieldId(path)} inputMode="decimal" placeholder="0" value={value.main} aria-label={`${typeof label === 'string' ? label : 'Value'} — feet`} onChange={(e) => set(`${path}.main`, e.target.value)} />
            <span className="input-affix__suffix" aria-hidden="true">ft</span>
          </div>
          <div className="input-affix">
            <input {...common} id={`${fieldId(path)}-in`} inputMode="text" placeholder="e.g. 10 1/2" value={value.inches} aria-label={`${typeof label === 'string' ? label : 'Value'} — inches`} onChange={(e) => set(`${path}.inches`, e.target.value)} />
            <span className="input-affix__suffix" aria-hidden="true">in</span>
          </div>
        </div>
      ) : (
        <div className="measure">
          <div className="input-affix">
            <input {...common} id={fieldId(path)} inputMode="decimal" placeholder={disabled ? 'Choose a unit first' : unit === 'm' ? 'e.g. 3.05' : 'e.g. 3050'} value={value.main} onChange={(e) => set(`${path}.main`, e.target.value)} />
            {unit && <span className="input-affix__suffix" aria-hidden="true">{unit}</span>}
          </div>
        </div>
      )}
      <div aria-live="polite">
        {conv && <p className="measure__hint">{conv}</p>}
        {(smallWarning || largeWarning) && <p className="measure__warn">{smallWarning ?? largeWarning}</p>}
      </div>
    </FieldShell>
  );
}

// ---------------------------------------------------------------- Notices

export function Notice({ tone = 'info', children, role }: { tone?: 'info' | 'warn' | 'error' | 'success'; children: ReactNode; role?: string }) {
  const Icon = tone === 'warn' ? TriangleAlert : tone === 'error' ? AlertCircle : tone === 'success' ? CircleCheck : Info;
  return (
    <div className={`notice notice--${tone}`} role={role}>
      <Icon size={17} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
