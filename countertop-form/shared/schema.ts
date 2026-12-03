/**
 * Structural schema for untrusted submission payloads (server side).
 * It guarantees shape, types and length limits. Business rules (required
 * fields, conditional requirements, formats) live in validation.ts so the
 * client and server apply exactly the same rules.
 */
import { z } from 'zod';

const s = (max: number) => z.string().max(max);
const SHORT = 200;
const MEDIUM = 500;
const LONG = 4000;

const measurement = z.object({ main: s(20), inches: s(20) });

const fileRef = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: s(255),
  size: z.number().int().nonnegative(),
  type: s(120),
});

const phone = z.object({ country: s(4), number: s(40) });

const piece = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: s(SHORT),
  shape: z.enum(['rectangular', 'l-shape', 'u-shape', 'irregular']),
  length: measurement,
  width: measurement,
  quantity: s(10),
  notes: s(LONG),
  drawingFiles: z.array(fileRef).max(20),
});

const cutout = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  type: z.enum(['sink', 'hob', 'tap', 'other']),
  typeOther: s(SHORT),
  pieceId: s(64),
  quantity: s(10),
  shape: z.enum(['rectangular', 'circular', 'oval', 'custom']),
  length: measurement,
  width: measurement,
  diameter: measurement,
  reference: z.enum(['centre', 'front-left', 'drawing']),
  x: measurement,
  y: measurement,
  notes: s(LONG),
  drawingFiles: z.array(fileRef).max(20),
});

export const formDataSchema = z.object({
  contact: z.object({
    fullName: s(SHORT),
    company: s(SHORT),
    role: s(40),
    roleOther: s(SHORT),
    mobile: phone,
    whatsappSameAsMobile: z.boolean(),
    whatsapp: phone,
    email: s(254),
    address: s(MEDIUM),
    city: s(SHORT),
    state: s(SHORT),
    country: s(4),
    preferredContact: s(20),
  }),
  project: z.object({
    projectName: s(SHORT),
    projectType: s(40),
    projectTypeOther: s(SHORT),
    applications: z.array(s(40)).max(20),
    applicationOther: s(SHORT),
    stage: s(40),
    installDate: s(10),
    pieceCount: s(10),
    installationType: s(40),
    installationTypeOther: s(SHORT),
    existingMaterial: s(SHORT),
  }),
  surface: z.object({
    productId: s(100),
    productName: s(SHORT),
    productCode: s(100),
    finish: s(SHORT),
    slabSelection: s(40),
    slabReference: s(SHORT),
    quantityValue: s(20),
    quantityUnit: s(20),
    referenceFiles: z.array(fileRef).max(20),
    preferences: s(LONG),
  }),
  dimensions: z.object({
    unit: z.enum(['mm', 'ftin', 'm', '']),
    pieces: z.array(piece).max(30),
  }),
  cutouts: z.object({
    noneRequired: z.boolean().nullable(),
    selectedTypes: z.array(z.enum(['sink', 'hob', 'tap', 'other'])).max(4),
    items: z.array(cutout).max(40),
  }),
  thickness: z.object({
    choice: s(20),
    customValue: s(20),
    notes: s(LONG),
  }),
  edge: z.object({
    profileId: s(64),
    customRequirement: s(LONG),
    referenceFiles: z.array(fileRef).max(20),
  }),
  fabrication: z.object({
    edgeFinishNotes: s(LONG),
    backsplash: s(10),
    backsplashHeight: measurement,
    waterfall: s(10),
    waterfallNotes: s(LONG),
    finishedEdges: s(10),
    drilling: s(LONG),
    notches: s(LONG),
    instructions: s(LONG),
    drawingFiles: z.array(fileRef).max(20),
    templateFiles: z.array(fileRef).max(20),
  }),
  confirmAccuracy: z.boolean(),
});

export const submissionPayloadSchema = z.object({
  form: formDataSchema,
  meta: z.object({
    website: z.string().max(500),
    elapsedMs: z.number().nonnegative(),
  }),
});

export type SubmissionPayload = z.infer<typeof submissionPayloadSchema>;
