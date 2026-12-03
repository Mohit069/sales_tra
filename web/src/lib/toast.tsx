import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { createStore } from './store';

type Tone = 'success' | 'error' | 'info';
interface Toast { id: number; tone: Tone; message: string; action?: { label: string; onClick: () => void } }

const store = createStore<Toast[]>('artizia.toasts.v1', []);
store.set([]);
let seq = 1;

export function toast(message: string, tone: Tone = 'success', action?: Toast['action'], ms = tone === 'error' ? 6000 : 3500) {
  const id = seq++;
  store.set((t) => [...t.slice(-1), { id, tone, message, action }]);
  setTimeout(() => store.set((t) => t.filter((x) => x.id !== id)), ms);
}
toast.error = (m: string) => toast(m, 'error');
toast.info = (m: string) => toast(m, 'info');

export function Toaster() {
  const toasts = store.useStore();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:bottom-6" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="animate-rise pointer-events-auto flex max-w-md items-start gap-3 rounded-md bg-ink px-4 py-3 text-[13.5px] text-white shadow-lift">
          {t.tone === 'success' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent-light" /> : t.tone === 'error' ? <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-300" /> : <Info className="mt-0.5 size-4 shrink-0 text-neutral-300" />}
          <span className="leading-snug">{t.message}</span>
          {t.action ? (
            <button className="ml-1 shrink-0 font-medium text-accent-light underline-offset-2 hover:underline" onClick={() => { t.action!.onClick(); store.set((x) => x.filter((y) => y.id !== t.id)); }}>
              {t.action.label}
            </button>
          ) : null}
          <button aria-label="Dismiss" className="ml-1 shrink-0 text-white/50 hover:text-white" onClick={() => store.set((x) => x.filter((y) => y.id !== t.id))}>
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
