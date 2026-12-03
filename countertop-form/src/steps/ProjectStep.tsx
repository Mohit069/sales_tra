import { APPLICATION_OPTIONS, INSTALLATION_TYPE_OPTIONS, PROJECT_TYPE_OPTIONS, STAGE_OPTIONS } from '../../shared/options';
import { CheckboxGroup, ChoiceGroup, Notice, SelectField, TextField } from '../components/fields';
import { StepHeader } from '../components/StepHeader';
import { useForm } from '../state/FormContext';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ProjectStep({ index }: { index: number }) {
  const { form, set } = useForm();
  const p = form.project;
  return (
    <>
      <StepHeader
        index={index}
        intro="A little context about the project helps us recommend the right surface and fabrication approach."
      />

      <div className="grid grid--2">
        <TextField path="project.projectName" label="Project name" optional placeholder="e.g. Sharma Residence — Kitchen" className="span-all" />
        <SelectField path="project.projectType" label="Project type" optional options={PROJECT_TYPE_OPTIONS} />
        {p.projectType === 'other'
          ? <TextField path="project.projectTypeOther" label="Please describe the project type" required />
          : <div className="hide-mobile" />}
      </div>

      <div style={{ marginTop: 22 }}>
        <CheckboxGroup
          path="project.applications"
          label="Application"
          optional
          hint="Select everything that applies."
          options={APPLICATION_OPTIONS}
          values={p.applications}
          columns={4}
          onToggle={(value, checked) =>
            set('project.applications', checked ? [...p.applications, value] : p.applications.filter((a) => a !== value))}
        />
        {p.applications.includes('other') && (
          <div style={{ marginTop: 14 }}>
            <TextField path="project.applicationOther" label="Please describe the application" required placeholder="e.g. Outdoor kitchen" />
          </div>
        )}
      </div>

      <div className="grid grid--2" style={{ marginTop: 22 }}>
        <ChoiceGroup path="project.stage" label="Project stage" optional options={STAGE_OPTIONS} columns={2} allowDeselect className="span-all" />
        {p.stage === 'planning' && (
          <div className="span-all">
            <Notice>No final measurements yet? That's fine — share approximate sizes and we'll confirm everything with you later.</Notice>
          </div>
        )}
        <TextField path="project.installDate" label="Expected installation date" optional type="date" min={todayIso()} />
        <TextField
          path="project.pieceCount"
          label="Number of countertop pieces"
          required
          inputMode="numeric"
          maxLength={3}
          placeholder="e.g. 2"
        />
        <p className="field__hint span-all" style={{ marginTop: -8 }}>
          Count each separate slab section — for example a main counter and an island are 2 pieces. You'll describe each one in Step 4.
        </p>
        <ChoiceGroup
          path="project.installationType"
          label="Is this a new installation or a replacement?"
          optional
          options={INSTALLATION_TYPE_OPTIONS}
          columns={3}
          allowDeselect
          className="span-all"
        />
        {p.installationType === 'replacement' && (
          <TextField path="project.existingMaterial" label="Current countertop material" optional placeholder="e.g. Granite, laminate" />
        )}
        {p.installationType === 'other' && (
          <TextField path="project.installationTypeOther" label="Please describe" required placeholder="e.g. Partial renovation" />
        )}
      </div>
    </>
  );
}
