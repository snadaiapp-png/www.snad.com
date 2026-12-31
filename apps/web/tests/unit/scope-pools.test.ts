import { expect, it } from 'vitest';
import { sessionClient, storeClient, unscopedClient } from '@/lib/db';
import { MAX_SCOPES, PER_SCOPE } from '@/lib/scope-pools';

type Identity = { sid: string | null; slug: string | null };
const identity = (db: Pick<typeof unscopedClient, '$queryRaw'>) =>
  db.$queryRaw<Identity[]>`SELECT current_setting('app.session_id', true) AS sid,
    current_setting('app.store_slug', true) AS slug`;

it('bounds credential pools without evicting a live transaction or mixing scopes', async () => {
  const retained = sessionClient('pool-test-held');
  const expected = [{ sid: 'pool-test-held', slug: null }];
  const lazy = identity(retained);
  await retained.$transaction(async tx => {
    expect(await identity(tx)).toEqual(expected);
    for (let batch = 0; batch < 4; batch++) {
      await Promise.all(Array.from({ length: 2 * MAX_SCOPES }, async (_, i) => {
        const value = 'pool-test-' + batch + '-' + i;
        const db = i % 2 ? sessionClient(value) : storeClient(value);
        expect(await identity(db)).toEqual([i % 2
          ? { sid: value, slug: null }
          : { sid: null, slug: value }]);
      }));
      expect(await identity(tx)).toEqual(expected);
    }
    const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM pg_stat_activity
      WHERE datname = current_database() AND usename = current_user
        AND application_name = 'snad-web' AND backend_type = 'client backend'`;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(MAX_SCOPES * PER_SCOPE + 8);
  }, { timeout: 30_000 });
  expect(await lazy).toEqual(expected);
  expect(await identity(unscopedClient)).toEqual([{ sid: null, slug: null }]);
}, 40_000);
