import { ArrowLeft, ArrowRight, Check, ListChecks, Save, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { countryFromLocale } from '../shared/countries';
import { createEmptyForm, newPiece, uid } from '../shared/defaults';
import { checkFileAgainstLimits, collectFileRefs, extensionOf } from '../shared/files';
import { STEPS, type StepId } from '../shared/options';
import type { FileRef, FormData, PublicConfig } from '../shared/types';
import { isMeasurementEmpty } from '../shared/units';
import { issueMap, issuesForStep, validateForm, type ValidationContext } from '../shared/validation';
import { fetchConfig, submitForm, SubmitError, type SubmitSuccess } from './api';
import { ErrorSummary } from './components/ErrorSummary';
import { Notice } from './components/fields';
import { MobileProgress, Stepper } from './components/Stepper';
import { clearDraft, loadDraft, saveDraft } from './state/draft';
import { fileStore } from './state/fileStore';
import { FormContext, type FormContextValue } from './state/FormContext';
import { getIn, setIn } from './state/path';
import { ContactStep } from './steps/ContactStep';
import { CutoutsStep } from './steps/CutoutsStep';
import { DimensionsStep } from './steps/DimensionsStep';
import { EdgeStep } from './steps/EdgeStep';
import { FabricationStep } from './steps/FabricationStep';
import { ProjectStep } from './steps/ProjectStep';
import { ReviewStep, type SubmitState } from './steps/ReviewStep';
import { SuccessScreen } from './steps/SuccessScreen';
import { SurfaceStep } from './steps/SurfaceStep';
import { ThicknessStep } from './steps/ThicknessStep';

const REVIEW_INDEX = STEPS.length - 1;
const stepIndexOf = (id: string) => STEPS.findIndex((s) => s.id === id);
const MIME_BY_EXT: Record<string, string> = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

/** Every FileRef array in the form, including ones in currently hidden sections. */
function allFileRefs(form: FormData): FileRef[] {
  return [
    ...form.surface.referenceFiles,
    ...form.dimensions.pieces.flatMap((p) => p.drawingFiles),
    ...form.cutouts.items.flatMap((c) => c.drawingFiles),
    ...form.edge.referenceFiles,
    ...form.fabrication.drawingFiles,
    ...form.fabrication.templateFiles,
  ];
}

function stripFiles(form: FormData, ids: Set<string>): FormData {
  const keep = (refs: FileRef[]) => refs.filter((r) => !ids.has(r.id));
  return {
    ...form,
    surface: { ...form.surface, referenceFiles: keep(form.surface.referenceFiles) },
    dimensions: { ...form.dimensions, pieces: form.dimensions.pieces.map((p) => ({ ...p, drawingFiles: keep(p.drawingFiles) })) },
    cutouts: { ...form.cutouts, items: form.cutouts.items.map((c) => ({ ...c, drawingFiles: keep(c.drawingFiles) })) },
    edge: { ...form.edge, referenceFiles: keep(form.edge.referenceFiles) },
    fabrication: { ...form.fabrication, drawingFiles: keep(form.fabrication.drawingFiles), templateFiles: keep(form.fabrication.templateFiles) },
  };
}

function pieceIsBlank(form: FormData): boolean {
  const ps = form.dimensions.pieces;
  return ps.length === 1 && !ps[0].name.trim() && isMeasurementEmpty(ps[0].length) && isMeasurementEmpty(ps[0].width) && !ps[0].notes.trim();
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ---------------------------------------------------------------------------

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    fetchConfig().then(setConfig).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (!config) {
    return (
      <Shell>
        <div className="layout" style={{ display: 'block' }}>
          <div className="card loading" role="status">
            {error ? (
              <>
                <Notice tone="error">
                  <p><strong>The form could not be loaded.</strong></p>
                  <p>{error} Please check your connection and try again.</p>
                </Notice>
                <button type="button" className="btn btn--primary" onClick={load}>Try again</button>
              </>
            ) : (
              <>
                <span className="spinner" aria-hidden="true" />
                <span>Loading the Artizia Countertop Studio…</span>
              </>
            )}
          </div>
        </div>
      </Shell>
    );
  }
  return <Wizard config={config} />;
}

function Shell({ children, header }: { children: ReactNode; header?: ReactNode }) {
  return (
    <>
      <a href="#main" className="skip-link">Skip to the form</a>
      <header className="site-header">
        <div className="site-header__inner">
          <a className="brand" href={import.meta.env.BASE_URL}>
            <img className="brand__logo" src={`${import.meta.env.BASE_URL}artizia-logo.png`} alt="Artizia — Quartz Masterpieces" width={145} height={36} />
          </a>
          {header}
        </div>
      </header>
      {children}
      <footer className="site-footer">
        <div className="site-footer__inner">
          <span>&copy; {new Date().getFullYear()} Artizia · Engineered Quartz Surfaces</span>
          <span>Countertop Specification &amp; Order Form</span>
        </div>
      </footer>
    </>
  );
}

function Wizard({ config }: { config: PublicConfig }) {
  const initial = useMemo(() => loadDraft(), []);
  const [form, setForm] = useState<FormData>(() => initial?.form ?? createEmptyForm(countryFromLocale(navigator.language)));
  const [stepIndex, setStepIndex] = useState(() => Math.min(initial?.stepIndex ?? 0, REVIEW_INDEX));
  const [maxVisited, setMaxVisited] = useState(() => Math.min(initial?.maxVisited ?? 0, REVIEW_INDEX));
  const [startedAt, setStartedAt] = useState(() => initial?.startedAt ?? Date.now());
  const [restored, setRestored] = useState(Boolean(initial));
  const [savedAt, setSavedAt] = useState<number | null>(initial?.savedAt ?? null);
  const [shownSteps, setShownSteps] = useState<Set<StepId>>(() => new Set());
  const [summaryKey, setSummaryKey] = useState(0);
  const [returnToReview, setReturnToReview] = useState(false);
  const [submit, setSubmit] = useState<SubmitState>({ status: 'idle', progress: 0, error: null, issues: [] });
  const [result, setResult] = useState<SubmitSuccess | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const formRef = useRef(form);
  formRef.current = form;

  // Re-attach files saved in IndexedDB from a previous visit.
  useEffect(() => {
    const refs = allFileRefs(formRef.current);
    if (!refs.length) return;
    void fileStore.restore(refs.map((r) => r.id)).then((missing) => {
      if (!missing.length) return;
      const ids = new Set(missing);
      const names = refs.filter((r) => ids.has(r.id)).map((r) => r.name);
      setForm((f) => stripFiles(f, ids));
      setFileNotice(`We couldn't restore ${names.length === 1 ? 'one attached file' : `${names.length} attached files`} (${names.join(', ')}). Please attach ${names.length === 1 ? 'it' : 'them'} again.`);
    });
  }, []);

  // Save the draft on this device (debounced).
  useEffect(() => {
    if (result) return;
    const t = setTimeout(() => {
      const now = Date.now();
      if (saveDraft({ version: 1, form, stepIndex, maxVisited, startedAt, savedAt: now })) setSavedAt(now);
    }, 400);
    return () => clearTimeout(t);
  }, [form, stepIndex, maxVisited, startedAt, result]);

  const vctx: ValidationContext = useMemo(
    () => ({ catalogue: config.catalogue, edgeProfiles: config.edgeProfiles, uploads: config.uploads }),
    [config],
  );
  const issues = useMemo(() => validateForm(form, vctx), [form, vctx]);
  const visibleIssues = useMemo(() => issues.filter((i) => shownSteps.has(i.step)), [issues, shownSteps]);
  const errors = useMemo(() => issueMap(visibleIssues), [visibleIssues]);
  const issueSteps = useMemo(
    () => new Set(issues.filter((i) => i.step !== 'review' && stepIndexOf(i.step) < maxVisited).map((i) => i.step)),
    [issues, maxVisited],
  );

  const stepId = STEPS[stepIndex].id;

  const goTo = useCallback((i: number) => {
    const target = Math.max(0, Math.min(i, REVIEW_INDEX));
    // Pre-create one dimension group per piece mentioned in Project Details.
    if (STEPS[target].id === 'dimensions') {
      setForm((f) => {
        const n = Math.min(Number(f.project.pieceCount) || 0, 30);
        if (n > 1 && pieceIsBlank(f)) {
          return { ...f, dimensions: { ...f.dimensions, pieces: [f.dimensions.pieces[0], ...Array.from({ length: n - 1 }, () => newPiece())] } };
        }
        return f;
      });
    }
    setStepIndex(target);
    setMaxVisited((m) => Math.max(m, target));
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0 });
      document.getElementById('step-title')?.focus({ preventScroll: true });
    });
  }, []);

  const goToStep = useCallback((id: string) => {
    const i = stepIndexOf(id);
    if (i < 0) return;
    if (stepIndex === REVIEW_INDEX && i !== REVIEW_INDEX) setReturnToReview(true);
    goTo(i);
  }, [goTo, stepIndex]);

  const next = () => {
    const stepIssues = issuesForStep(issues, stepId);
    if (stepIssues.length) {
      setShownSteps((s) => new Set(s).add(stepId));
      setSummaryKey((k) => k + 1);
      return;
    }
    if (returnToReview) {
      setReturnToReview(false);
      goTo(REVIEW_INDEX);
    } else {
      goTo(stepIndex + 1);
    }
  };

  const back = () => goTo(stepIndex - 1);

  const startOver = async () => {
    if (!window.confirm('Start over? This clears everything you have entered on this device.')) return;
    clearDraft();
    await fileStore.clear();
    setForm(createEmptyForm(countryFromLocale(navigator.language)));
    setStepIndex(0);
    setMaxVisited(0);
    setStartedAt(Date.now());
    setShownSteps(new Set());
    setSubmit({ status: 'idle', progress: 0, error: null, issues: [] });
    setRestored(false);
    setFileNotice(null);
    setReturnToReview(false);
    setResult(null);
    setSavedAt(null);
    window.scrollTo({ top: 0 });
  };

  const handleSubmit = async () => {
    if (issues.length) {
      setShownSteps(new Set(STEPS.map((s) => s.id)));
      setSummaryKey((k) => k + 1);
      if (issues.every((i) => i.step === 'review')) document.getElementById('f-confirmAccuracy')?.focus();
      return;
    }
    setSubmit({ status: 'submitting', progress: 0, error: null, issues: [] });
    try {
      const res = await submitForm(form, { website: honeypot, elapsedMs: Date.now() - startedAt }, (p) =>
        setSubmit((s) => ({ ...s, progress: p })));
      clearDraft();
      await fileStore.clear();
      setResult(res);
    } catch (e) {
      const err = e instanceof SubmitError ? e : new SubmitError('Something went wrong. Please try again.', 'unknown');
      if (err.issues.length) setShownSteps(new Set(STEPS.map((s) => s.id)));
      setSubmit({ status: 'error', progress: 0, error: err.message, issues: err.issues });
      setSummaryKey((k) => k + 1);
    }
  };

  const addFiles = useCallback(async (path: string, current: FileRef[], files: File[]) => {
    const messages: string[] = [];
    let room = config.uploads.maxFiles - collectFileRefs(formRef.current).length;
    const added: FileRef[] = [];
    for (const file of files) {
      const type = file.type || MIME_BY_EXT[extensionOf(file.name)] || '';
      const err = checkFileAgainstLimits({ name: file.name, size: file.size, type }, config.uploads);
      if (err) { messages.push(err); continue; }
      if ([...current, ...added].some((c) => c.name === file.name && c.size === file.size)) {
        messages.push(`"${file.name}" is already attached.`);
        continue;
      }
      if (room <= 0) {
        messages.push(`You can attach up to ${config.uploads.maxFiles} files in total, so "${file.name}" was not added.`);
        continue;
      }
      const ref: FileRef = { id: uid('f'), name: file.name.slice(-200), size: file.size, type };
      await fileStore.put(ref.id, file);
      added.push(ref);
      room -= 1;
    }
    if (added.length) setForm((f) => setIn(f, path, [...((getIn(f, path) as FileRef[]) ?? []), ...added]));
    return messages;
  }, [config.uploads]);

  const removeFile = useCallback((path: string, _current: FileRef[], id: string) => {
    void fileStore.remove(id);
    setForm((f) => setIn(f, path, ((getIn(f, path) as FileRef[]) ?? []).filter((r) => r.id !== id)));
  }, []);

  const ctx: FormContextValue = {
    form,
    config,
    errors,
    set: (path, value) => setForm((f) => setIn(f, path, value)),
    update: (fn) => setForm(fn),
    addFiles,
    removeFile,
    goToStep,
  };

  if (result) {
    return (
      <Shell>
        <SuccessScreen result={result} onRestart={() => {
          setResult(null);
          setForm(createEmptyForm(countryFromLocale(navigator.language)));
          setStepIndex(0);
          setMaxVisited(0);
          setStartedAt(Date.now());
          setShownSteps(new Set());
          setSubmit({ status: 'idle', progress: 0, error: null, issues: [] });
          setRestored(false);
          setReturnToReview(false);
        }} />
      </Shell>
    );
  }

  const stepIssues = shownSteps.has(stepId) ? issuesForStep(issues, stepId) : [];
  const steps: Record<StepId, ReactNode> = {
    contact: <ContactStep index={0} />,
    project: <ProjectStep index={1} />,
    surface: <SurfaceStep index={2} />,
    dimensions: <DimensionsStep index={3} />,
    cutouts: <CutoutsStep index={4} />,
    thickness: <ThicknessStep index={5} />,
    edge: <EdgeStep index={6} />,
    fabrication: <FabricationStep index={7} />,
    review: (
      <ReviewStep
        index={8}
        submit={submit}
        onSubmit={handleSubmit}
        honeypot={honeypot}
        setHoneypot={setHoneypot}
        blockingIssues={[...visibleIssues, ...submit.issues.filter((s) => !visibleIssues.some((v) => v.path === s.path))]}
        summaryKey={summaryKey}
      />
    ),
  };

  return (
    <FormContext.Provider value={ctx}>
      <Shell header={
        <div className="draft-status" aria-live="polite">
          {savedAt && <span><span className="draft-status__dot" aria-hidden="true" />Progress saved on this device · {formatTime(savedAt)}</span>}
          <button type="button" className="link-button" onClick={startOver}>Start over</button>
        </div>
      }>
        {stepIndex === 0 && (
          <section className="hero" aria-labelledby="hero-title">
            <p className="hero__eyebrow">Quartz Countertop Specification &amp; Order Form</p>
            <h1 className="hero__title" id="hero-title">Artizia Countertop Studio</h1>
            <p className="hero__text">
              Share your project details, select your preferred Artizia surface and enter your countertop specifications.
              Our team reviews every submission and will contact you about the next steps.
            </p>
            <ul className="hero__meta">
              <li><ListChecks size={15} aria-hidden="true" />{STEPS.length} short steps</li>
              <li><Save size={15} aria-hidden="true" />Progress is saved on this device</li>
              <li><ShieldCheck size={15} aria-hidden="true" />Checked by our team before production</li>
            </ul>
          </section>
        )}
        {stepIndex !== 0 && <h1 className="sr-only">Artizia Countertop Studio</h1>}
        <div className="layout">
          <Stepper current={stepIndex} maxVisited={maxVisited} issueSteps={issueSteps} onSelect={(i) => goToStep(STEPS[i].id)} />
          <main id="main" style={{ minWidth: 0 }}>
            <div style={{ marginBottom: 14 }}><MobileProgress current={stepIndex} /></div>
            <form className="card" noValidate onSubmit={(e) => e.preventDefault()} aria-labelledby="step-title">
              {restored && stepIndex !== REVIEW_INDEX && (
                <div style={{ marginBottom: 20 }}>
                  <Notice tone="success">
                    <p>Welcome back — we&rsquo;ve restored the progress saved on this device.{' '}
                      <button type="button" className="link-button" onClick={() => setRestored(false)}>Dismiss</button>
                    </p>
                  </Notice>
                </div>
              )}
              {fileNotice && <div style={{ marginBottom: 20 }}><Notice tone="warn">{fileNotice}</Notice></div>}
              {stepId !== 'review' && <ErrorSummary issues={stepIssues} focusKey={summaryKey} />}

              {steps[stepId]}

              <nav className="step-nav" aria-label="Step navigation">
                {stepIndex > 0 ? (
                  <button type="button" className="btn btn--secondary" onClick={back}>
                    <ArrowLeft size={17} aria-hidden="true" /> Back
                  </button>
                ) : <span />}
                {stepId !== 'review' && (
                  <div className="step-nav__right">
                    <button type="button" className="btn btn--primary" onClick={next}>
                      {returnToReview ? <>Save &amp; return to review <Check size={17} aria-hidden="true" /></> : <>Continue <ArrowRight size={17} aria-hidden="true" /></>}
                    </button>
                  </div>
                )}
              </nav>
            </form>
          </main>
        </div>
      </Shell>
    </FormContext.Provider>
  );
}
