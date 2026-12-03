import { useEffect, useState } from 'react';
import { buildPdf, saveBlob } from '../lib/pdf';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Mail, MessageCircle, Phone } from 'lucide-react';
import { api, upl } from '../lib/api';
import { DocumentPaper } from '../components/doc/DocumentPaper';
import { Button, PageLoader } from '../components/ui';
import { documentNumber, documentTitle } from '@shared/render';
import { formatDate, formatMoney } from '@shared/format';
import type { RenderModel } from '@shared/types';

/** What a client sees when opening a share link — never internal notes, costs or activity. */
export function PublicDocumentPage() {
  const { token } = useParams();
  const { data, error, isLoading } = useQuery({
    queryKey: ['public', token],
    queryFn: () => api.get<RenderModel>(`/api/public/${token}`),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const [pdfBusy, setPdfBusy] = useState(false);
  useEffect(() => {
    if (data) document.title = `${documentTitle(data)} ${documentNumber(data)} · ${data.company.displayName}`;
  }, [data]);

  if (isLoading) return <PageLoader label="Opening your document…" />;
  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <img src="/brand/logo-full-dark.png" alt="Artizia" className="mb-10 w-[170px]" />
        <h1 className="display text-[24px]">This link isn’t available</h1>
        <p className="mt-2 max-w-md text-[14px] text-muted">{(error as Error)?.message || 'The link may have expired or been replaced.'}</p>
      </div>
    );
  }
  const c = data.company;
  const d = data.doc;
  const wa = (s: string) => s.replace(/\D/g, '');
  return (
    <div className="min-h-screen bg-white">
      <header className="no-print sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[960px] items-center gap-4 px-4 py-3">
          <img src={c.logo ? upl(c.logo) : '/brand/logo-full-dark.png'} alt={c.displayName} className="h-8 w-auto" />
          <div className="ml-auto flex items-center gap-2">
            <Button variant="primary" loading={pdfBusy} icon={!pdfBusy ? <Download className="size-4 text-accent-light" /> : undefined}
              onClick={async () => {
                setPdfBusy(true);
                try { const { blob, name } = await buildPdf(data); saveBlob(blob, name); } catch { window.print(); } finally { setPdfBusy(false); }
              }}>Download PDF</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[960px] px-3 py-6 sm:px-4 sm:py-10">
        <div className="no-print mb-6 px-1">
          <div className="eyebrow mb-1">{documentTitle(data)}</div>
          <h1 className="display text-[22px] sm:text-[26px]">{documentNumber(data)} · {formatMoney(d.totals.grandTotal, d.currency)}</h1>
          <p className="mt-1 text-[14px] text-muted">Prepared for {d.client.name}{d.reference ? ` · ${d.reference}` : ''} · {formatDate(d.issueDate)}{d.type === 'proforma' && d.validUntil ? ` · valid until ${formatDate(d.validUntil)}` : ''}</p>
        </div>
        <DocumentPaper m={data} />
        <div className="no-print mt-8 flex flex-col items-center gap-3 rounded-md bg-white p-6 text-center">
          <div className="display text-[17px]">Questions about this {d.type === 'proforma' ? 'quotation' : 'invoice'}?</div>
          <div className="flex flex-wrap justify-center gap-2">
            {c.phone ? <a href={`tel:${c.phone}`}><Button icon={<Phone className="size-4" />}>{c.phone}</Button></a> : null}
            {c.phone ? <a href={`https://wa.me/${wa(c.phone)}`} target="_blank" rel="noopener noreferrer"><Button icon={<MessageCircle className="size-4" />}>WhatsApp</Button></a> : null}
            {c.email ? <a href={`mailto:${c.email}?subject=${encodeURIComponent(`${documentTitle(data)} ${documentNumber(data)}`)}`}><Button icon={<Mail className="size-4" />}>{c.email}</Button></a> : null}
          </div>
          {c.website ? <a href={`https://${c.website.replace(/^https?:\/\//, '')}`} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent-dark hover:text-ink">{c.website}</a> : null}
        </div>
      </main>
    </div>
  );
}
