/** Indian states / union territories with their GST state codes. */
export const INDIAN_STATES: { code: string; name: string }[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

export const stateByCode = (code?: string | null) => INDIAN_STATES.find((s) => s.code === (code || '').trim());
export const stateByName = (name?: string | null) => {
  const n = (name || '').trim().toLowerCase();
  return INDIAN_STATES.find((s) => s.name.toLowerCase() === n);
};

export const CLIENT_TYPES = ['Individual', 'Dealer', 'Distributor', 'Architect', 'Interior Designer', 'Contractor', 'Builder', 'Fabricator', 'Project', 'Corporate', 'Export'];

/** GSTIN: 2-digit state code, 10-char PAN, entity no., 'Z', checksum. */
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function gstinChecksum(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

export function validateGstin(raw?: string | null): { ok: boolean; message?: string; stateCode?: string } {
  const g = (raw || '').trim().toUpperCase();
  if (!g) return { ok: true };
  if (!GSTIN_RE.test(g)) return { ok: false, message: 'GSTIN format looks wrong (15 characters, e.g. 08ABCDE1234F1Z5)' };
  if (gstinChecksum(g.slice(0, 14)) !== g[14]) return { ok: false, message: 'GSTIN check digit does not match — please re-check the number', stateCode: g.slice(0, 2) };
  return { ok: true, stateCode: g.slice(0, 2) };
}
