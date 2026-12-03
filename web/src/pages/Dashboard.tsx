import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, BadgeCheck, Clock3, FilePlus2, FileText, Gem, Inbox, IndianRupee, ReceiptText, Wallet } from 'lucide-react';
import { api, upl } from '../lib/api';
import { useMe, useTitle } from '../lib/hooks';
import { MonthlyColumns, StatTile } from '../components/charts';
import { Button, EmptyState, ErrorState, PageLoader, Segmented, StatusBadge } from '../components/ui';
import { addDaysISO, formatDate, formatDateTime, formatMoney, formatMoneyShort, todayISO } from '@shared/format';
import type { DocSummary } from '@shared/types';

interface DashboardData {
  period: string;
  kpis: {
    proformas: number; quotationValue: number; confirmed: number; confirmedValue: number; invoices: number; invoicedValue: number;
    pending: number; pendingValue: number; awaitingConversion: number; awaitingConversionValue: number;
    outstanding: number; outstandingCount: number; overdue: number; overdueCount: number; drafts: number; newEnquiries: number;
  };
  recent: DocSummary[];
  recentClients: { id: number; name: string; clientType: string | null; phone: string | null; lastAt: string | null; docs: number }[];
  topProducts: { id: number; name: string; code: string | null; collection: string | null; thumb: string | null; times: number; clients: number }[];
  monthly: { month: string; quoted: number; invoiced: number }[];
}

function lastSixMonths(rows: DashboardData['monthly']) {
  const out: DashboardData['monthly'] = [];
  const today = todayISO();
  const [y, m] = today.split('-').map(Number);
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    out.push(rows.find((r) => r.month === key) || { month: key, quoted: 0, invoiced: 0 });
  }
  return out;
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export function DashboardPage() {
  useTitle('Dashboard');
  const { data: me } = useMe();
  const [period, setPeriod] = useState<'month' | 'fy' | 'all'>('fy');
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['dashboard', period], queryFn: () => api.get<DashboardData>(`/api/dashboard?period=${period}`) });
  const periodLabel = { month: 'this month', fy: 'this financial year', all: 'all time' }[period];

  return (
    <div>
      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="eyebrow mb-2">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 className="display text-[26px] sm:text-[30px]">{greeting()}, {me?.name.split(' ')[0]}</h1>
          <p className="mt-1 text-[14px] text-muted">Here’s how quotations and invoices are moving.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={period} onChange={setPeriod} options={[{ value: 'month', label: 'This month' }, { value: 'fy', label: 'This FY' }, { value: 'all', label: 'All time' }]} />
          <Link to="/catalogue"><Button icon={<Gem className="size-4" />}>Catalogue</Button></Link>
          <Link to="/documents/new"><Button variant="primary" icon={<FilePlus2 className="size-4 text-accent-light" />}>New Proforma</Button></Link>
        </div>
      </div>

      {isLoading ? <PageLoader /> : error || !data ? <ErrorState error={error} onRetry={() => refetch()} /> : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
            <StatTile label="Proforma invoices" value={data.kpis.proformas} sub={`${periodLabel}${data.kpis.drafts ? ` · ${data.kpis.drafts} draft${data.kpis.drafts === 1 ? '' : 's'}` : ''}`} icon={<FileText className="size-4" />} to="/proformas" />
            <StatTile label="Quotation value" value={formatMoneyShort(data.kpis.quotationValue)} sub={`quoted ${periodLabel}`} icon={<IndianRupee className="size-4" />} to="/reports" />
            <StatTile label="Confirmed orders" value={data.kpis.confirmed} sub={`${formatMoneyShort(data.kpis.confirmedValue)} approved or converted`} icon={<BadgeCheck className="size-4" />} to="/proformas?status=approved" />
            <StatTile label="Pending approvals" value={data.kpis.pending} sub={`${formatMoneyShort(data.kpis.pendingValue)} awaiting the client`} icon={<Clock3 className="size-4" />} to="/proformas?status=sent" />
            <StatTile label="Final invoices" value={data.kpis.invoices} sub={`${formatMoneyShort(data.kpis.invoicedValue)} invoiced ${periodLabel}`} icon={<ReceiptText className="size-4" />} to="/invoices" />
            <StatTile label="Outstanding" value={formatMoneyShort(data.kpis.outstanding)} tone={data.kpis.overdueCount ? 'danger' : undefined}
              sub={data.kpis.overdueCount ? `${data.kpis.overdueCount} overdue · ${formatMoneyShort(data.kpis.overdue)}` : `${data.kpis.outstandingCount} unpaid invoice${data.kpis.outstandingCount === 1 ? '' : 's'}`}
              icon={data.kpis.overdueCount ? <AlertCircle className="size-4" /> : <Wallet className="size-4" />} to="/invoices?status=unpaid" />
          </div>

          {data.kpis.newEnquiries ? (
            <Link to="/enquiries" className="flex items-center gap-4 rounded-md border border-line bg-white px-5 py-4 transition-colors hover:border-accent">
              <Inbox className="size-6 shrink-0 text-accent-dark" strokeWidth={1.6} />
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-medium">{data.kpis.newEnquiries} new request{data.kpis.newEnquiries === 1 ? '' : 's'} from your client page</div>
                <div className="text-[12.5px] text-muted">Clients chose surfaces and left their details — call them or create a Proforma in one click.</div>
              </div>
              <ArrowRight className="size-5 text-accent-dark" />
            </Link>
          ) : null}

          {data.kpis.awaitingConversion ? (
            <Link to="/proformas?status=approved" className="flex items-center gap-4 rounded-md border border-accent-light bg-accent-50 px-5 py-4 transition-colors hover:border-accent">
              <BadgeCheck className="size-6 shrink-0 text-accent-dark" strokeWidth={1.6} />
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-medium">{data.kpis.awaitingConversion} approved Proforma Invoice{data.kpis.awaitingConversion === 1 ? '' : 's'} ready to convert</div>
                <div className="text-[12.5px] text-muted">{formatMoney(data.kpis.awaitingConversionValue)} — one click turns each into a Final Invoice.</div>
              </div>
              <ArrowRight className="size-5 text-accent-dark" />
            </Link>
          ) : null}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <section className="card p-5 sm:p-6">
              <h2 className="text-[15px] font-medium">Quoted vs invoiced</h2>
              <p className="mb-4 text-[12.5px] text-muted">Last six months, by document date</p>
              <MonthlyColumns data={lastSixMonths(data.monthly)} />
            </section>
            <section className="card p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div><h2 className="text-[15px] font-medium">Most quoted surfaces</h2><p className="text-[12.5px] text-muted">{periodLabel}</p></div>
                <Link to="/reports" className="text-[12.5px] text-accent-dark hover:text-ink">Report →</Link>
              </div>
              {!data.topProducts.length ? <p className="py-8 text-center text-[13px] text-muted">No quotations yet {periodLabel}.</p> : (
                <ul className="flex flex-col gap-3">
                  {data.topProducts.slice(0, 6).map((p, i) => (
                    <li key={p.id}>
                      <Link to={`/catalogue?product=${p.id}`} className="flex items-center gap-3 rounded-md p-1 hover:bg-neutral-50">
                        <span className="num w-4 text-[12px] text-faint">{i + 1}</span>
                        {p.thumb ? <img src={upl(p.thumb)} alt="" className="h-10 w-16 rounded-md object-cover" /> : <div className="h-10 w-16 rounded-md bg-neutral-100" />}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-medium">{p.name}</div>
                          <div className="truncate text-[12px] text-muted">{[p.collection, p.code ? `No. ${p.code}` : null].filter(Boolean).join(' · ')}</div>
                        </div>
                        <div className="text-right text-[12px] text-muted"><span className="num text-[14px] font-medium text-ink">{p.times}</span> quote{p.times === 1 ? '' : 's'}<br />{p.clients} client{p.clients === 1 ? '' : 's'}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <section className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-6">
                <h2 className="text-[15px] font-medium">Recent documents</h2>
                <div className="flex gap-3 text-[12.5px]"><Link to="/proformas" className="text-accent-dark hover:text-ink">Proformas</Link><Link to="/invoices" className="text-accent-dark hover:text-ink">Invoices</Link></div>
              </div>
              {!data.recent.length ? (
                <EmptyState icon={<FileText className="size-5" />} title="No documents yet" action={<Link to="/documents/new"><Button variant="primary">Create a Proforma Invoice</Button></Link>}>
                  Pick a client and a few surfaces — the proforma is ready in minutes.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {data.recent.map((d) => (
                    <li key={d.id}>
                      <Link to={`/documents/${d.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-neutral-50 sm:px-6">
                        <span className={`flex size-9 shrink-0 items-center justify-center rounded-md ${d.type === 'proforma' ? 'bg-neutral-100 text-ink-2' : 'bg-accent-50 text-accent-dark'}`}>
                          {d.type === 'proforma' ? <FileText className="size-4" /> : <ReceiptText className="size-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-medium">{d.number || 'Draft'} · {d.clientName}</div>
                          <div className="truncate text-[12px] text-muted">{formatDate(d.issueDate)}{d.reference ? ` · ${d.reference}` : ''}{d.salesperson ? ` · ${d.salesperson}` : ''}</div>
                        </div>
                        <span className="num hidden text-[14px] sm:block">{formatMoney(d.grandTotal, d.currency)}</span>
                        <StatusBadge status={d.displayStatus} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-6">
                <h2 className="text-[15px] font-medium">Recent clients</h2>
                <Link to="/clients" className="text-[12.5px] text-accent-dark hover:text-ink">All clients</Link>
              </div>
              {!data.recentClients.length ? <p className="px-6 py-10 text-center text-[13px] text-muted">No clients yet.</p> : (
                <ul className="divide-y divide-line">
                  {data.recentClients.map((c) => (
                    <li key={c.id}>
                      <Link to={`/clients/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-neutral-50 sm:px-6">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-[12px] font-medium text-accent-dark">{c.name.slice(0, 2).toUpperCase()}</span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-medium">{c.name}</div>
                          <div className="truncate text-[12px] text-muted">{[c.clientType, `${c.docs} document${c.docs === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</div>
                        </div>
                        <span className="text-[11.5px] text-faint">{c.lastAt ? formatDateTime(c.lastAt).split(',')[0] : ''}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

