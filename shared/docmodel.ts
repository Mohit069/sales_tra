import { calculate, resolveTreatment, type CalcResult, type TaxTreatment } from './calc';
import type { DocPayload, Settings } from './types';

/** Totals for a document exactly as the server will save and print them. */
export function computeDocument(doc: Pick<DocPayload, 'items' | 'additionalDiscountType' | 'additionalDiscountValue' | 'charges' | 'taxMode' | 'advanceAmount' | 'roundOff' | 'placeOfSupplyCode' | 'client'>, settings: Settings): { treatment: TaxTreatment; totals: CalcResult } {
  const treatment = resolveTreatment(doc.taxMode, settings.company.stateCode, doc.placeOfSupplyCode, doc.client?.country);
  const totals = calculate({
    items: doc.items.map((i) => ({
      quantity: i.quantity,
      rate: i.rate,
      discountType: i.discountType,
      discountValue: i.discountValue,
      taxRate: i.taxRate,
    })),
    additionalDiscountType: doc.additionalDiscountType,
    additionalDiscountValue: doc.additionalDiscountValue,
    charges: doc.charges || [],
    treatment,
    advance: doc.advanceAmount,
    roundOff: doc.roundOff,
  });
  return { treatment, totals };
}

export const TREATMENT_LABEL: Record<TaxTreatment, string> = {
  intra: 'Intra-state supply · CGST + SGST',
  inter: 'Inter-state supply · IGST',
  none: 'No GST applied',
};
