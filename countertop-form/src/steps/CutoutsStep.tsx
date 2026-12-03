import { Check, Plus, Trash2 } from 'lucide-react';
import { newCutout } from '../../shared/defaults';
import { cutoutWarnings } from '../../shared/geometry';
import { CUTOUT_REFERENCE_OPTIONS, CUTOUT_SHAPE_OPTIONS, CUTOUT_TYPE_OPTIONS, CUTOUT_TYPE_SHORT } from '../../shared/options';
import { pieceLabel } from '../../shared/spec';
import type { Cutout, CutoutType, FormData } from '../../shared/types';
import { isMeasurementEmpty, UNIT_LABELS } from '../../shared/units';
import { CheckboxGroup, ChoiceGroup, MeasurementField, Notice, SelectField, TextAreaField, TextField } from '../components/fields';
import { FileUpload } from '../components/FileUpload';
import { StepHeader } from '../components/StepHeader';
import { CutoutDiagram } from '../diagrams/CutoutDiagram';
import { fieldId, useForm } from '../state/FormContext';

function hasData(c: Cutout): boolean {
  return [c.length, c.width, c.diameter, c.x, c.y].some((m) => !isMeasurementEmpty(m)) || Boolean(c.notes.trim()) || c.drawingFiles.length > 0;
}

function withTypes(f: FormData, items: Cutout[]): FormData {
  const types = CUTOUT_TYPE_OPTIONS.map((o) => o.value as CutoutType).filter((t) => items.some((i) => i.type === t));
  return { ...f, cutouts: { noneRequired: items.length ? false : null, selectedTypes: types, items } };
}

export function CutoutsStep({ index }: { index: number }) {
  const { form, update, set, goToStep } = useForm();
  const { unit, pieces } = form.dimensions;
  const { items, noneRequired, selectedTypes } = form.cutouts;
  const defaultPiece = pieces.length === 1 ? pieces[0].id : '';

  const toggleType = (value: string, checked: boolean) => {
    const type = value as CutoutType;
    if (checked) {
      update((f) => ({
        ...f,
        cutouts: {
          noneRequired: false,
          selectedTypes: [...f.cutouts.selectedTypes.filter((t) => t !== type), type],
          items: f.cutouts.items.some((i) => i.type === type) ? f.cutouts.items : [...f.cutouts.items, newCutout(type, defaultPiece)],
        },
      }));
    } else {
      const affected = items.filter((i) => i.type === type);
      if (affected.some(hasData) && !window.confirm(`Remove the ${CUTOUT_TYPE_SHORT[type].toLowerCase()} cutout details you've entered?`)) return;
      update((f) => withTypes(f, f.cutouts.items.filter((i) => i.type !== type)));
    }
  };

  const toggleNone = (checked: boolean) => {
    if (checked) {
      if (items.some(hasData) && !window.confirm('Remove all the cutout details you have entered?')) return;
      update((f) => ({ ...f, cutouts: { noneRequired: true, selectedTypes: [], items: [] } }));
    } else {
      set('cutouts.noneRequired', null);
    }
  };

  const removeCutout = (i: number) => {
    if (hasData(items[i]) && !window.confirm(`Remove cutout ${i + 1}?`)) return;
    update((f) => withTypes(f, f.cutouts.items.filter((_, j) => j !== i)));
  };

  const changeType = (i: number, type: string) => {
    update((f) => withTypes(f, f.cutouts.items.map((c, j) => (j === i ? { ...c, type: type as CutoutType, shape: type === 'tap' && c.shape === 'rectangular' && !hasData(c) ? 'circular' : c.shape } : c))));
  };

  const addCutout = () => {
    const type = items.length ? items[items.length - 1].type : 'sink';
    update((f) => withTypes(f, [...f.cutouts.items, newCutout(type, defaultPiece)]));
  };

  return (
    <>
      <StepHeader
        index={index}
        intro="Tell us about any openings in the countertop — sinks, hobs, tap holes and more. Each cutout has a size and a position."
      />

      {!unit && (
        <div style={{ marginBottom: 20 }}>
          <Notice tone="warn">
            Please choose a measurement unit in Step 4 first.{' '}
            <button type="button" className="link-button" onClick={() => goToStep('dimensions')}>Go to Countertop Dimensions</button>
          </Notice>
        </div>
      )}

      <CheckboxGroup
        path="cutouts.noneRequired"
        label="Does your countertop require any cutouts?"
        required
        hint="Select all that apply."
        options={CUTOUT_TYPE_OPTIONS}
        values={noneRequired === false ? selectedTypes : []}
        onToggle={toggleType}
        columns={3}
        extra={
          <label className="choice choice--check">
            <input type="checkbox" checked={noneRequired === true} onChange={(e) => toggleNone(e.target.checked)} />
            <span className="choice__mark" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
            <span className="choice__body"><span className="choice__label">No Cutouts Required</span></span>
          </label>
        }
      />

      {noneRequired === false && items.length > 0 && (
        <>
          <div style={{ marginTop: 22 }}>
            <Notice>
              <p><strong>Please measure the cutout size and its distance from the countertop edges separately.</strong></p>
              <p>If you're unsure, upload a drawing or sketch and our team can help clarify the measurements.</p>
              {unit && <p>All values in {UNIT_LABELS[unit].toLowerCase()}, as chosen in Step 4.</p>}
            </Notice>
          </div>

          <div style={{ marginTop: 20 }}>
            {items.map((c, i) => {
              const base = `cutouts.items.${i}`;
              const piece = pieces.find((p) => p.id === c.pieceId) ?? (pieces.length === 1 ? pieces[0] : undefined);
              const warnings = cutoutWarnings(c, piece, unit);
              const qty = Number(c.quantity) || 1;
              return (
                <section key={c.id} className="group" aria-labelledby={`${c.id}-title`}>
                  <div className="group__head">
                    <h3 className="group__title" id={`${c.id}-title`}>
                      <span className="group__badge">{i + 1}</span>
                      {c.type === 'other' && c.typeOther.trim() ? c.typeOther.trim() : CUTOUT_TYPE_SHORT[c.type]}
                      {piece && pieces.length > 1 && <span className="group__meta">in {pieceLabel(piece.name, pieces.indexOf(piece))}</span>}
                    </h3>
                    <button type="button" className="btn btn--danger-ghost" onClick={() => removeCutout(i)} aria-label={`Remove cutout ${i + 1}`}>
                      <Trash2 size={15} aria-hidden="true" /> Remove
                    </button>
                  </div>

                  <div className="grid grid--3">
                    <SelectField path={`${base}.type`} label="Cutout type" options={CUTOUT_TYPE_OPTIONS} onChange={(v) => v && changeType(i, v)} placeholder="Select type" />
                    {pieces.length > 1 ? (
                      <SelectField
                        path={`${base}.pieceId`}
                        label="Which countertop piece?"
                        required
                        options={pieces.map((p, pi) => ({ value: p.id, label: `${pi + 1}. ${pieceLabel(p.name, pi)}` }))}
                        placeholder="Select piece"
                      />
                    ) : (
                      <div className="field">
                        <span className="field__label">Countertop piece</span>
                        <p style={{ margin: '12px 0 0' }}>{pieceLabel(pieces[0]?.name ?? '', 0)}</p>
                      </div>
                    )}
                    <TextField path={`${base}.quantity`} label="Quantity" required inputMode="numeric" maxLength={2} />
                    {c.type === 'other' && <TextField path={`${base}.typeOther`} label="What is this cutout for?" required placeholder="e.g. Soap dispenser, pop-up socket" className="span-all" />}
                  </div>
                  {qty > 1 && (
                    <p className="field__hint field__hint--after">
                      Several identical cutouts in different places? Add each one separately with &ldquo;+ Add Another Cutout&rdquo; so we can record every position.
                    </p>
                  )}

                  <div style={{ marginTop: 18 }}>
                    <ChoiceGroup path={`${base}.shape`} label="Cutout shape" options={CUTOUT_SHAPE_OPTIONS} columns={4} />
                  </div>

                  <p className="section-title" style={{ margin: '26px 0 14px' }}>1 · Cutout size</p>
                  {c.shape === 'circular' && (
                    <div className="grid grid--2">
                      <MeasurementField path={`${base}.diameter`} label="Diameter" unit={unit} required hint="Measured straight across the circle." />
                    </div>
                  )}
                  {(c.shape === 'rectangular' || c.shape === 'oval') && (
                    <div className="grid grid--2">
                      <MeasurementField path={`${base}.length`} label="Length" unit={unit} required hint="Left to right, parallel to the front edge." />
                      <MeasurementField path={`${base}.width`} label="Width" unit={unit} required hint="Front to back." />
                    </div>
                  )}
                  {c.shape === 'custom' && (
                    <Notice>Please upload a technical drawing of the custom cutout below, or describe its shape and size in the notes.</Notice>
                  )}

                  <p className="section-title" style={{ margin: '28px 0 14px' }}>2 · Cutout position</p>
                  <div className="stack">
                    <ChoiceGroup
                      path={`${base}.reference`}
                      label="Measure the position to the…"
                      options={CUTOUT_REFERENCE_OPTIONS}
                      columns={3}
                    />
                    <CutoutDiagram cutout={c} piece={piece} unit={unit} index={i} />
                    <div className="grid grid--2">
                      <MeasurementField
                        path={`${base}.x`}
                        label="X — from the left edge"
                        unit={unit}
                        required={c.reference !== 'drawing'}
                        optional={c.reference === 'drawing'}
                        hint={c.reference === 'front-left' ? 'Left edge → front-left corner of the cutout.' : 'Left edge → centre of the cutout.'}
                      />
                      <MeasurementField
                        path={`${base}.y`}
                        label="Y — from the front edge"
                        unit={unit}
                        required={c.reference !== 'drawing'}
                        optional={c.reference === 'drawing'}
                        hint={c.reference === 'front-left' ? 'Front edge → front-left corner of the cutout.' : 'Front edge → centre of the cutout.'}
                      />
                    </div>
                  </div>

                  {warnings.length > 0 && (
                    <div style={{ marginTop: 14 }} aria-live="polite">
                      <Notice tone="warn">
                        <p><strong>Please double-check these numbers</strong> (you can still continue):</p>
                        {warnings.map((w) => <p key={w}>{w}</p>)}
                      </Notice>
                    </div>
                  )}

                  <div className="grid grid--2" style={{ marginTop: 18 }}>
                    <TextAreaField path={`${base}.notes`} label="Additional notes" optional rows={3} placeholder="e.g. undermount sink, model number, distance from another cutout" />
                    <FileUpload
                      path={`${base}.drawingFiles`}
                      label="Drawing / sink or hob template"
                      required={c.shape === 'custom' || c.reference === 'drawing'}
                      optional={!(c.shape === 'custom' || c.reference === 'drawing')}
                      hint="Manufacturer cutout templates are very helpful."
                    />
                  </div>
                </section>
              );
            })}
          </div>

          <button type="button" className="btn btn--add" style={{ marginTop: 16 }} onClick={addCutout} disabled={items.length >= 40} id={fieldId('cutouts.add')}>
            <Plus size={18} aria-hidden="true" /> Add Another Cutout
          </button>
        </>
      )}

      {noneRequired === true && (
        <div style={{ marginTop: 18 }}>
          <Notice tone="success">Noted — no cutouts required. You can come back and add them at any time.</Notice>
        </div>
      )}
    </>
  );
}
