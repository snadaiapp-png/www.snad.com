import { Pool, type PoolClient, type PoolConfig } from 'pg';

// Physical connections never move between credentials. Only idle pools can
// make room for another scope. A retained Prisma delegate can safely reopen
// its own pool, even after its old entry was evicted.
export const MAX_SCOPES = 12;
export const PER_SCOPE = 2;
const WAIT_MS = 5_000;

export class ScopePools {
  private readonly pools = new Map<string, Pool>();
  private readonly draining = new Set<Promise<void>>();
  private closed = false;

  private retire(key: string, pool: Pool) {
    this.pools.delete(key);
    const end = pool.end().finally(() => this.draining.delete(end));
    this.draining.add(end);
    return end;
  }

  async acquire(key: string, config: PoolConfig): Promise<PoolClient> {
    const deadline = Date.now() + WAIT_MS;
    while (!this.closed) {
      const existing = this.pools.get(key);
      if (existing) {
        this.pools.delete(key);
        this.pools.set(key, existing);
        return existing.connect();
      }
      if (this.pools.size + this.draining.size < MAX_SCOPES) {
        const pool = new Pool({ ...config, max: PER_SCOPE, idleTimeoutMillis: 2_000 });
        this.pools.set(key, pool);
        pool.on('error', () => console.error('Scoped database connection lost'));
        pool.on('remove', () => {
          if (pool.totalCount === 0 && pool.waitingCount === 0 && this.pools.get(key) === pool) {
            void this.retire(key, pool);
          }
        });
        return pool.connect();
      }
      if (Date.now() >= deadline) throw new Error('Scoped database capacity timeout');
      const idle = [...this.pools].find(([, p]) => p.waitingCount === 0 && p.idleCount === p.totalCount);
      if (idle) await this.retire(...idle);
      else await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error('Scoped database pools closed');
  }

  async end() {
    this.closed = true;
    for (const [key, pool] of this.pools) this.retire(key, pool);
    await Promise.all([...this.draining]);
  }
}

// pg.Pool.query uses callback checkout, Prisma transactions use the Promise
// overload. Both receive a real client whose release belongs to its own pool.
export class ScopeHandle extends Pool {
  constructor(registry: ScopePools, key: string, config: PoolConfig) {
    super(config);
    type Callback = (error: Error | undefined, client: PoolClient | undefined, done: PoolClient['release']) => void;
    this.connect = ((cb?: Callback) => {
      const pending = registry.acquire(key, config);
      if (!cb) return pending;
      void pending.then(
        client => cb(undefined, client, client.release),
        error => cb(error, undefined, () => {}),
      );
    }) as Pool['connect'];
  }
}
