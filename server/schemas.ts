import { z } from 'zod';

const optStr = (max = 2000) =>
  z.union([z.string(), z.null(), z.undefined()]).transform((v) => {
    const s = (v ?? '').toString().trim();
    return s ? s.slice(0, max) : null;
  });
const num = z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
});
const optNum = z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
});
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date (YYYY-MM-DD)');
const optDate = z.union([isoDate, z.literal(''), z.null(), z.undefined()]).transform((v) => (v ? v : null));
const bool = z.union([z.boolean(), z.number(), z.string(), z.null(), z.undefined()]).transform((v) => v === true || v === 1 || v === '1' || v === 'true');

export const ItemSchema = z.object({
  productId: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
  isCustom: bool,
  name: z.string().trim().min(1, 'Product name is required').max(200),
  code: optStr(60),
  collection: optStr(80),
  imageId: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
  size: optStr(80),
  thickness: optStr(40),
  finish: optStr(60),
  hsnCode: optStr(20),
  quantity: num.refine((n) => n >= 0 && n < 1e9, 'Quantity must be zero or more'),
  unit: z.string().trim().min(1).max(30).default('sqft'),
  slabs: optNum,
  rate: num.refine((n) => n >= 0 && n < 1e10, 'Rate must be zero or more'),
  discountType: z.enum(['percent', 'amount']).default('percent'),
  discountValue: num.refine((n) => n >= 0, 'Discount cannot be negative'),
  taxRate: num.refine((n) => n >= 0 && n <= 100, 'Tax rate must be between 0 and 100'),
  note: optStr(500),
});

export const ChargeSchema = z.object({
  label: z.string().trim().max(80).default('Charges'),
  amount: num.refine((n) => n >= 0, 'Charge cannot be negative'),
  taxRate: optNum,
});

export const DocPayloadSchema = z.object({
  clientId: z.number({ invalid_type_error: 'Please select a client', required_error: 'Please select a client' }).int().positive('Please select a client'),
  issueDate: isoDate,
  validUntil: optDate,
  dueDate: optDate,
  reference: optStr(200),
  placeOfSupply: optStr(80),
  placeOfSupplyCode: optStr(4),
  taxMode: z.enum(['auto', 'intra', 'inter', 'none']).default('auto'),
  currency: z.string().trim().length(3).default('INR'),
  additionalDiscountType: z.enum(['percent', 'amount']).default('percent'),
  additionalDiscountValue: num.refine((n) => n >= 0, 'Discount cannot be negative'),
  charges: z.array(ChargeSchema).max(20).default([]),
  advanceAmount: num.refine((n) => n >= 0, 'Advance cannot be negative'),
  roundOff: bool,
  paymentTerms: optStr(2000),
  deliveryTerms: optStr(2000),
  notes: optStr(4000),
  terms: optStr(8000),
  internalNotes: optStr(4000),
  showShowcase: bool,
  showBank: bool,
  salespersonId: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
  items: z.array(ItemSchema).max(300, 'Too many line items'),
});
export type DocPayloadInput = z.infer<typeof DocPayloadSchema>;

export const ClientSchema = z.object({
  name: z.string().trim().min(1, 'Client / company name is required').max(200),
  contactPerson: optStr(120),
  phone: optStr(40),
  email: optStr(160).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'E-mail address looks wrong'),
  billingAddress: optStr(1000),
  shippingAddress: optStr(1000),
  shippingSame: bool,
  gstin: optStr(15).transform((v) => (v ? v.toUpperCase().replace(/\s/g, '') : null)),
  state: optStr(80),
  stateCode: optStr(4),
  country: optStr(80).transform((v) => v || 'India'),
  clientType: optStr(60),
  notes: optStr(4000),
});

export const PaymentSchema = z.object({
  date: isoDate,
  amount: num.refine((n) => n > 0, 'Amount must be more than zero'),
  method: optStr(60),
  reference: optStr(120),
  note: optStr(500),
});

export const ProductSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(120),
  code: optStr(40),
  collectionId: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
  description: optStr(2000),
  vein: optStr(80),
  grain: optStr(80),
  finishes: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  thicknesses: z.array(z.string().trim().min(1).max(20)).max(10).default([]),
  slabSize: optStr(60),
  colourFamily: optStr(40),
  applications: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  hsnCode: optStr(20),
  defaultPrice: optNum,
  defaultUnit: optStr(30),
  availability: z.enum(['available', 'limited', 'on_order', 'out_of_stock', 'discontinued']).default('available'),
  active: bool,
  visualizerUrl: optStr(500).refine((v) => !v || /^https?:\/\//i.test(v), 'Link must start with http:// or https://'),
  view360Url: optStr(500).refine((v) => !v || /^https?:\/\//i.test(v), 'Link must start with http:// or https://'),
  syncEnabled: bool,
  sortOrder: num,
});
