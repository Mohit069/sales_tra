/** Option lists used across the form, the review screen, emails and the PDF. */

export interface Option<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

export const ROLE_OPTIONS: Option[] = [
  { value: 'architect', label: 'Architect' },
  { value: 'interior-designer', label: 'Interior Designer' },
  { value: 'contractor', label: 'Contractor' },
  { value: 'fabricator', label: 'Fabricator' },
  { value: 'dealer', label: 'Dealer / Distributor' },
  { value: 'homeowner', label: 'Homeowner' },
  { value: 'other', label: 'Other' },
];

export const CONTACT_METHOD_OPTIONS: Option[] = [
  { value: 'phone', label: 'Phone call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
];

export const PROJECT_TYPE_OPTIONS: Option[] = [
  { value: 'residential', label: 'Residential' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'hospitality', label: 'Hospitality' },
  { value: 'retail', label: 'Retail' },
  { value: 'office', label: 'Office' },
  { value: 'other', label: 'Other' },
];

export const APPLICATION_OPTIONS: Option[] = [
  { value: 'kitchen-countertop', label: 'Kitchen Countertop' },
  { value: 'kitchen-island', label: 'Kitchen Island' },
  { value: 'bathroom-vanity', label: 'Bathroom Vanity' },
  { value: 'vanity-top', label: 'Wash Basin / Vanity Top' },
  { value: 'reception-counter', label: 'Reception Counter' },
  { value: 'bar-counter', label: 'Bar Counter' },
  { value: 'dining-table', label: 'Dining Table' },
  { value: 'other', label: 'Other' },
];

export const STAGE_OPTIONS: Option[] = [
  { value: 'planning', label: 'Planning / Design' },
  { value: 'measured', label: 'Measurements Completed' },
  { value: 'fabrication', label: 'Fabrication' },
  { value: 'installation', label: 'Installation' },
];

export const INSTALLATION_TYPE_OPTIONS: Option[] = [
  { value: 'new', label: 'New Installation' },
  { value: 'replacement', label: 'Replacement' },
  { value: 'other', label: 'Other' },
];

export const SLAB_SELECTION_OPTIONS: Option[] = [
  { value: 'no-preference', label: 'No preference' },
  { value: 'view-first', label: 'I would like to see / approve the slab before fabrication' },
  { value: 'specific', label: 'I have a specific slab or batch reference' },
];

export const QUANTITY_UNIT_OPTIONS: Option[] = [
  { value: 'slabs', label: 'Slabs' },
  { value: 'sqft', label: 'Square feet (sq ft)' },
  { value: 'sqm', label: 'Square metres (m²)' },
  { value: 'unsure', label: 'Not sure — please calculate from my dimensions' },
];

export const PIECE_SHAPE_OPTIONS: Option[] = [
  { value: 'rectangular', label: 'Rectangular' },
  { value: 'l-shape', label: 'L-shaped' },
  { value: 'u-shape', label: 'U-shaped' },
  { value: 'irregular', label: 'Irregular / custom' },
];

export const CUTOUT_TYPE_OPTIONS: Option[] = [
  { value: 'sink', label: 'Sink Cutout' },
  { value: 'hob', label: 'Hob / Cooktop Cutout' },
  { value: 'tap', label: 'Tap / Faucet Hole' },
  { value: 'other', label: 'Other Cutout' },
];

export const CUTOUT_TYPE_SHORT: Record<string, string> = {
  sink: 'Sink',
  hob: 'Hob / Cooktop',
  tap: 'Tap / Faucet hole',
  other: 'Other',
};

export const CUTOUT_SHAPE_OPTIONS: Option[] = [
  { value: 'rectangular', label: 'Rectangular' },
  { value: 'circular', label: 'Circular' },
  { value: 'oval', label: 'Oval' },
  { value: 'custom', label: 'Custom' },
];

export const CUTOUT_REFERENCE_OPTIONS: Option[] = [
  { value: 'centre', label: 'Centre of cutout' },
  { value: 'front-left', label: 'Front-left corner of cutout' },
  { value: 'drawing', label: 'Other / as shown in my uploaded drawing' },
];

export const YES_NO_UNSURE_OPTIONS: Option[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
];

export function labelFor(options: Option[], value: string | undefined | null): string {
  if (!value) return '';
  return options.find((o) => o.value === value)?.label ?? value;
}

/** Wizard steps, in order. `id` doubles as the section key used for validation paths. */
export const STEPS = [
  { id: 'contact', title: 'Your Details', short: 'Details' },
  { id: 'project', title: 'Project Details', short: 'Project' },
  { id: 'surface', title: 'Select Your Artizia Surface', short: 'Surface' },
  { id: 'dimensions', title: 'Countertop Dimensions', short: 'Dimensions' },
  { id: 'cutouts', title: 'Sink, Hob & Other Cutouts', short: 'Cutouts' },
  { id: 'thickness', title: 'Slab Thickness', short: 'Thickness' },
  { id: 'edge', title: 'Choose Your Edge Profile', short: 'Edge' },
  { id: 'fabrication', title: 'Additional Fabrication Requirements', short: 'Fabrication' },
  { id: 'review', title: 'Review & Submit', short: 'Review' },
] as const;

export type StepId = (typeof STEPS)[number]['id'];
