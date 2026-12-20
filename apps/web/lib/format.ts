// SANAD — Deterministic formatting helpers.
// Deliberately NOT using Intl on render paths: Node ICU and browser ICU can differ
// subtly (digit system, bidi marks, NBSP), causing React hydration mismatch (#419).

export type LocaleLike = string | undefined | null;

function groupDigits(intPart: string): string {
  // en-US style grouping, deterministic on all runtimes
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function fixed(v: number, digits: number): string {
  const s = Math.abs(v).toFixed(digits);
  const [i, f] = s.split('.');
  const grouped = groupDigits(i);
  return `${v < 0 ? '-' : ''}${grouped}${f ? '.' + f : ''}`;
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function money(v: number, locale: LocaleLike, currency = 'SAR'): string {
  const amount = fixed(v, 2);
  if (locale === 'en') return `${currency} ${amount}`;
  const symbol = currency === 'SAR' ? 'ر.س' : currency;
  return `${amount} ${symbol}`;
}

export function num(v: number, _locale?: LocaleLike): string {
  return groupDigits(String(v));
}

export function pct(v: number): string {
  return `${Math.round(v)}%`;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toDate(d: Date | string | null | undefined): Date | null {
  if (!d) return null;
  const dt = typeof d === 'string' ? new Date(d) : d;
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function dateStr(d: Date | string | null | undefined, locale: LocaleLike): string {
  const dt = toDate(d);
  if (!dt) return '—';
  if (locale === 'en') {
    return `${pad(dt.getDate())} ${EN_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
  }
  return `${dt.getDate()} ${AR_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function dateTimeStr(d: Date | string | null | undefined, locale: LocaleLike): string {
  const dt = toDate(d);
  if (!dt) return '—';
  const time = `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  if (locale === 'en') {
    return `${pad(dt.getDate())} ${EN_MONTHS[dt.getMonth()]}, ${time}`;
  }
  return `${dt.getDate()} ${AR_MONTHS[dt.getMonth()]}، ${time}`;
}

export function calcTotals(subtotal: number, taxRate: number) {
  const tax = Math.round(subtotal * taxRate * 100) / 100;
  return { subtotal: Math.round(subtotal * 100) / 100, tax, total: Math.round((subtotal + tax) * 100) / 100 };
}
