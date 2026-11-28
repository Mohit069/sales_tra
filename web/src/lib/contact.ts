/** Number for a wa.me link: Indian 10-digit mobiles get the 91 country code. Null if it is not a usable number. */
export function waNumber(phone: string | null | undefined): string | null {
  let d = (phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export const firstName = (name: string | null | undefined) => (name || '').trim().split(/\s+/)[0] || '';

/**
 * A salesperson's own client-page link: it fills in their name and number on the
 * form, and every follow-up message from that client goes to them.
 */
export function salespersonLink(name: string, phone: string, origin = window.location.origin): string {
  const q = new URLSearchParams();
  if (name.trim()) q.set('sp', name.trim());
  if (phone.trim()) q.set('spm', phone.trim());
  return `${origin}/?${q.toString()}`;
}
