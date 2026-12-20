'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { ErrorState, TableSkeleton } from '@/components/ui/primitives';

type Matrix = {
  permissions: string[];
  roles: { role: string; labelAr: string; labelEn: string; permissions: string[] }[];
};

export default function RolesClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<Matrix | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await apiFetch<Matrix>('/api/v1/admin/roles')); }
    catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{ac.rolesTitle}</h1>
        <p className="page-sub">{ac.rolesSub}</p>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={10} cols={6} /></div>
        : (
          <div className="card overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Permission</th>
                  {data.roles.map((r) => (
                    <th key={r.role} className="text-center">{locale === 'ar' ? r.labelAr : r.labelEn}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.permissions.map((p) => (
                  <tr key={p}>
                    <td className="num text-xs" dir="ltr">{p}</td>
                    {data.roles.map((r) => (
                      <td key={r.role} className="text-center">
                        {r.permissions.includes(p)
                          ? <span className="text-sanad-600" aria-label="allowed">✓</span>
                          : <span className="text-ink-700/25" aria-label="denied">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}
