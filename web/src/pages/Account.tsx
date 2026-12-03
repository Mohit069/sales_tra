import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Lock } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { keys, useMe, useTitle } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Button, Field, Input, Modal } from '../components/ui';
import type { User } from '@shared/types';

export function LoginPage() {
  useTitle('Sign in');
  const { data: me } = useMe();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const raw = params.get('next') || '/staff';
  const next = raw.startsWith('/') && raw !== '/' ? raw : '/staff';
  if (me) return <Navigate to={next} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api.post<{ user: User }>('/api/auth/login', { email, password });
      qc.setQueryData(keys.me, r.user);
      nav(next, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink lg:block">
        <img src="/brand/login-slab.jpg" alt="" className="absolute inset-0 size-full object-cover opacity-90" onError={(e) => (e.currentTarget.style.display = 'none')} />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <img src="/brand/logo-full.png" alt="Artizia" className="mb-6 w-[220px]" />
          <p className="display max-w-md text-[26px] leading-tight text-white/95">Show the surface. Quote with confidence.</p>
          <p className="mt-3 max-w-md text-[14px] text-white/70">The Artizia sales studio — catalogue, proforma and final invoices in one place.</p>
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-16">
        <form onSubmit={submit} className="w-full max-w-sm">
          <img src="/brand/logo-full-dark.png" alt="Artizia" className="mb-10 w-[170px] lg:hidden" />
          <div className="eyebrow mb-3">Sales Studio</div>
          <h1 className="display mb-2 text-[28px]">Welcome back</h1>
          <p className="mb-8 text-[14px] text-muted">Sign in with your Artizia account.</p>
          <div className="space-y-4">
            <Field label="E-mail" htmlFor="email">
              <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p> : null}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} icon={!busy ? <Lock className="size-4 text-accent-light" /> : undefined}>
              Sign in
            </Button>
          </div>
          <p className="mt-8 text-[12px] leading-relaxed text-faint">Forgotten your password? Ask your administrator to reset it.</p>
          <p className="mt-2 text-[12px] text-faint">Looking for our surfaces? <a href="/" className="text-accent-dark hover:text-ink">Visit the client page →</a></p>
        </form>
      </div>
    </div>
  );
}

function PasswordForm({ onDone, submitLabel = 'Update password' }: { onDone: () => void; submitLabel?: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      setError('');
      if (next !== confirmPw) { setError('The new passwords do not match'); return; }
      setBusy(true);
      try {
        await api.post('/api/auth/password', { current, next });
        toast('Password updated');
        onDone();
      } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
    }}>
      <Field label="Current password"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
      <Field label="New password" hint="At least 8 characters, with letters and numbers."><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></Field>
      <Field label="Repeat new password"><Input type="password" autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} required /></Field>
      {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p> : null}
      <Button type="submit" variant="primary" loading={busy} className="w-full" icon={<ArrowRight className="size-4" />}>{submitLabel}</Button>
    </form>
  );
}

export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Change password" size="sm">
      <PasswordForm onDone={onClose} />
    </Modal>
  );
}

export function ForcedPasswordChange({ user }: { user: User }) {
  const qc = useQueryClient();
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <img src="/brand/logo-full-dark.png" alt="Artizia" className="mb-10 w-[160px]" />
        <h1 className="display mb-2 text-[26px]">Choose a new password</h1>
        <p className="mb-6 text-[14px] text-muted">Hi {user.name.split(' ')[0]}, please replace the temporary password before continuing.</p>
        <PasswordForm submitLabel="Save and continue" onDone={() => qc.invalidateQueries({ queryKey: keys.me })} />
      </div>
    </div>
  );
}
