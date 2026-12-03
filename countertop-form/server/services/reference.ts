import crypto from 'node:crypto';

/** Crockford base32 alphabet (no I, L, O, U — easy to read out over the phone). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** e.g. "ART-261102-7K3QF" — date (UTC, YYMMDD) + 5 random characters. */
export function generateReference(now = new Date()): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  let rand = '';
  for (let i = 0; i < 5; i++) rand += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return `ART-${yy}${mm}${dd}-${rand}`;
}

export const REFERENCE_RE = /^ART-\d{6}-[0-9A-HJKMNP-TV-Z]{5}$/;

export function generateToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) {
    crypto.timingSafeEqual(ba, ba);
    return false;
  }
  return crypto.timingSafeEqual(ba, bb);
}
