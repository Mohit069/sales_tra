import type { Catalogue, CatalogueFinish, CatalogueProduct, EdgeProfile } from './types';

export const EMPTY_CATALOGUE: Catalogue = { finishes: [], thicknessesMm: [], products: [] };

export function activeProducts(catalogue: Catalogue): CatalogueProduct[] {
  return catalogue.products.filter((p) => p.active !== false);
}

export function findProduct(catalogue: Catalogue, id: string): CatalogueProduct | undefined {
  return id ? activeProducts(catalogue).find((p) => p.id === id) : undefined;
}

/** Finishes offered for the selected product (falls back to the global finish list). */
export function availableFinishes(catalogue: Catalogue, productId: string): CatalogueFinish[] {
  const product = findProduct(catalogue, productId);
  if (product?.finishes) {
    return product.finishes
      .map((id) => catalogue.finishes.find((f) => f.id === id))
      .filter((f): f is CatalogueFinish => Boolean(f));
  }
  return catalogue.finishes;
}

/** Thicknesses (mm) offered for the selected product (falls back to the global list). */
export function availableThicknesses(catalogue: Catalogue, productId: string): number[] {
  const product = findProduct(catalogue, productId);
  const list = product?.thicknessesMm ?? catalogue.thicknessesMm;
  return [...new Set(list)].sort((a, b) => a - b);
}

export function finishName(catalogue: Catalogue, finish: string): string {
  if (!finish) return '';
  if (finish === 'unsure') return 'Not sure — please advise';
  return catalogue.finishes.find((f) => f.id === finish)?.name ?? finish;
}

export function enabledEdgeProfiles(profiles: EdgeProfile[]): EdgeProfile[] {
  return profiles.filter((p) => p.enabled);
}

/** Minimal runtime check for catalogue JSON loaded from disk. Throws with a readable message. */
export function assertCatalogue(value: unknown): Catalogue {
  const v = value as Partial<Catalogue> | null;
  if (!v || typeof v !== 'object') throw new Error('Catalogue must be a JSON object.');
  const finishes = Array.isArray(v.finishes) ? v.finishes : [];
  const thicknessesMm = Array.isArray(v.thicknessesMm) ? v.thicknessesMm : [];
  const products = Array.isArray(v.products) ? v.products : [];
  for (const f of finishes) {
    if (!f || typeof f.id !== 'string' || typeof f.name !== 'string') {
      throw new Error('Each finish needs a string "id" and "name".');
    }
  }
  for (const t of thicknessesMm) {
    if (typeof t !== 'number' || !(t > 0)) throw new Error('"thicknessesMm" must contain positive numbers.');
  }
  const ids = new Set<string>();
  for (const p of products) {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') {
      throw new Error('Each product needs a string "id" and "name".');
    }
    if (ids.has(p.id)) throw new Error(`Duplicate product id "${p.id}".`);
    ids.add(p.id);
    if (p.finishes && !p.finishes.every((id) => finishes.some((f) => f.id === id))) {
      throw new Error(`Product "${p.name}" lists a finish id that is not defined in "finishes".`);
    }
    if (p.thicknessesMm && !p.thicknessesMm.every((t) => typeof t === 'number' && t > 0)) {
      throw new Error(`Product "${p.name}" has an invalid thickness.`);
    }
  }
  return { finishes, thicknessesMm, products };
}

export function assertEdgeProfiles(value: unknown): EdgeProfile[] {
  if (!Array.isArray(value)) throw new Error('Edge profiles must be a JSON array.');
  const ids = new Set<string>();
  return value.map((p: Partial<EdgeProfile>) => {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') {
      throw new Error('Each edge profile needs a string "id" and "name".');
    }
    if (p.id === 'help') throw new Error('"help" is reserved and cannot be used as an edge profile id.');
    if (ids.has(p.id)) throw new Error(`Duplicate edge profile id "${p.id}".`);
    ids.add(p.id);
    if (!p.path && !p.image) throw new Error(`Edge profile "${p.name}" needs a "path" or an "image".`);
    return {
      id: p.id,
      name: p.name,
      path: p.path,
      image: p.image,
      enabled: p.enabled !== false,
      note: p.note,
    };
  });
}
