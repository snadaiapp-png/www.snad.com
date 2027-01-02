// Server only. A payment setting alone must never enable manual checkout.
// Keep the existing offline order fixtures confined to a disposable loopback DB.
export function quotesOnly(): boolean {
  if (process.env.SANAD_OFFLINE_SANDBOX !== '1' || process.env.VERCEL ||
      process.env.VERCEL_ENV || process.env.PAYMENTS_MODE !== 'OFF') return true;
  try {
    const db = new URL(process.env.DATABASE_URL || '');
    return !(['postgresql:', 'postgres:'].includes(db.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) &&
      db.pathname === '/sanad_ci' && !db.searchParams.has('host'));
  } catch {
    return true;
  }
}
