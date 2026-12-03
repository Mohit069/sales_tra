import type { Cutout, CutoutType, FormData, Piece } from './types';
import { emptyMeasurement } from './units';

/** Short random id. Uses getRandomValues, which (unlike randomUUID) also works on plain-http origins. */
export function uid(prefix = ''): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  const id = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
  return prefix ? `${prefix}_${id}` : id;
}

export function newPiece(name = ''): Piece {
  return {
    id: uid('pc'),
    name,
    shape: 'rectangular',
    length: emptyMeasurement(),
    width: emptyMeasurement(),
    quantity: '1',
    notes: '',
    drawingFiles: [],
  };
}

export function newCutout(type: CutoutType, pieceId = ''): Cutout {
  return {
    id: uid('ct'),
    type,
    typeOther: '',
    pieceId,
    quantity: '1',
    shape: type === 'tap' ? 'circular' : 'rectangular',
    length: emptyMeasurement(),
    width: emptyMeasurement(),
    diameter: emptyMeasurement(),
    reference: 'centre',
    x: emptyMeasurement(),
    y: emptyMeasurement(),
    notes: '',
    drawingFiles: [],
  };
}

export function createEmptyForm(defaultCountry = ''): FormData {
  return {
    contact: {
      fullName: '',
      company: '',
      role: '',
      roleOther: '',
      mobile: { country: defaultCountry, number: '' },
      whatsappSameAsMobile: false,
      whatsapp: { country: defaultCountry, number: '' },
      email: '',
      address: '',
      city: '',
      state: '',
      country: defaultCountry,
      preferredContact: '',
    },
    project: {
      projectName: '',
      projectType: '',
      projectTypeOther: '',
      applications: [],
      applicationOther: '',
      stage: '',
      installDate: '',
      pieceCount: '',
      installationType: '',
      installationTypeOther: '',
      existingMaterial: '',
    },
    surface: {
      productId: '',
      productName: '',
      productCode: '',
      finish: '',
      slabSelection: '',
      slabReference: '',
      quantityValue: '',
      quantityUnit: '',
      referenceFiles: [],
      preferences: '',
    },
    dimensions: {
      unit: '',
      pieces: [newPiece()],
    },
    cutouts: {
      noneRequired: null,
      selectedTypes: [],
      items: [],
    },
    thickness: {
      choice: '',
      customValue: '',
      notes: '',
    },
    edge: {
      profileId: '',
      customRequirement: '',
      referenceFiles: [],
    },
    fabrication: {
      edgeFinishNotes: '',
      backsplash: '',
      backsplashHeight: emptyMeasurement(),
      waterfall: '',
      waterfallNotes: '',
      finishedEdges: '',
      drilling: '',
      notches: '',
      instructions: '',
      drawingFiles: [],
      templateFiles: [],
    },
    confirmAccuracy: false,
  };
}
