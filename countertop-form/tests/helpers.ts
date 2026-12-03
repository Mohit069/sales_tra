import { DEFAULT_UPLOAD_LIMITS } from '../shared/files';
import type { Catalogue, EdgeProfile } from '../shared/types';
import type { ValidationContext } from '../shared/validation';
import edgeProfilesJson from '../config/edge-profiles.json';
import sampleCatalogue from '../config/catalogue.sample.json';

export const EDGE_PROFILES = edgeProfilesJson as EdgeProfile[];
export const EMPTY_CATALOGUE: Catalogue = { finishes: [], thicknessesMm: [], products: [] };
export const SAMPLE_CATALOGUE = sampleCatalogue as Catalogue;

export function ctx(catalogue: Catalogue = EMPTY_CATALOGUE): ValidationContext {
  return { catalogue, edgeProfiles: EDGE_PROFILES, uploads: DEFAULT_UPLOAD_LIMITS, now: new Date('2026-11-02T10:00:00Z') };
}

export { validForm, TINY_PNG, TINY_PDF, TINY_JPG } from './fixtures/forms';
