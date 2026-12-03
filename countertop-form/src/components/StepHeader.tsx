import type { ReactNode } from 'react';
import { STEPS } from '../../shared/options';

export function StepHeader({ index, intro }: { index: number; intro?: ReactNode }) {
  return (
    <header className="step-head">
      <p className="step-head__eyebrow">Step {index + 1} of {STEPS.length}</p>
      <h2 className="step-head__title" id="step-title" tabIndex={-1}>{STEPS[index].title}</h2>
      {intro && <p className="step-head__intro">{intro}</p>}
    </header>
  );
}
