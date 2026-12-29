import { PrismaClient } from '@prisma/client';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * ORDER 16D — scope-aware Prisma access (RLS-03 + DB-layer tenancy).
 *
 * Architecture (docs/commercial-launch/15-ADR-16D-DB-TENANT-RLS.md):
 *  - One database login identity (sanad_app). Tenant scope travels per CLIENT
 *    via the connection string `options=-c app.tenant_id=<scope>` (proven
 *    end-to-end on PostgreSQL 17 in the ORDER 16D lab); PostgreSQL RLS policies
 *    key on that GUC and are fail-closed when it is unset.
 *  - Route code keeps importing the same `prisma` singleton. A Proxy resolves,
 *    per operation, which scope client executes it:
 *      1. explicit AsyncLocalStorage context (set by lib/auth/session.ts from
 *         the verified server session — never from a client field),
 *      2. SANAD_DB_SCOPE env (tests/build declare their scope explicitly),
 *      3. unscoped (auth-plane SECURITY DEFINER calls + global reference
 *         reads). Tenant-scoped tables are DENIED for the unscoped client —
 *         a forgotten scope fails loudly instead of leaking.
 *  - RLS-03: every client pool is bounded (connection_limit/pool_timeout/
 *    connect_timeout) and idle-in-transaction/statement timeouts are enforced
 *    server-side by the 16D migration (ALTER ROLE). All pooled clients are
 *    disconnected on SIGTERM/SIGINT in the production runtime.
 */

const CONNECTION_LIMIT = '8';
const POOL_TIMEOUT_MS = '15000';
const CONNECT_TIMEOUT_S = '5';

function buildUrl(scope?: string): string {
  const base = process.env.DATABASE_URL ?? 'postgresql://localhost:5432/postgres';
  const sep = base.includes('?') ? '&' : '?';
  let url = `${base}${sep}connection_limit=${CONNECTION_LIMIT}&pool_timeout=${POOL_TIMEOUT_MS}&connect_timeout=${CONNECT_TIMEOUT_S}`;
  if (scope) url += `&options=-c%20app.tenant_id%3D${encodeURIComponent(scope)}`;
  return url;
}

type ScopeContext = { scope?: string; userId?: string | null };
const scopeStorage = new AsyncLocalStorage<ScopeContext>();

const g = globalThis as unknown as {
  __sanadBase?: PrismaClient;
  __sanadScopeCache?: Map<string, PrismaClient>;
  __sanadScopeStorage?: AsyncLocalStorage<ScopeContext>;
};

if (!g.__sanadScopeStorage) g.__sanadScopeStorage = scopeStorage;
const storage = g.__sanadScopeStorage;

const base: PrismaClient =
  g.__sanadBase ?? new PrismaClient({ datasources: { db: { url: buildUrl() } } });
g.__sanadBase = base;

const scopeCache: Map<string, PrismaClient> =
  g.__sanadScopeCache ?? new Map<string, PrismaClient>();
g.__sanadScopeCache = scopeCache;

function clientFor(scope?: string): PrismaClient {
  if (!scope) return base;
  let c = scopeCache.get(scope);
  if (!c) {
    c = new PrismaClient({ datasources: { db: { url: buildUrl(scope) } } });
    scopeCache.set(scope, c);
  }
  return c;
}

function currentScope(): { scope?: string; userId?: string | null } {
  return (
    storage.getStore() ?? {
      scope: process.env.SANAD_DB_SCOPE || undefined,
      userId: null,
    }
  );
}

/**
 * Request wrapper: opens the request's ALS context BEFORE any await, so
 * server-derived scope mutations (bindScope inside lib/auth/session) mutate
 * the SAME context object and are visible to every continuation of the
 * handler — including after awaits (plain enterWith inside an awaited callee
 * does not reach the suspended caller's continuation; Next.js verified).
 */
export function withRequestScope<T>(fn: () => Promise<T>): Promise<T> {
  return storage.run({ scope: undefined, userId: null }, fn);
}

/** Run a callback under an explicit server-derived scope (request handlers). */
export function runInScope<T>(scope: string | undefined, userId: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  return storage.run({ scope, userId: userId ?? null }, fn);
}

/** Bind the current request context to a server-derived scope (no wrapper). */
export function bindScope(scope: string | undefined, userId?: string | null): void {
  const ctx = storage.getStore();
  if (ctx) {
    // Context object mutation: visible to every continuation sharing this
    // ALS context (withRequestScope opened it before the first await).
    ctx.scope = scope;
    ctx.userId = userId ?? null;
    return;
  }
  storage.enterWith({ scope, userId: userId ?? null });
}

/**
 * Unscoped client (no app.tenant_id GUC): reserved for the auth-plane
 * SECURITY DEFINER calls and public reference reads. Tenant-scoped tables are
 * DENIED for this client — by design (fail-closed).
 */
export const unscopedClient: PrismaClient = base;

/** Cached scoped client (escape hatch for explicit multi-scope work). */
export function scopedClient(scope: string): PrismaClient {
  return clientFor(scope);
}

/** Disconnect every pooled client (shutdown hygiene, RLS-03). */
export async function disposeAllClients(): Promise<void> {
  const all = [base, ...scopeCache.values()];
  scopeCache.clear();
  await Promise.allSettled(all.map((c) => c.$disconnect()));
}

if (process.env.NODE_ENV === 'production' && !process.env.SANAD_DB_SCOPE) {
  process.once('SIGTERM', () => { void disposeAllClients(); });
  process.once('SIGINT', () => { void disposeAllClients(); });
}

/**
 * The application-facing client. Model access and $queryRaw/$executeRaw/
 * $transaction route through the scope-resolved client; lifecycle methods
 * ($connect/$disconnect/$on) belong to the base client.
 */
type PrismaModelAccess = Record<string, unknown>;
export const prisma = new Proxy(base, {
  get(_target, prop, _recv) {
    if (typeof prop !== 'string') return undefined;
    if (prop === '$connect' || prop === '$disconnect' || prop === '$on' || prop === '$use') {
      const v = Reflect.get(base as object, prop) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(base) : v;
    }
    const client = clientFor(currentScope().scope);
    const v = Reflect.get(client as unknown as PrismaModelAccess, prop) as unknown;
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(client) : v;
  },
}) as PrismaClient;

export default prisma;
