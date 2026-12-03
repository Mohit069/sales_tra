import { activeProducts, availableFinishes } from '../../shared/catalogue';
import { QUANTITY_UNIT_OPTIONS, SLAB_SELECTION_OPTIONS } from '../../shared/options';
import { Notice, SelectField, TextAreaField, TextField } from '../components/fields';
import { FileUpload } from '../components/FileUpload';
import { ProductCombobox } from '../components/ProductCombobox';
import { StepHeader } from '../components/StepHeader';
import { useForm } from '../state/FormContext';

export function SurfaceStep({ index }: { index: number }) {
  const { form, config, set } = useForm();
  const s = form.surface;
  const hasCatalogue = activeProducts(config.catalogue).length > 0;
  const finishes = availableFinishes(config.catalogue, s.productId);

  return (
    <>
      <StepHeader
        index={index}
        intro="Tell us which Artizia surface you have in mind. If you're still deciding, enter your favourite — our team can suggest alternatives."
      />

      <div className="grid grid--2">
        <div className="span-all">
          {hasCatalogue ? (
            <ProductCombobox />
          ) : (
            <TextField
              path="surface.productName"
              label="Product name / colour"
              required
              placeholder="As shown in the Artizia catalogue or on your sample"
              hint="Please type the product name or colour exactly as it appears in the Artizia catalogue, brochure or sample."
            />
          )}
        </div>
        <TextField path="surface.productCode" label="Product code" optional placeholder="If known" maxLength={100} />

        {finishes.length > 0 ? (
          <SelectField
            path="surface.finish"
            label="Surface finish"
            optional
            options={[...finishes.map((f) => ({ value: f.id, label: f.name })), { value: 'unsure', label: 'Not sure — please advise' }]}
            placeholder="Select a finish"
          />
        ) : (
          <TextField
            path="surface.finish"
            label="Preferred surface finish"
            optional
            placeholder="If you have a preference"
            hint="Available finishes for your chosen surface will be confirmed by our team."
          />
        )}
      </div>

      <h3 className="section-title">Slab &amp; quantity</h3>
      <div className="grid grid--2">
        <SelectField path="surface.slabSelection" label="Preferred slab selection" optional options={SLAB_SELECTION_OPTIONS} placeholder="Select an option" className="span-all" />
        {s.slabSelection === 'specific' && (
          <TextField path="surface.slabReference" label="Slab or batch reference" required placeholder="e.g. as noted on your slab viewing" className="span-all" />
        )}
        <TextField path="surface.quantityValue" label="Quantity required" optional inputMode="decimal" maxLength={10} placeholder="e.g. 2" />
        <SelectField
          path="surface.quantityUnit"
          label="Quantity in"
          optional
          options={QUANTITY_UNIT_OPTIONS}
          placeholder="Select unit"
          onChange={(v) => {
            set('surface.quantityUnit', v);
            if (v === 'unsure') set('surface.quantityValue', '');
          }}
        />
        {s.quantityUnit === 'unsure' && (
          <div className="span-all">
            <Notice>No problem — we'll estimate the quantity from the countertop dimensions you provide in Step 4.</Notice>
          </div>
        )}
      </div>

      <h3 className="section-title">References</h3>
      <div className="stack">
        <FileUpload
          path="surface.referenceFiles"
          label="Upload a reference image"
          optional
          hint="An inspiration photo, drawing, or picture of the product or sample you like."
        />
        <TextAreaField
          path="surface.preferences"
          label="Additional product preferences"
          optional
          placeholder="e.g. prefer subtle veining, warm tones, alternatives if unavailable…"
        />
      </div>
      {finishes.length > 0 && s.finish === 'unsure' && (
        <div style={{ marginTop: 16 }}>
          <Notice>We'll recommend a finish that suits your application.</Notice>
        </div>
      )}
    </>
  );
}
