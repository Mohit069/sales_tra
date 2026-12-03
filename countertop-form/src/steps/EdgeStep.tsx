import { Check } from 'lucide-react';
import { enabledEdgeProfiles } from '../../shared/catalogue';
import { FieldShell, Notice, TextAreaField } from '../components/fields';
import { FileUpload } from '../components/FileUpload';
import { StepHeader } from '../components/StepHeader';
import { EdgeProfileArt } from '../diagrams/diagrams';
import { fieldId, useForm } from '../state/FormContext';

export function EdgeStep({ index }: { index: number }) {
  const { form, config, set, errors } = useForm();
  const profiles = enabledEdgeProfiles(config.edgeProfiles);
  const value = form.edge.profileId;
  const error = errors['edge.profileId'];

  return (
    <>
      <StepHeader
        index={index}
        intro="Choose the edge finish you prefer. If you're not sure which option is suitable for your design, select “Help Me Choose” and our team will assist you."
      />

      <FieldShell path="edge.profileId" label="Edge profile" required hint="Each drawing shows the edge in cross-section — as if the countertop were cut through." group>
        <div className="edge-grid" role="radiogroup" aria-invalid={error ? true : undefined} aria-required>
          {profiles.map((p, i) => (
            <label key={p.id} className="edge-card">
              <input
                type="radio"
                name="edge-profile"
                id={i === 0 ? fieldId('edge.profileId') : undefined}
                value={p.id}
                checked={value === p.id}
                onChange={() => set('edge.profileId', p.id)}
              />
              <span className="edge-card__check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
              <span className="edge-card__art"><EdgeProfileArt profile={p} /></span>
              <span className="edge-card__name">{p.name}</span>
            </label>
          ))}
          <label className="edge-card edge-card--help">
            <input type="radio" name="edge-profile" value="help" checked={value === 'help'} onChange={() => set('edge.profileId', 'help')} />
            <span className="edge-card__check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
            <span className="edge-card__art" aria-hidden="true"><span>?</span></span>
            <span className="edge-card__name">Not sure — Help Me Choose</span>
          </label>
        </div>
      </FieldShell>

      <div style={{ marginTop: 18 }}>
        <Notice>
          Edge profile availability depends on the selected Artizia product, slab thickness and fabrication setup. Our team will confirm that your chosen edge is available.
        </Notice>
      </div>

      <div className="grid grid--2" style={{ marginTop: 22 }}>
        <TextAreaField path="edge.customRequirement" label="Custom edge requirements" optional rows={4} placeholder="e.g. mitred edge for a thicker look, different edge on the island" />
        <FileUpload path="edge.referenceFiles" label="Close-up reference image" optional imagesOnly hint="A photo of an edge you like." />
      </div>
    </>
  );
}
