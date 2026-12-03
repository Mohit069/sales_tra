import type { DisplayStatus, DocStatus, DocType } from './types';

/** Adds the time-based states (Expired / Overdue) to the stored status. */
export function displayStatus(
  type: DocType,
  status: DocStatus,
  dates: { validUntil?: string | null; dueDate?: string | null },
  today: string,
): DisplayStatus {
  if (type === 'proforma') {
    if ((status === 'draft' || status === 'sent' || status === 'viewed') && dates.validUntil && dates.validUntil < today) return 'expired';
    return status;
  }
  if ((status === 'issued' || status === 'partially_paid') && dates.dueDate && dates.dueDate < today) return 'overdue';
  return status;
}

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  viewed: 'Viewed',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
  converted: 'Converted',
  issued: 'Issued',
  partially_paid: 'Partially Paid',
  paid: 'Paid',
  overdue: 'Overdue',
  cancelled: 'Cancelled',
};

/** Tone names map to badge colours in the UI. */
export const STATUS_TONE: Record<DisplayStatus, 'neutral' | 'info' | 'violet' | 'success' | 'danger' | 'warning' | 'accent' | 'muted'> = {
  draft: 'neutral',
  sent: 'info',
  viewed: 'violet',
  approved: 'success',
  rejected: 'danger',
  expired: 'warning',
  converted: 'accent',
  issued: 'info',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'danger',
  cancelled: 'muted',
};

export const PROFORMA_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'sent', label: 'Sent' },
  { key: 'viewed', label: 'Viewed' },
  { key: 'approved', label: 'Approved' },
  { key: 'converted', label: 'Converted' },
  { key: 'expired', label: 'Expired' },
  { key: 'rejected', label: 'Rejected' },
];

export const INVOICE_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'partially_paid', label: 'Partially Paid' },
  { key: 'paid', label: 'Paid' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'cancelled', label: 'Cancelled' },
];

export const PAYMENT_METHODS = ['Bank Transfer (NEFT/RTGS/IMPS)', 'UPI', 'Cheque', 'Cash', 'Card', 'Demand Draft', 'Other'];
