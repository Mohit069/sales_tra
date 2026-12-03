import { YES_NO_UNSURE_OPTIONS } from '../../shared/options';
import { ChoiceGroup, MeasurementField, Notice, TextAreaField, TextField } from '../components/fields';
import { FileUpload } from '../components/FileUpload';
import { StepHeader } from '../components/StepHeader';
import { useForm } from '../state/FormContext';

export function FabricationStep({ index }: { index: number }) {
  const { form } = useForm();
  const f = form.fabrication;
  const unit = form.dimensions.unit;
  return (
    <>
      <StepHeader
        index={index}
        intro="Everything on this page is optional. Share whatever you know — our team will discuss the details with you."
      />

      <h3 className="section-title">Backsplash &amp; waterfall</h3>
      <div className="grid grid--2">
        <ChoiceGroup
          path="fabrication.backsplash"
          label="Backsplash required?"
          optional
          options={YES_NO_UNSURE_OPTIONS}
          columns={3}
          allowDeselect
          hint="A strip of the same surface fixed to the wall behind the countertop."
        />
        {f.backsplash === 'yes' ? (
          <MeasurementField path="fabrication.backsplashHeight" label="Backsplash height" unit={unit} optional hint="Height up the wall, measured from the countertop." />
        ) : <div />}
        <ChoiceGroup
          path="fabrication.waterfall"
          label="Waterfall edge required?"
          optional
          options={YES_NO_UNSURE_OPTIONS}
          columns={3}
          allowDeselect
          hint="Where the countertop continues vertically down the side of the cabinet to the floor. (Different from the “Waterfall” edge profile in Step 7.)"
        />
        {(f.waterfall === 'yes' || f.waterfall === 'unsure') ? (
          <TextAreaField path="fabrication.waterfallNotes" label="Waterfall details" optional rows={3} placeholder="e.g. both ends of the island, height 900 mm" />
        ) : <div />}
      </div>

      <h3 className="section-title">Edges, drilling &amp; special details</h3>
      <div className="grid grid--2">
        <TextField
          path="fabrication.finishedEdges"
          label="Number of finished edges"
          optional
          inputMode="numeric"
          maxLength={3}
          placeholder="e.g. 3"
        />
        <TextAreaField path="fabrication.edgeFinishNotes" label="Edge finish / special polishing requirements" optional rows={2} placeholder="e.g. polish all exposed edges" />
        <TextAreaField path="fabrication.drilling" label="Tap holes or additional drilling" optional rows={2} placeholder="e.g. soap dispenser hole, socket holes" />
        <TextAreaField path="fabrication.notches" label="Special notches, corners or cutouts" optional rows={2} placeholder="e.g. notch around a pillar, radius corner" />
        <TextAreaField path="fabrication.instructions" label="Additional fabrication instructions" optional rows={3} className="span-all" placeholder="Anything else our fabrication team should know" />
      </div>
      <p className="field__hint field__hint--after">Finished edges are the visible edges that receive your chosen edge profile — usually the front, plus any exposed ends.</p>

      <h3 className="section-title">Drawings &amp; templates</h3>
      <div className="grid grid--2">
        <FileUpload path="fabrication.drawingFiles" label="Technical drawing" optional hint="Kitchen layout, CAD drawing or architect's plan." />
        <FileUpload path="fabrication.templateFiles" label="Site measurement or template" optional hint="A measurement sheet or photo of a template." />
      </div>
      <div style={{ marginTop: 16 }}>
        <Notice>Files are uploaded securely when you submit and are only seen by the Artizia team.</Notice>
      </div>
    </>
  );
}
