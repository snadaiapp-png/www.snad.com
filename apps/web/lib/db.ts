import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool as PgPool } from 'pg';
import { ScopeHandle, ScopePools, MAX_SCOPES } from './scope-pools';

/**
 * ORDER 16D-R — credential-bound Prisma access (F-AUDIT-01; supersedes the
 * 16D tenant-label GUC model).
 *
 * Architecture (docs/commercial-launch/15a-ADR-16D-R-IDENTITY-PLANE-AMENDMENT.md):
 *  - One application login identity (sanad_app). The GUCs no longer carry a
 *    tenant LABEL the app chose — they carry CREDENTIALS the app cannot mint:
 *      * `app.session_id` — a Session row ID, only mintable through the
 *        SECURITY DEFINER auth plane (Session: zero sanad_app privileges);
 *        the DB resolves it (sanad_ctx_tenant/sanad_ctx_user) to the verified
 *        user's tenant, '*' for platform roles, or NULL (fail-closed).
 *      * `app.store_slug` — a storefront slug the DB resolves to a single
 *        ACTIVE storefront tenant (public-catalog / guest-commerce plane).
 *    A forged GUC value only ever resolves to a fact the database owns.
 *  - Route code keeps importing the same `prisma` singleton. A Proxy resolves,
 *    per operation, which scope client executes it:
 *      1. explicit AsyncLocalStorage context (session scope set by
 *         lib/auth/session.ts from the verified cookie; store scope set by
 *         storeTenantBySlug from the validated slug — never from a client
 *         field),
 *      2. SANAD_DB_SCOPE env (`session:<token>` | `slug:<slug>` — tests/build
 *         declare their scope explicitly),
 *      3. unscoped (SECURITY DEFINER calls + public-reference reads).
 *         Tenant-scoped tables are DENIED for the unscoped client — a
 *         forgotten scope fails loudly instead of leaking.
 *  - RLS-03: every pool is a bounded pg Pool (base max 8, scoped 12 x 2,
 *    authenticator max 4, connect_timeout 5s) with a 30s statement_timeout mirroring the
 *    role-level ALTER ROLE guardrails. All pooled clients are
 *    disconnected on SIGTERM/SIGINT in the production runtime.
 */

// Prisma 7 driver adapters: every scope pool is its own bounded pg Pool whose
// connection string carries the credential GUC (app.session_id / app.store_slug).
const POOL_MAX_BASE = 8;

const CONNECT_TIMEOUT_MS = 5000;
const STATEMENT_TIMEOUT_MS = 30000; // mirrors ALTER ROLE sanad_app statement_timeout

function adapterFor(extraOptions?: string, key?: string): { adapter: PrismaPg; pool: PgPool } {
  const base = process.env.DATABASE_URL ?? 'postgresql://localhost:5432/postgres';
  const sep = base.includes('?') ? '&' : '?';
  let url = `${base}${sep}application_name=snad-web&connect_timeout=${CONNECT_TIMEOUT_MS / 1000}`;
  if (extraOptions) url += `&options=${extraOptions}`;
  const config = {
    connectionString: url,
    max: POOL_MAX_BASE,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
  };
  const pool = key ? new ScopeHandle(scopePools, key, config) : new PgPool(config);
  return { adapter: new PrismaPg(pool), pool };
}

/** Session-scope pool: the GUC carries the session CREDENTIAL, not a label. */
function sessionAdapter(token: string) {
  return adapterFor(`-c%20app.session_id%3D${encodeURIComponent(token)}`, `session:${token}`);
}

/** Storefront-scope pool: the GUC carries the slug, resolved DB-side. */
function storeAdapter(slug: string) {
  return adapterFor(`-c%20app.store_slug%3D${encodeURIComponent(slug)}`, `slug:${slug}`);
}

type ScopeContext = { session?: string; slug?: string; userId?: string | null };
const scopeStorage = new AsyncLocalStorage<ScopeContext>();

const g = globalThis as unknown as {
  __sanadBase?: PrismaClient;
  __sanadBasePool?: PgPool;
  __sanadAuth?: PrismaClient;
  __sanadAuthPool?: PgPool;
  __sanadScopeCache?: Map<string, PrismaClient>;
  __sanadScopePools?: ScopePools;
  __sanadScopeStorage?: AsyncLocalStorage<ScopeContext>;
};

if (!g.__sanadScopeStorage) g.__sanadScopeStorage = scopeStorage;
const storage = g.__sanadScopeStorage;

if (!g.__sanadScopePools) g.__sanadScopePools = new ScopePools();
const scopePools = g.__sanadScopePools;

if (!g.__sanadBase) {
  const { adapter, pool } = adapterFor();
  g.__sanadBase = new PrismaClient({ adapter });
  g.__sanadBasePool = pool;
}
const base: PrismaClient = g.__sanadBase;

const scopeCache: Map<string, PrismaClient> =
  g.__sanadScopeCache ?? new Map<string, PrismaClient>();
g.__sanadScopeCache = scopeCache;

function clientFor(ctx: { session?: string; slug?: string }): PrismaClient {
  const key = ctx.session ? `session:${ctx.session}` : ctx.slug ? `slug:${ctx.slug}` : null;
  if (!key) return base;
  const cached = scopeCache.get(key);
  if (cached) {
    scopeCache.delete(key);
    scopeCache.set(key, cached);
    return cached;
  }
  const { adapter } = ctx.session ? sessionAdapter(ctx.session) : storeAdapter(ctx.slug!);
  const client = new PrismaClient({ adapter });
  // Evict only the reference. A caller can still hold a pending transaction
  // or a lazy PrismaPromise. Physical connections live in ScopePools.
  if (scopeCache.size >= MAX_SCOPES) scopeCache.delete(scopeCache.keys().next().value!);
  scopeCache.set(key, client);
  return client;
}

/**
 * Parse SANAD_DB_SCOPE for tests/build: `session:<token>` mints the
 * session-bound plane; `slug:<slug>` the storefront plane. The legacy '*'
 * label is deliberately NOT accepted — platform authority must come from a
 * verified platform session (DB-resolved), never from an env label.
 */
export function parseStaticScope(raw: string | undefined): { session?: string; slug?: string } {
  if (!raw) return {};
  if (raw.startsWith('session:')) return { session: raw.slice('session:'.length) };
  if (raw.startsWith('slug:')) return { slug: raw.slice('slug:'.length) };
  throw new Error(`SANAD_DB_SCOPE must be 'session:<token>' or 'slug:<slug>' (got a non-credential scope; the '*' tenant label is no longer accepted)`);
}

function currentScope(): ScopeContext {
  return (
    storage.getStore() ?? {
      ...parseStaticScope(process.env.SANAD_DB_SCOPE),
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
  return storage.run({ session: undefined, slug: undefined, userId: null }, fn);
}

/**
 * Bind the current request context to a VERIFIED SESSION (the cookie token).
 * The DB derives tenant/role from the Session row — the app cannot widen it.
 */
export function bindSessionScope(token: string, userId?: string | null): void {
  const ctx = storage.getStore();
  if (ctx) {
    ctx.session = token;
    ctx.slug = undefined;
    ctx.userId = userId ?? null;
    return;
  }
  storage.enterWith({ session: token, userId: userId ?? null });
}

/** Bind the current request context to a storefront slug (public plane). */
export function bindStoreScope(slug: string): void {
  const ctx = storage.getStore();
  if (ctx) {
    ctx.slug = slug;
    ctx.session = undefined;
    return;
  }
  storage.enterWith({ slug });
}

/**
 * Unscoped client (no credential GUCs): reserved for the SECURITY DEFINER
 * calls and public-reference reads. Tenant-scoped tables are DENIED for this
 * client — by design (fail-closed).
 */
export const unscopedClient: PrismaClient = base;

/** Session-bound client (explicit escape hatch for multi-session work). */
export function sessionClient(token: string): PrismaClient {
  return clientFor({ session: token });
}

/** Storefront-bound client (public catalog / guest commerce plane). */
export function storeClient(slug: string): PrismaClient {
  return clientFor({ slug: slug });
}

/**
 * Authenticator plane (F-AUDIT-06): dedicated login identity holding ONLY
 * sanad_auth_lookup_user_by_email + sanad_auth_session_create. Fail-closed
 * when SANAD_AUTH_DATABASE_URL is absent — the app never silently substitutes
 * the application identity for the authenticator one.
 */
export function authClient(): PrismaClient {
  if (!g.__sanadAuth) {
    const url = process.env.SANAD_AUTH_DATABASE_URL;
    if (!url) {
      throw new Error('SANAD_AUTH_DATABASE_URL missing: the authenticator-plane credentials must be configured (fail-closed, F-AUDIT-06)');
    }
    const pool = new (require('pg').Pool)({
      connectionString: url,
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      statement_timeout: 15000,
    });
    g.__sanadAuth = new PrismaClient({ adapter: new PrismaPg(pool) });
    g.__sanadAuthPool = pool as PgPool;
  }
  return g.__sanadAuth;
}

/** Disconnect every pooled client (shutdown hygiene, RLS-03). */
export async function disposeAllClients(): Promise<void> {
  const clients = [base, ...(g.__sanadAuth ? [g.__sanadAuth] : []), ...scopeCache.values()];
  scopeCache.clear();
  await Promise.allSettled(clients.map((c) => c.$disconnect()));
  const pools: PgPool[] = [
    ...(g.__sanadBasePool ? [g.__sanadBasePool] : []),
    ...(g.__sanadAuthPool ? [g.__sanadAuthPool] : []),

  ];
  await Promise.allSettled([scopePools.end(), ...pools.map((p) => p.end())]);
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
    const client = clientFor(currentScope());
    const v = Reflect.get(client as unknown as PrismaModelAccess, prop) as unknown;
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(client) : v;
  },
}) as PrismaClient;

export default prisma;
