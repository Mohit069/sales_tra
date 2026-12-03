import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3, ChevronRight, FilePlus2, FileText, Gem, Inbox, KeyRound, LayoutDashboard, LogOut, Menu as MenuIcon, Package, ReceiptText,
  Search, Settings as SettingsIcon, Users, X,
} from 'lucide-react';
import { api, upl } from '../lib/api';
import { useDebounced, useMe } from '../lib/hooks';
import { selection } from '../lib/store';
import { cn, Kbd, Menu, MenuItem, PageLoader, StatusBadge } from './ui';
import { ChangePasswordModal, ForcedPasswordChange } from '../pages/Account';
import { formatMoney, formatDate } from '@shared/format';
import type { DocSummary, User } from '@shared/types';

const NAV = [
  { to: '/staff', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/enquiries', label: 'Client requests', icon: Inbox },
  { to: '/catalogue', label: 'Product Catalogue', icon: Gem },
  { to: '/documents/new', label: 'New Proforma Invoice', icon: FilePlus2, cta: true },
  { to: '/proformas', label: 'Proforma Invoices', icon: FileText },
  { to: '/invoices', label: 'Final Invoices', icon: ReceiptText },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
];
const ADMIN_NAV = [
  { to: '/admin/products', label: 'Manage Products', icon: Package },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

function NavItems({ user, onNavigate }: { user: User; onNavigate?: () => void }) {
  const picked = selection.useStore();
  const { data: enq } = useQuery({ queryKey: ['enquiries-count'], queryFn: () => api.get<{ new: number }>('/api/enquiries/count'), refetchInterval: 60_000 });
  const item = (n: (typeof NAV)[number] | (typeof ADMIN_NAV)[number]) => {
    const Icon = n.icon;
    if ('cta' in n && n.cta) {
      return (
        <Link key={n.to} to={n.to} onClick={onNavigate}
          className="my-2 flex h-10 items-center gap-3 rounded-md bg-ink px-3.5 text-[13.5px] font-medium text-white shadow-soft transition-colors hover:bg-ink-2">
          <Icon className="size-[18px] text-accent-light" strokeWidth={1.6} />
          {n.label}
        </Link>
      );
    }
    return (
      <NavLink key={n.to} to={n.to} end={'end' in n ? n.end : false} onClick={onNavigate}
        className={({ isActive }) => cn(
          'group relative flex h-10 items-center gap-3 rounded-md px-3.5 text-[13.5px] transition-colors',
          isActive ? 'bg-white font-medium text-ink shadow-soft' : 'text-ink-2 hover:bg-white/60 hover:text-ink',
        )}>
        {({ isActive }) => (
          <>
            {isActive ? <span className="absolute inset-y-2 left-0 w-[2px] rounded-md bg-accent" /> : null}
            <Icon className={cn('size-[18px]', isActive ? 'text-accent-dark' : 'text-muted group-hover:text-ink-2')} strokeWidth={1.6} />
            <span className="flex-1">{n.label}</span>
            {n.to === '/catalogue' && picked.length ? <span className="num rounded-md bg-accent px-1.5 text-[11px] font-medium text-white">{picked.length}</span> : null}
            {n.to === '/enquiries' && enq?.new ? <span className="num rounded-md bg-accent px-1.5 text-[11px] font-medium text-white">{enq.new} new</span> : null}
          </>
        )}
      </NavLink>
    );
  };
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV.map(item)}
      {user.role === 'admin' ? (
        <>
          <div className="eyebrow mb-1 mt-6 px-3.5 text-faint">Administration</div>
          {ADMIN_NAV.map(item)}
        </>
      ) : null}
    </nav>
  );
}

function UserMenu({ user }: { user: User }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [pw, setPw] = useState(false);
  const initials = user.name.split(/\s+/).map((s) => s[0]).slice(0, 2).join('').toUpperCase();
  return (
    <>
      <Menu trigger={(_open, toggle) => (
        <button onClick={toggle} className="flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 transition-colors hover:bg-neutral-100" aria-label="Account menu">
          <span className="flex size-8 items-center justify-center rounded-md bg-accent-50 text-[12px] font-medium text-accent-dark ring-1 ring-accent-light">{initials}</span>
          <span className="hidden text-left leading-tight md:block">
            <span className="block text-[13px] font-medium text-ink">{user.name}</span>
            <span className="block text-[11px] capitalize text-muted">{user.role === 'admin' ? 'Administrator' : 'Sales'}</span>
          </span>
        </button>
      )}>
        {(close) => (
          <>
            <div className="border-b border-line px-3.5 pb-2.5 pt-1.5">
              <div className="text-[13px] font-medium">{user.name}</div>
              <div className="truncate text-[12px] text-muted">{user.email}</div>
            </div>
            <MenuItem icon={<KeyRound />} onClick={() => { close(); setPw(true); }}>Change password</MenuItem>
            <MenuItem icon={<LogOut />} onClick={async () => {
              close();
              await api.post('/api/auth/logout');
              qc.clear();
              nav('/login');
            }}>Sign out</MenuItem>
          </>
        )}
      </Menu>
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </>
  );
}

/* ---------------------------------------------------------------- global search */

interface SearchResult {
  documents: DocSummary[];
  clients: { id: number; name: string; contactPerson: string | null; phone: string | null; clientType: string | null; state: string | null }[];
  products: { id: number; name: string; code: string | null; collection: string | null; thumb: string | null }[];
}

function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 180);
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(0);
  const { data, isFetching } = useQuery({
    queryKey: ['search', dq],
    queryFn: () => api.get<SearchResult>(`/api/search?q=${encodeURIComponent(dq)}`),
    enabled: open && dq.length >= 2,
    staleTime: 10_000,
  });
  const items = useMemo(() => {
    if (!data) return [] as { key: string; go: string; node: ReactNode; group: string }[];
    return [
      ...data.documents.map((d) => ({
        key: `d${d.id}`, group: 'Invoices', go: `/documents/${d.id}`,
        node: (
          <div className="flex w-full items-center gap-3">
            <FileText className="size-4 shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-medium">{d.number || (d.type === 'invoice' ? 'Draft invoice' : 'Draft')} · {d.clientName}</div>
              <div className="truncate text-[12px] text-muted">{d.type === 'proforma' ? 'Proforma' : 'Final invoice'} · {formatDate(d.issueDate)}{d.reference ? ` · ${d.reference}` : ''}</div>
            </div>
            <span className="num shrink-0 text-[12.5px]">{formatMoney(d.grandTotal, d.currency)}</span>
            <StatusBadge status={d.displayStatus} />
          </div>
        ),
      })),
      ...data.clients.map((c) => ({
        key: `c${c.id}`, group: 'Clients', go: `/clients/${c.id}`,
        node: (
          <div className="flex items-center gap-3">
            <Users className="size-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-medium">{c.name}</div>
              <div className="truncate text-[12px] text-muted">{[c.contactPerson, c.phone, c.clientType, c.state].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        ),
      })),
      ...data.products.map((p) => ({
        key: `p${p.id}`, group: 'Products', go: `/catalogue?product=${p.id}`,
        node: (
          <div className="flex items-center gap-3">
            {p.thumb ? <img src={upl(p.thumb)} alt="" className="h-7 w-12 shrink-0 rounded-md object-cover" /> : <Gem className="size-4 text-muted" />}
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-medium">{p.name}</div>
              <div className="truncate text-[12px] text-muted">{[p.code ? `No. ${p.code}` : null, p.collection].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        ),
      })),
    ];
  }, [data]);

  useEffect(() => { if (open) { setQ(''); setTimeout(() => input.current?.focus(), 10); } }, [open]);
  useEffect(() => setActive(0), [dq]);
  if (!open) return null;
  const go = (to: string) => { onClose(); nav(to); };
  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="animate-fade absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="animate-rise relative w-full max-w-2xl overflow-hidden rounded-md bg-white shadow-lift">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-5 text-muted" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invoice no., client, phone, product, colour code, project…"
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter' && items[active]) go(items[active].go);
            }} />
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Close search"><X className="size-5" /></button>
        </div>
        <div className="scroll-thin max-h-[60vh] overflow-y-auto p-2">
          {dq.length < 2 ? <p className="px-3 py-8 text-center text-[13px] text-muted">Type at least two characters</p>
            : !items.length ? <p className="px-3 py-8 text-center text-[13px] text-muted">{isFetching ? 'Searching…' : `Nothing found for “${dq}”`}</p>
            : items.map((it, i) => {
              const header = it.group !== lastGroup ? (lastGroup = it.group) : null;
              return (
                <div key={it.key}>
                  {header ? <div className="eyebrow px-3 pb-1 pt-3 text-faint">{header}</div> : null}
                  <button onMouseEnter={() => setActive(i)} onClick={() => go(it.go)}
                    className={cn('flex w-full rounded-md px-3 py-2.5 text-left', i === active ? 'bg-neutral-100' : 'hover:bg-neutral-50')}>
                    {it.node}
                  </button>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- layout */

export function AppLayout() {
  const { data: user, isLoading } = useMe();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const qc = useQueryClient();

  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); }
    };
    const onUnauth = () => qc.setQueryData(['me'], null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('artizia:unauthorized', onUnauth);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('artizia:unauthorized', onUnauth); };
  }, [qc]);

  if (isLoading) return <PageLoader label="Opening Artizia…" />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (user.mustChangePassword) return <ForcedPasswordChange user={user} />;

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link to="/staff" className="mb-8 block px-3.5 pt-1">
        <img src="/brand/logo-full-dark.png" alt="Artizia — Quartz Masterpieces" className="h-auto w-[150px]" />
        <div className="mt-2 text-[10.5px] uppercase tracking-[0.22em] text-faint">Sales Studio</div>
      </Link>
      <NavItems user={user} onNavigate={() => setDrawer(false)} />
      <div className="mt-auto px-3.5 pt-6 text-[11px] leading-relaxed text-faint">
        Engineered quartz · Jaipur
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-[256px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[256px] border-r border-line bg-white px-3 py-6 lg:block">{sidebar}</aside>
      {drawer ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-ink/40" onClick={() => setDrawer(false)} />
          <aside className="animate-rise absolute inset-y-0 left-0 w-[280px] overflow-y-auto bg-white px-3 py-6 shadow-lift">{sidebar}</aside>
        </div>
      ) : null}

      <header className="no-print sticky top-0 z-20 border-b border-line bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <button className="-ml-1 rounded-md p-2 text-ink-2 hover:bg-neutral-100 lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><MenuIcon className="size-5" /></button>
          <Link to="/staff" className="shrink-0 lg:hidden"><img src="/brand/logo-full-dark.png" alt="Artizia" className="h-7 w-auto max-w-none" /></Link>
          <button onClick={() => setSearch(true)} aria-label="Search"
            className="ml-auto flex h-10 items-center gap-2.5 rounded-md border border-line bg-white px-3 text-left text-[13.5px] text-faint transition-colors hover:border-line-strong sm:w-full sm:max-w-md sm:px-3.5 md:ml-0">
            <Search className="size-4 text-muted" />
            <span className="hidden flex-1 truncate sm:block">Search invoices, clients, products…</span>
            <span className="hidden sm:inline"><Kbd>Ctrl K</Kbd></span>
          </button>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Link to="/documents/new" className="hidden h-9 items-center gap-2 whitespace-nowrap rounded-md bg-ink px-3.5 text-[13px] font-medium text-white hover:bg-ink-2 sm:flex lg:hidden">
              <FilePlus2 className="size-4 text-accent-light" /> New PI
            </Link>
            <UserMenu user={user} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <Outlet />
      </main>
      <GlobalSearch open={search} onClose={() => setSearch(false)} />
    </div>
  );
}

export function Breadcrumb({ items }: { items: { label: ReactNode; to?: string }[] }) {
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1 text-[12.5px] text-muted" aria-label="Breadcrumb">
      {items.map((it, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 ? <ChevronRight className="size-3.5 text-faint" /> : null}
          {it.to ? <Link to={it.to} className="hover:text-ink">{it.label}</Link> : <span className="text-ink-2">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}
