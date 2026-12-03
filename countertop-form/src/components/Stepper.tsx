import { Check } from 'lucide-react';
import { STEPS, type StepId } from '../../shared/options';

const NAV_LABELS: Record<StepId, string> = {
  contact: 'Your Details',
  project: 'Project Details',
  surface: 'Your Surface',
  dimensions: 'Dimensions',
  cutouts: 'Cutouts',
  thickness: 'Thickness',
  edge: 'Edge Profile',
  fabrication: 'Fabrication',
  review: 'Review & Submit',
};

export function Stepper({ current, maxVisited, issueSteps, onSelect }: {
  current: number;
  maxVisited: number;
  issueSteps: Set<StepId>;
  onSelect: (index: number) => void;
}) {
  return (
    <aside className="stepper" aria-label="Form progress">
      <nav aria-label="Form steps">
        <ol>
          {STEPS.map((s, i) => {
            const issue = issueSteps.has(s.id) && i !== current;
            const done = !issue && i !== current && i < maxVisited;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className={`stepper__item ${done ? 'is-done' : ''} ${issue ? 'has-issue' : ''}`}
                  aria-current={i === current ? 'step' : undefined}
                  disabled={i > maxVisited}
                  onClick={() => onSelect(i)}
                >
                  <span className="stepper__num" aria-hidden="true">{done ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
                  <span className="stepper__label">{NAV_LABELS[s.id]}</span>
                  {issue && <span className="sr-only"> (needs attention)</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="help-card">
        <h2>We review everything</h2>
        <p>Not sure about a measurement or option? Give your best estimate or choose &ldquo;Not sure&rdquo;. Our team checks every specification and will contact you before anything goes into production.</p>
      </div>
    </aside>
  );
}

export function MobileProgress({ current }: { current: number }) {
  const pct = ((current + 1) / STEPS.length) * 100;
  return (
    <div className="progress-mobile" aria-hidden="true">
      <div className="progress-mobile__row">
        <span className="progress-mobile__title">{NAV_LABELS[STEPS[current].id]}</span>
        <span>Step {current + 1} of {STEPS.length}</span>
      </div>
      <div className="progress-bar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
