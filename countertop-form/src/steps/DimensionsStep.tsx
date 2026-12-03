import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { newPiece } from '../../shared/defaults';
import { PIECE_SHAPE_OPTIONS } from '../../shared/options';
import { pieceLabel } from '../../shared/spec';
import type { FormData, Measurement, PieceShape, Unit } from '../../shared/types';
import { areaSqm, convertMeasurement, formatArea, isMeasurementEmpty, mmOrNull, UNIT_LABELS, UNIT_SHORT } from '../../shared/units';
import { ChoiceGroup, MeasurementField, Notice, TextAreaField, TextField } from '../components/fields';
import { FileUpload } from '../components/FileUpload';
import { StepHeader } from '../components/StepHeader';
import { PieceDimensionDiagram, ShapeIcon } from '../diagrams/diagrams';
import { getIn, setIn } from '../state/path';
import { useForm } from '../state/FormContext';

const PIECE_NAME_SUGGESTIONS = [
  'Main Kitchen Counter', 'Kitchen Island', 'Breakfast Counter', 'Bathroom Vanity', 'Wash Basin Counter',
  'Bar Counter', 'Reception Counter', 'Dining Table Top', 'Utility / Laundry Counter',
];

/** Every measurement field in the form (used when the client asks to convert units). */
export function measurementPaths(form: FormData): string[] {
  const paths: string[] = [];
  form.dimensions.pieces.forEach((_, i) => paths.push(`dimensions.pieces.${i}.length`, `dimensions.pieces.${i}.width`));
  form.cutouts.items.forEach((_, i) => ['length', 'width', 'diameter', 'x', 'y'].forEach((k) => paths.push(`cutouts.items.${i}.${k}`)));
  paths.push('fabrication.backsplashHeight');
  return paths;
}

export function DimensionsStep({ index }: { index: number }) {
  const { form, set, update } = useForm();
  const { unit, pieces } = form.dimensions;
  const [pendingUnit, setPendingUnit] = useState<Unit | null>(null);
  const [converted, setConverted] = useState<string | null>(null);

  const filledPaths = measurementPaths(form).filter((p) => !isMeasurementEmpty(getIn(form, p) as Measurement));

  const chooseUnit = (next: string) => {
    const u = next as Unit;
    if (u === unit) return;
    setConverted(null);
    if (unit && filledPaths.length > 0) setPendingUnit(u);
    else set('dimensions.unit', u);
  };

  const convertAll = () => {
    if (!pendingUnit) return;
    const from = unit;
    const to = pendingUnit;
    update((f) => {
      let next = f;
      for (const p of measurementPaths(f)) {
        const m = getIn(f, p) as Measurement;
        if (!isMeasurementEmpty(m)) next = setIn(next, p, convertMeasurement(m, from, to));
      }
      return setIn(next, 'dimensions.unit', to);
    });
    setConverted(`Converted ${filledPaths.length} measurement${filledPaths.length === 1 ? '' : 's'} from ${UNIT_SHORT[from as Unit]} to ${UNIT_SHORT[to]}. Please check the new values.`);
    setPendingUnit(null);
  };

  const removePiece = (i: number) => {
    const piece = pieces[i];
    const used = form.cutouts.items.some((c) => c.pieceId === piece.id);
    const hasData = piece.name.trim() || !isMeasurementEmpty(piece.length) || !isMeasurementEmpty(piece.width) || piece.notes.trim();
    if ((hasData || used) && !window.confirm(`Remove "${pieceLabel(piece.name, i)}"?${used ? ' Cutouts assigned to it will need a new piece.' : ''}`)) return;
    update((f) => ({
      ...f,
      dimensions: { ...f.dimensions, pieces: f.dimensions.pieces.filter((_, j) => j !== i) },
      cutouts: { ...f.cutouts, items: f.cutouts.items.map((c) => (c.pieceId === piece.id ? { ...c, pieceId: '' } : c)) },
    }));
  };

  const expected = Number(form.project.pieceCount) || 0;
  const areas = pieces.map((pc) => (pc.shape === 'rectangular' ? areaSqm(mmOrNull(pc.length, unit), mmOrNull(pc.width, unit), Number(pc.quantity) || 1) : null));
  const total = areas.filter((a): a is number => a !== null).reduce((a, b) => a + b, 0);

  return (
    <>
      <StepHeader
        index={index}
        intro="Add each countertop piece with its length and width. Approximate sizes are fine at this stage — our team will confirm final measurements before fabrication."
      />

      <ChoiceGroup
        path="dimensions.unit"
        label="How would you like to provide your measurements?"
        required
        options={(['mm', 'ftin', 'm'] as Unit[]).map((u) => ({ value: u, label: UNIT_LABELS[u] }))}
        columns={3}
        value={pendingUnit ?? unit}
        onChange={chooseUnit}
        hint="We'll use this unit for every measurement in the form, including cutouts."
      />

      {pendingUnit && (
        <div className="notice notice--warn" role="alertdialog" aria-labelledby="unit-change-title" style={{ marginTop: 14 }}>
          <div>
            <p id="unit-change-title"><strong>You've already entered {filledPaths.length} measurement{filledPaths.length === 1 ? '' : 's'} in {UNIT_LABELS[unit as Unit].toLowerCase()}.</strong></p>
            <p>Would you like us to convert them to {UNIT_LABELS[pendingUnit].toLowerCase()}? Nothing changes unless you choose to convert.</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn--primary btn--sm" onClick={convertAll}>Convert my measurements</button>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setPendingUnit(null)}>Keep {UNIT_SHORT[unit as Unit]}</button>
            </div>
          </div>
        </div>
      )}
      {converted && <div style={{ marginTop: 14 }}><Notice tone="success" role="status">{converted}</Notice></div>}

      <div className="diagram-layout" style={{ marginTop: 26 }}>
        <div className="diagram"><PieceDimensionDiagram /></div>
        <div className="notice notice--info" style={{ alignSelf: 'stretch' }}>
          <div>
            <p><strong>Measuring tips</strong></p>
            <p><strong>Length</strong> runs left to right along the front edge. <strong>Width / depth</strong> runs from the front edge back to the wall.</p>
            <p>Measure the finished countertop size, including any overhang.</p>
            <p>L-shaped or irregular? Enter it as separate rectangular pieces, or choose the shape and upload a sketch with all sides marked.</p>
          </div>
        </div>
      </div>

      {expected > 0 && expected !== pieces.length && (
        <div style={{ marginTop: 18 }}>
          <Notice tone="warn">You mentioned {expected} piece{expected === 1 ? '' : 's'} in Project Details and have added {pieces.length} here. That's fine — just check it's what you intended.</Notice>
        </div>
      )}

      <datalist id="piece-name-suggestions">
        {PIECE_NAME_SUGGESTIONS.map((n) => <option key={n} value={n} />)}
      </datalist>

      <div style={{ marginTop: 22 }}>
        {pieces.map((piece, i) => {
          const base = `dimensions.pieces.${i}`;
          const rect = piece.shape === 'rectangular';
          const area = areas[i];
          return (
            <section key={piece.id} className="group" aria-labelledby={`${piece.id}-title`}>
              <div className="group__head">
                <h3 className="group__title" id={`${piece.id}-title`}>
                  <span className="group__badge">{i + 1}</span>
                  {pieceLabel(piece.name, i)}
                </h3>
                {pieces.length > 1 && (
                  <button type="button" className="btn btn--danger-ghost" onClick={() => removePiece(i)} aria-label={`Remove ${pieceLabel(piece.name, i)}`}>
                    <Trash2 size={15} aria-hidden="true" /> Remove
                  </button>
                )}
              </div>
              <div className="grid grid--2">
                <TextField path={`${base}.name`} label="Piece name / location" optional list="piece-name-suggestions" placeholder="e.g. Main Kitchen Counter" />
                <TextField path={`${base}.quantity`} label="Quantity of identical pieces" required inputMode="numeric" maxLength={3} />
                <ChoiceGroup
                  path={`${base}.shape`}
                  label="Shape"
                  options={PIECE_SHAPE_OPTIONS.map((o) => ({ ...o, icon: <ShapeIcon shape={o.value as PieceShape} /> }))}
                  columns={4}
                  className="span-all"
                />
                {!rect && (
                  <div className="span-all">
                    <Notice>For {piece.shape === 'irregular' ? 'irregular' : 'L- and U-shaped'} pieces, please upload a drawing or sketch with every side measured, or describe each side in the notes. You can also give the overall length and width below.</Notice>
                  </div>
                )}
                <MeasurementField path={`${base}.length`} label={rect ? 'Length' : 'Overall length'} unit={unit} required={rect} optional={!rect} checkSmall hint="Left to right, along the front edge." />
                <MeasurementField path={`${base}.width`} label={rect ? 'Width / depth' : 'Overall width / depth'} unit={unit} required={rect} optional={!rect} checkSmall hint="Front edge to the wall (or back edge)." />
                {rect && (
                  <div className="span-all" aria-live="polite">
                    {area !== null
                      ? <span className="area-pill">Approx. area{Number(piece.quantity) > 1 ? ` (×${piece.quantity})` : ''}: <strong>{formatArea(area)}</strong></span>
                      : <span className="field__hint">The approximate area will appear here once you enter the length and width.</span>}
                  </div>
                )}
                {!rect && (
                  <div className="span-all">
                    <FileUpload path={`${base}.drawingFiles`} label="Drawing or sketch of this piece" hint="A photo of a hand sketch is fine, as long as every side is labelled." />
                  </div>
                )}
                <TextAreaField path={`${base}.notes`} label="Notes" optional rows={2} placeholder={rect ? 'e.g. overhang on one side, joins, wall on two sides' : 'Describe each side, e.g. A = 2400, B = 600, C = 1800…'} className="span-all" />
              </div>
            </section>
          );
        })}
      </div>

      <button
        type="button"
        className="btn btn--add"
        style={{ marginTop: 16 }}
        onClick={() => set('dimensions.pieces', [...pieces, newPiece()])}
        disabled={pieces.length >= 30}
      >
        <Plus size={18} aria-hidden="true" /> Add Another Countertop Piece
      </button>

      <div className="total-area">
        <span className="field__hint" style={{ margin: 0 }}>Areas are approximate and do not replace a final site measurement.</span>
        {total > 0 && <span>Total approx. area: <span className="total-area__value">{formatArea(total)}</span></span>}
      </div>
    </>
  );
}
