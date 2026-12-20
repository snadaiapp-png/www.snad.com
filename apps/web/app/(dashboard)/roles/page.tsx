'use client';

import { useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { PERMISSIONS, permissionsFor } from '@/lib/security/permissions';
import { ErrorState, TableSkeleton } from '@/components/ui/primitives';

const ROLES = ['OWNER', 'MANAGER', 'SALES', 'SUPPORT', 'PLATFORM_ADMIN'];

export default function RolesPage() {
  const { d } = useDict();
  const meta = useSessionMeta();
  const canView = hasPerm(meta, 'roles.view');
  const [ready, setReady] = useState(false);

  useEffect(() => { setReady(true); }, []);

  if (!canView && ready) return <div className="card"><ErrorState message={d.errors['403']} /></div>;
  if (!ready) return <div className="card"><TableSkeleton rows={8} cols={5} /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.roles.title}</h1>
        <p className="page-sub">{d.roles.sub}</p>
      </div>

      <div className="card overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>{d.roles.perm}</th>
              {ROLES.map((r) => <th key={r} className="text-center">{(d.roles as unknown as Record<string, string>)[`role${r}`]}</th>)}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((perm) => (
              <tr key={perm}>
                <td className="num text-xs font-bold" dir="ltr">{perm}</td>
                {ROLES.map((role) => {
                  const allowed = permissionsFor(role).includes(perm);
                  return (
                    <td key={role} className="text-center">
                      {allowed ? (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-label={d.roles.allowed} className="mx-auto text-sanad-600"><path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/></svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-label={d.roles.denied} className="mx-auto text-ink-700/30"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/></svg>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
