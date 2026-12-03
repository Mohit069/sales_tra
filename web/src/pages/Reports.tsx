import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useTitle } from '../lib/hooks';
import { HBars, MonthlyColumns, monthLabel, SERIES } from '../components/charts';
import { Button, EmptyState, Input, PageHeader, PageLoader, Segmented, Select, StatusBadge } from '../components/ui';
import { financialYear, formatDate, formatMoney, formatMoneyShort, formatNumber, todayISO } from '@shared/format';
import { unitLabel } from '@shared/units';

type Row = Record<string, any>;
const REPORTS = [
  { key: 'monthly', label: 'Monthly' },
  { key: 'products-quoted', label: 'Products quoted' },
  { key: 'products-ordered', label: 'Products ordered' },
  { key: 'client-sales', label: 'Client-wise sales' },
  { key: 'pending', label: 'Pending PIs' },
  { key: 'converted', label: 'Converted PIs' },
  { key: 'outstanding', label: 'Outstanding' },
  { key: 'salespeople', label: 'Salespeople' },
] as const;
type ReportKey = (typeof REPORTS)[number]['key'];

function presets() {
  const t = todayISO();
  const fy = financialYear(t).startYear;
  const [y, m] = t.split('-').map(Number);
  const lastMonth = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const lastMonthEnd = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  return {
    fy: { label: `This FY (${financialYear(t).short})`, from: `${fy}-04-01`, to: `${fy + 1}-03-31` },
    lastfy: { label: `Last FY (${String(fy - 1).slice(2)}-${String(fy).slice(2)})`, from: `${fy - 1}-04-01`, to: `${fy}-03-31` },
    month: { label: 'This month', from: `${t.slice(0, 7)}-01`, to: t },
    lastmonth: { label: 'Last month', from: `${lastMonth}-01`, to: lastMonthEnd },
    all: { label: 'All time', from: '', to: '' },
  };
}

const money = (v: number) => formatMoney(v ?? 0, 'INR', { decimals: 0 });

export function ReportsPage() {
  useTitle('Reports');
  const P = useMemo(presets, []);
  const [preset, setPreset] = useState<keyof typeof P | 'custom'>('fy');
  const [from, setFrom] = useState(P.fy.from);
  const [to, setTo] = useState(P.fy.to);
  const [report, setReport] = useState<ReportKey>('monthly');
  const { data, isLoading } = useQuery({ queryKey: ['report', report, from, to], queryFn: () => api.get<Row[]>(`/api/reports/${report}${qs({ from, to })}`) });
  const choose = (k: keyof typeof P | 'custom') => {
    setPreset(k);
    if (k !== 'custom') { setFrom(P[k].from); setTo(P[k].to); }
  };

  return (
    <div>
      <PageHeader eyebrow="Insights" title="Reports" subtitle="Quotation and sales figures for any period. Every report downloads as a CSV file that opens in Excel."
        actions={<a href={`/api/reports/${report}.csv${qs({ from, to })}`}><Button icon={<Download className="size-4" />}>Download CSV</Button></a>} />
      <div className="card mb-5 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <Select value={preset} onChange={(e) => choose(e.target.value as keyof typeof P)} className="lg:w-56" aria-label="Period">
          {Object.entries(P).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          <option value="custom">Custom range</option>
        </Select>
        <div className="flex items-center gap-2">
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset('custom'); }} aria-label="From" className="lg:w-40" />
          <span className="text-muted">to</span>
          <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset('custom'); }} aria-label="To" className="lg:w-40" />
        </div>
        <span className="text-[12.5px] text-muted lg:ml-auto">{from || to ? `${from ? formatDate(from) : 'Start'} – ${to ? formatDate(to) : 'today'}` : 'All documents'} · by document date</span>
      </div>
      <Segmented className="mb-5" value={report} onChange={setReport} options={REPORTS.map((r) => ({ value: r.key, label: r.label }))} />
      {isLoading || !data ? <PageLoader /> : !data.length ? <div className="card"><EmptyState title="No data for this period">Try a wider date range.</EmptyState></div> : <ReportView report={report} rows={data} />}
    </div>
  );
}

function Table({ rows, cols }: { rows: Row[]; cols: { key: string; label: string; right?: boolean; render?: (r: Row) => React.ReactNode }[] }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[640px] text-[13.5px]">
        <thead>
          <tr className="border-b border-line bg-neutral-50 text-left text-[11px] uppercase tracking-[0.12em] text-muted">
            {cols.map((c) => <th key={c.key} className={`px-4 py-3 font-medium ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-neutral-50">
              {cols.map((c) => <td key={c.key} className={`px-4 py-2.5 ${c.right ? 'num text-right' : ''}`}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Total = ({ items }: { items: { label: string; value: string }[] }) => (
  <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
    {items.map((i) => <div key={i.label} className="card p-4"><div className="text-[12px] text-muted">{i.label}</div><div className="num mt-1 text-[22px] font-semibold">{i.value}</div></div>)}
  </div>
);

function ReportView({ report, rows }: { report: ReportKey; rows: Row[] }) {
  const sum = (k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  switch (report) {
    case 'monthly':
      return (
        <>
          <Total items={[{ label: 'Quoted', value: formatMoneyShort(sum('quoted')) }, { label: 'Invoiced', value: formatMoneyShort(sum('invoiced')) }, { label: 'Received', value: formatMoneyShort(sum('received')) }, { label: 'PIs converted', value: String(sum('converted')) }]} />
          <div className="card mb-4 p-5"><MonthlyColumns data={[...rows].reverse().map((r) => ({ month: r.month, quoted: r.quoted, invoiced: r.invoiced }))} /></div>
          <Table rows={rows} cols={[
            { key: 'month', label: 'Month', render: (r) => monthLabel(r.month, true) },
            { key: 'proformas', label: 'Proformas', right: true },
            { key: 'quoted', label: 'Quotation value', right: true, render: (r) => money(r.quoted) },
            { key: 'converted', label: 'Converted', right: true },
            { key: 'invoices', label: 'Invoices', right: true },
            { key: 'invoiced', label: 'Invoiced value', right: true, render: (r) => money(r.invoiced) },
            { key: 'received', label: 'Received', right: true, render: (r) => money(r.received) },
          ]} />
        </>
      );
    case 'products-quoted':
    case 'products-ordered':
      return (
        <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
          <div className="card p-5">
            <h3 className="mb-1 text-[14px] font-medium">{report === 'products-quoted' ? 'Most frequently quoted' : 'Most frequently ordered'}</h3>
            <p className="mb-4 text-[12px] text-muted">Number of {report === 'products-quoted' ? 'proformas' : 'invoices'} including the surface</p>
            <HBars color={report === 'products-quoted' ? SERIES.quoted : SERIES.invoiced} rows={rows.map((r, i) => ({ key: i, label: `${r.product}${r.code ? ` · ${r.code}` : ''}`, value: r.documents, sub: `${formatNumber(r.quantity, 2)} ${unitLabel(r.unit)} · ${money(r.value)}` }))} format={(v) => `${v}`} />
          </div>
          <Table rows={rows} cols={[
            { key: 'product', label: 'Product', render: (r) => <div><div className="font-medium">{r.product}</div><div className="text-[11.5px] text-muted">{[r.code, r.collection].filter(Boolean).join(' · ')}</div></div> },
            { key: 'documents', label: 'Docs', right: true },
            { key: 'clients', label: 'Clients', right: true },
            { key: 'quantity', label: 'Quantity', right: true, render: (r) => `${formatNumber(r.quantity, 2)} ${unitLabel(r.unit)}` },
            { key: 'avg_rate', label: 'Avg rate', right: true, render: (r) => (r.avg_rate ? formatMoney(r.avg_rate) : '—') },
            { key: 'value', label: 'Value', right: true, render: (r) => money(r.value) },
          ]} />
        </div>
      );
    case 'client-sales':
      return (
        <>
          <Total items={[{ label: 'Clients', value: String(rows.length) }, { label: 'Quoted', value: formatMoneyShort(sum('quoted')) }, { label: 'Invoiced', value: formatMoneyShort(sum('invoiced')) }, { label: 'Outstanding', value: formatMoneyShort(sum('outstanding')) }]} />
          <Table rows={rows} cols={[
            { key: 'client', label: 'Client', render: (r) => <div><div className="font-medium">{r.client}</div><div className="text-[11.5px] text-muted">{r.type || ''}</div></div> },
            { key: 'proformas', label: 'PIs', right: true },
            { key: 'quoted', label: 'Quoted', right: true, render: (r) => money(r.quoted) },
            { key: 'invoices', label: 'Invoices', right: true },
            { key: 'invoiced', label: 'Invoiced', right: true, render: (r) => money(r.invoiced) },
            { key: 'received', label: 'Received', right: true, render: (r) => money(r.received) },
            { key: 'outstanding', label: 'Outstanding', right: true, render: (r) => (r.outstanding > 0 ? <b>{money(r.outstanding)}</b> : '—') },
          ]} />
        </>
      );
    case 'pending':
      return (
        <>
          <Total items={[{ label: 'Pending PIs', value: String(rows.length) }, { label: 'Pending value', value: formatMoneyShort(sum('value')) }, { label: 'Approved, not converted', value: String(rows.filter((r) => r.status === 'approved').length) }, { label: 'Expired', value: String(rows.filter((r) => r.status === 'expired').length) }]} />
          <Table rows={rows} cols={[
            { key: 'number', label: 'PI no.' },
            { key: 'client', label: 'Client', render: (r) => <div><div>{r.client}</div><div className="text-[11.5px] text-muted">{r.reference || ''}</div></div> },
            { key: 'issue_date', label: 'Date', render: (r) => formatDate(r.issue_date) },
            { key: 'valid_until', label: 'Valid until', render: (r) => formatDate(r.valid_until) || '—' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'salesperson', label: 'Salesperson' },
            { key: 'value', label: 'Value', right: true, render: (r) => money(r.value) },
          ]} />
        </>
      );
    case 'converted':
      return (
        <>
          <Total items={[{ label: 'Converted PIs', value: String(rows.length) }, { label: 'PI value', value: formatMoneyShort(sum('proforma_value')) }, { label: 'Invoiced value', value: formatMoneyShort(sum('invoice_value')) }, { label: 'Invoices issued', value: String(rows.filter((r) => r.invoice).length) }]} />
          <Table rows={rows} cols={[
            { key: 'proforma', label: 'Proforma' },
            { key: 'client', label: 'Client' },
            { key: 'proforma_date', label: 'PI date', render: (r) => formatDate(r.proforma_date) },
            { key: 'converted_on', label: 'Converted', render: (r) => formatDate(r.converted_on) },
            { key: 'invoice', label: 'Invoice', render: (r) => r.invoice || <span className="text-muted">draft</span> },
            { key: 'proforma_value', label: 'PI value', right: true, render: (r) => money(r.proforma_value) },
            { key: 'invoice_value', label: 'Invoice value', right: true, render: (r) => (r.invoice_value ? money(r.invoice_value) : '—') },
          ]} />
        </>
      );
    case 'outstanding':
      return (
        <>
          <Total items={[{ label: 'Unpaid invoices', value: String(rows.length) }, { label: 'Outstanding', value: formatMoneyShort(sum('balance')) }, { label: 'Overdue invoices', value: String(rows.filter((r) => r.days_overdue > 0).length) }, { label: 'Overdue amount', value: formatMoneyShort(rows.filter((r) => r.days_overdue > 0).reduce((a, r) => a + r.balance, 0)) }]} />
          <Table rows={rows} cols={[
            { key: 'number', label: 'Invoice' },
            { key: 'client', label: 'Client', render: (r) => <div><div>{r.client}</div><div className="text-[11.5px] text-muted">{r.phone || ''}</div></div> },
            { key: 'issue_date', label: 'Date', render: (r) => formatDate(r.issue_date) },
            { key: 'due_date', label: 'Due', render: (r) => formatDate(r.due_date) || '—' },
            { key: 'total', label: 'Total', right: true, render: (r) => money(r.total) },
            { key: 'received', label: 'Received', right: true, render: (r) => money(r.received) },
            { key: 'balance', label: 'Balance', right: true, render: (r) => <b>{money(r.balance)}</b> },
            { key: 'days_overdue', label: 'Overdue', right: true, render: (r) => (r.days_overdue > 0 ? <span className="text-red-700">{r.days_overdue} days</span> : '—') },
          ]} />
        </>
      );
    case 'salespeople':
      return (
        <Table rows={rows} cols={[
          { key: 'salesperson', label: 'Salesperson', render: (r) => <span className="font-medium">{r.salesperson}</span> },
          { key: 'proformas', label: 'PIs', right: true },
          { key: 'quoted', label: 'Quoted', right: true, render: (r) => money(r.quoted) },
          { key: 'won', label: 'Won', right: true },
          { key: 'win_rate', label: 'Win rate', right: true, render: (r) => (r.win_rate !== null ? `${r.win_rate}%` : '—') },
          { key: 'invoices', label: 'Invoices', right: true },
          { key: 'invoiced', label: 'Invoiced', right: true, render: (r) => money(r.invoiced) },
        ]} />
      );
  }
}
