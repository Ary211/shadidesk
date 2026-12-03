/** Phone validation, WhatsApp links and message templates. */

/** Keep digits only. */
export function digits(p: string): string {
  return String(p ?? '').replace(/\D/g, '');
}

/**
 * Normalise an Indian mobile to 10 digits, or null if it isn't one.
 * Accepts '98765 43210', '+91 98765-43210', '09876543210', '919876543210'.
 */
export function normalizeIndianMobile(p: string): string | null {
  let d = digits(p);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function isValidPhone(p: string): boolean {
  return normalizeIndianMobile(p) !== null;
}

/** Number for wa.me: 10-digit Indian numbers get the 91 prefix; anything else is sent as digits. */
export function waNumber(p: string): string {
  const n = normalizeIndianMobile(p);
  return n ? '91' + n : digits(p);
}

export function waLink(phone: string, text?: string): string {
  const base = 'https://wa.me/' + waNumber(phone);
  return text ? base + '?text=' + encodeURIComponent(text) : base;
}

/** Replace {key} placeholders. Unknown placeholders are left as typed so the user can spot them. */
export function fillTemplate(tmpl: string, vars: Record<string, string | number>): string {
  return String(tmpl ?? '').replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole,
  );
}

/** First word of the client name: 'Ananya Mehra & Kabir' -> 'Ananya'. */
export function firstName(name: string): string {
  return (
    String(name ?? '')
      .trim()
      .split(/\s+/)[0] ?? ''
  );
}
