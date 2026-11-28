import type { CalcResult, DiscountType } from './calc';

export type Role = 'admin' | 'sales';
export type DocType = 'proforma' | 'invoice';
export type TaxMode = 'auto' | 'intra' | 'inter' | 'none';

export type ProformaStatus = 'draft' | 'sent' | 'viewed' | 'approved' | 'rejected' | 'converted';
export type InvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'cancelled';
export type DocStatus = ProformaStatus | InvoiceStatus;
/** Status as shown to people — adds the time-based states. */
export type DisplayStatus = DocStatus | 'expired' | 'overdue';

export type ImageRole = 'slab' | 'closeup' | 'application' | 'detail' | 'other';
export type Availability = 'available' | 'limited' | 'on_order' | 'out_of_stock' | 'discontinued';

export interface User {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  role: Role;
  active: boolean;
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface TaxRate { label: string; rate: number }
export interface UnitDef { key: string; label: string }

export interface Settings {
  company: {
    displayName: string;
    tagline: string;
    legalName: string;
    address: string;
    phone: string;
    whatsapp: string;
    email: string;
    website: string;
    gstin: string;
    pan: string;
    state: string;
    stateCode: string;
    country: string;
    logo: string | null;      // uploads path; null = bundled Artizia logo
    signature: string | null; // uploads path
    signatoryName: string;
    signatoryTitle: string;
    proformaTitle: string;
    invoiceTitle: string;
  };
  bank: {
    accountName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
    branch: string;
    upi: string;
    swift: string;
  };
  numbering: {
    proformaFormat: string;
    invoiceFormat: string;
    padding: number;
    reset: 'fy' | 'year' | 'never';
    fyStartMonth: number;
  };
  tax: {
    rates: TaxRate[];
    defaultRate: number;
    defaultHsn: string;
    roundOff: boolean;
  };
  defaults: {
    currency: string;
    unit: string;
    proformaValidityDays: number;
    invoiceDueDays: number;
    paymentTerms: string;
    deliveryTerms: string;
    proformaNotes: string;
    invoiceNotes: string;
    proformaTerms: string;
    invoiceTerms: string;
    showShowcase: boolean;
    showBank: boolean;
    shareLinkDays: number;
  };
  units: UnitDef[];
}

export interface ProductImage {
  id: number;
  role: ImageRole;
  original: string;
  large: string;
  thumb: string;
  swatch: string;
  print: string;
  width?: number | null;
  height?: number | null;
  sortOrder: number;
}

export interface Collection { id: number; name: string; description?: string | null; sortOrder: number; productCount?: number }

export interface Product {
  id: number;
  name: string;
  code: string | null;
  collectionId: number | null;
  collection: string | null;
  description: string | null;
  vein: string | null;
  grain: string | null;
  finishes: string[];
  thicknesses: string[];
  slabSize: string | null;
  colourFamily: string | null;
  applications: string[];
  hsnCode: string | null;
  defaultPrice: number | null;
  defaultUnit: string | null;
  availability: Availability;
  active: boolean;
  archived: boolean;
  visualizerUrl: string | null;
  view360Url: string | null;
  source: 'website' | 'manual';
  sourceSlug: string | null;
  syncEnabled: boolean;
  sortOrder: number;
  images: ProductImage[];
  updatedAt?: string;
}

export interface Client {
  id: number;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  shippingSame: boolean;
  gstin: string | null;
  state: string | null;
  stateCode: string | null;
  country: string;
  clientType: string | null;
  notes: string | null;
  archived?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/** Client details frozen into a document when it is saved. */
export interface ClientSnapshot {
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  gstin?: string | null;
  state?: string | null;
  stateCode?: string | null;
  country?: string | null;
}

export interface Charge { label: string; amount: number; taxRate: number | null }

export interface DocItem {
  id?: number;
  productId: number | null;
  isCustom: boolean;
  name: string;
  code: string | null;
  collection: string | null;
  imageId: number | null;
  imageThumb: string | null;
  imageSwatch: string | null;
  imagePrint: string | null;
  size: string | null;
  thickness: string | null;
  finish: string | null;
  hsnCode: string | null;
  quantity: number;
  unit: string;
  slabs: number | null;
  rate: number;
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
  note: string | null;
}

/** The editable part of a document (what the editor sends). */
export interface DocPayload {
  clientId: number | null;
  client: ClientSnapshot;
  issueDate: string;
  validUntil: string | null;
  dueDate: string | null;
  reference: string | null;
  placeOfSupply: string | null;
  placeOfSupplyCode: string | null;
  taxMode: TaxMode;
  currency: string;
  additionalDiscountType: DiscountType;
  additionalDiscountValue: number;
  charges: Charge[];
  advanceAmount: number;
  roundOff: boolean;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  notes: string | null;
  terms: string | null;
  internalNotes: string | null;
  showShowcase: boolean;
  showBank: boolean;
  salespersonId: number | null;
  items: DocItem[];
}

export interface Payment {
  id: number;
  date: string;
  amount: number;
  method: string | null;
  reference: string | null;
  note: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface DocEvent { id: number; type: string; message: string; user: string | null; createdAt: string }

export interface ShareLink {
  id: number;
  token: string;
  url: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdBy?: string | null;
}

export interface DocSummary {
  id: number;
  type: DocType;
  number: string | null;
  status: DocStatus;
  displayStatus: DisplayStatus;
  clientId: number | null;
  clientName: string;
  clientPhone?: string | null;
  reference: string | null;
  issueDate: string;
  validUntil: string | null;
  dueDate: string | null;
  currency: string;
  grandTotal: number;
  amountPaid: number;
  balance: number;
  itemCount: number;
  salesperson: string | null;
  salespersonId: number | null;
  sourceDocumentId: number | null;
  sourceNumber?: string | null;
  convertedTo?: { id: number; number: string | null; status: DocStatus } | null;
  convertedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentFull extends DocPayload {
  id: number;
  type: DocType;
  number: string | null;
  status: DocStatus;
  displayStatus: DisplayStatus;
  totals: CalcResult;
  treatment: 'intra' | 'inter' | 'none';
  amountPaid: number;
  paymentsTotal: number;
  balanceDue: number;
  salesperson: string | null;
  createdBy: string | null;
  sourceDocument: { id: number; number: string | null; issueDate: string; status: DocStatus } | null;
  derivedDocuments: { id: number; number: string | null; status: DocStatus; displayStatus: DisplayStatus; createdAt: string }[];
  payments: Payment[];
  events: DocEvent[];
  shareLinks: ShareLink[];
  sentAt: string | null;
  approvedAt: string | null;
  convertedAt: string | null;
  issuedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  editable: boolean;
}

/** Everything needed to render the client-facing document (HTML or PDF). */
export interface RenderModel {
  doc: Omit<DocumentFull, 'internalNotes' | 'events' | 'shareLinks' | 'payments' | 'createdBy'> & { internalNotes?: never };
  company: Settings['company'];
  bank: Settings['bank'];
  units: UnitDef[];
  /** Distinct products for the showcase page. */
  showcase: { productId: number; name: string; code: string | null; collection: string | null; finish: string | null; thickness: string | null; slab: string | null; closeup: string | null; description: string | null; tileUrl: string | null }[];
}
