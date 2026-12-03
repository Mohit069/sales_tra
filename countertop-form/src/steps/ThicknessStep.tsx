import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { availableThicknesses } from '../../shared/catalogue';
import { FieldShell, Notice, TextAreaField, TextField } from '../components/fields';
import { StepHeader } from '../components/StepHeader';
import { ThicknessArt } from '../diagrams/diagrams';
import { fieldId, useForm } from '../state/FormContext';

export function ThicknessStep({ index }: { index: number }) {
  const { form, config, set, errors } = useForm();
  const t = form.thickness;
  const options = availableThicknesses(config.catalogue, form.surface.productId);
  const error = errors['thickness.choice'];
  const productName = form.surface.productName.trim();

  const cards: { value: string; title: ReactNode; hint: string; mm: number | null }[] = [
    ...options.map((mm) => ({ value: String(mm), title: <>{mm}<small>mm</small></>, hint: 'Standard thickness', mm })),
    { value: 'custom', title: 'Other', hint: 'Custom requirement', mm: null },
    { value: 'unsure', title: 'Not sure', hint: 'Please advise', mm: null },
  ];

  return (
    <>
      <StepHeader
        index={index}
        intro="Slab thickness is measured in millimetres. It is separate from your countertop length, width and cutout sizes."
      />

      {options.length === 0 && (
        <div style={{ marginBottom: 20 }}>
          <Notice>
            The thicknesses available for {productName ? <strong>{productName}</strong> : 'your chosen surface'} will be confirmed by our team.
            If you already know the thickness you need, choose &ldquo;Other&rdquo; and enter it below — otherwise select &ldquo;Not sure&rdquo;.
          </Notice>
        </div>
      )}
      {options.length > 0 && form.surface.productId && (
        <p className="field__hint" style={{ marginBottom: 14 }}>Showing the thicknesses offered for <strong>{productName}</strong>.</p>
      )}

      <FieldShell path="thickness.choice" label="What thickness do you require?" required group>
        <div className={`choices choices--${Math.min(cards.length, 4) as 2 | 3 | 4}`} role="radiogroup" aria-invalid={error ? true : undefined} aria-required>
          {cards.map((c, i) => (
            <label key={c.value} className="choice thickness-card">
              <input
                type="radio"
                id={i === 0 ? fieldId('thickness.choice') : undefined}
                name="thickness-choice"
                value={c.value}
                checked={t.choice === c.value}
                onChange={() => set('thickness.choice', c.value)}
              />
              <span className="choice__mark" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
              {c.mm !== null ? <ThicknessArt mm={c.mm} /> : null}
              <span className="thickness-value">{c.title}</span>
              <span className="choice__hint">{c.hint}</span>
            </label>
          ))}
        </div>
      </FieldShell>

      {t.choice === 'custom' && (
        <div className="grid grid--2" style={{ marginTop: 20 }}>
          <TextField path="thickness.customValue" label="Required thickness" required inputMode="decimal" suffix="mm" maxLength={6} placeholder="e.g. 20" />
        </div>
      )}
      {t.choice === 'custom' && options.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <Notice tone="warn">Custom thicknesses depend on product availability and fabrication — our team will confirm whether this is possible.</Notice>
        </div>
      )}

      <div style={{ marginTop: 22 }}>
        <TextAreaField path="thickness.notes" label="Thickness notes" optional rows={2} placeholder="e.g. thicker look on the island using a mitred edge" />
      </div>
    </>
  );
}
