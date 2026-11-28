import type { Settings } from './types';
import { DEFAULT_UNITS } from './units';

/**
 * Starting settings. Only facts published on artizia.co.in are pre-filled
 * (brand name, address, phone, e-mail, website, state). Everything the
 * website does not publish — legal entity, GSTIN, PAN, bank details, terms,
 * HSN — is left blank for the administrator to fill in under Settings.
 * The GST rates are the current Indian slabs and are fully editable.
 */
export const DEFAULT_SETTINGS: Settings = {
  company: {
    displayName: 'ARTIZIA',
    tagline: 'Quartz Masterpieces',
    legalName: '',
    address: 'Plot No. PA-008-020-023, Mahindra World City Jaipur,\nBhambhoriya, Sanganer, Jaipur — 302037, Rajasthan, India',
    phone: '+91 89528 15800',
    whatsapp: '+91 92160 57565',
    email: 'sales@artizia.co.in',
    website: 'artizia.co.in',
    gstin: '',
    pan: '',
    state: 'Rajasthan',
    stateCode: '08',
    country: 'India',
    logo: null,
    signature: null,
    signatoryName: '',
    signatoryTitle: 'Authorised Signatory',
    proformaTitle: 'Proforma Invoice',
    invoiceTitle: 'Tax Invoice',
  },
  bank: { accountName: '', bankName: '', accountNumber: '', ifsc: '', branch: '', upi: '', swift: '' },
  numbering: {
    proformaFormat: 'PI/{FY}/{SEQ}',
    invoiceFormat: 'INV/{FY}/{SEQ}',
    padding: 4,
    reset: 'fy',
    fyStartMonth: 4,
  },
  tax: {
    rates: [
      { label: 'GST 18%', rate: 18 },
      { label: 'GST 5%', rate: 5 },
      { label: 'GST 40%', rate: 40 },
      { label: 'Nil / Exempt', rate: 0 },
    ],
    defaultRate: 18,
    defaultHsn: '',
    roundOff: true,
  },
  defaults: {
    currency: 'INR',
    unit: 'sqft',
    proformaValidityDays: 15,
    invoiceDueDays: 0,
    paymentTerms: '',
    deliveryTerms: '',
    proformaNotes: '',
    invoiceNotes: '',
    proformaTerms: '',
    invoiceTerms: '',
    showShowcase: true,
    showBank: true,
    shareLinkDays: 30,
  },
  units: DEFAULT_UNITS,
};

/** Deep-merge stored settings over defaults so new keys always exist. */
export function mergeSettings(stored: unknown): Settings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<Settings>;
  return {
    company: { ...DEFAULT_SETTINGS.company, ...(s.company || {}) },
    bank: { ...DEFAULT_SETTINGS.bank, ...(s.bank || {}) },
    numbering: { ...DEFAULT_SETTINGS.numbering, ...(s.numbering || {}) },
    tax: { ...DEFAULT_SETTINGS.tax, ...(s.tax || {}), rates: s.tax?.rates?.length ? s.tax.rates : DEFAULT_SETTINGS.tax.rates },
    defaults: { ...DEFAULT_SETTINGS.defaults, ...(s.defaults || {}) },
    units: s.units?.length ? s.units : DEFAULT_SETTINGS.units,
  };
}

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'AUD', 'CAD'];
