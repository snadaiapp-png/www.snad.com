'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type EmailStatus = {
  provider: string; senderName: string; senderEmail: string; replyTo: string; adminInbox: string;
  connection: { status: string; error: string | null };
  lastSuccessfulSend: string | null;
  lastError: { at: string; error: string | null } | null;
  failedCount: number;
  deliveries: { id: string; templateKey: string; toEmail: string; status: string; error: string | null; createdAt: string }[];
  requiredEnv: string[];
  helpNote: string;
};
type Template = { key: string; subjectAr: string; subjectEn: string; bodyHtml: string; enabled: boolean; updatedAt: string | null; custom: boolean };

export default function EmailClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [editing, setEditing] = useState<Template | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setStatus(await apiFetch<EmailStatus>('/api/v1/admin/email'));
      const t = await apiFetch<{ items: Template[] }>('/api/v1/admin/email/templates');
      setTemplates(t.items);
    } catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function testSend() {
    setBusy(true);
    try {
      const res = await apiFetch<{ status: string; error?: string }>('/api/v1/admin/email/test', {
        method: 'POST', body: JSON.stringify({ toEmail: testTo }),
      });
      toast(res.status === 'SENT' ? ac.testOk : `${res.status}: ${res.error ?? ''}`, res.status === 'SENT' ? 'ok' : 'err');
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function saveTemplate() {
    if (!editing) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/email/templates', {
        method: 'PUT',
        body: JSON.stringify({ key: editing.key, subjectAr: editing.subjectAr, subjectEn: editing.subjectEn, bodyHtml: editing.bodyHtml, enabled: editing.enabled }),
      });
      toast(ac.templateSaved);
      setEditing(null);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  const connBadge = (s: string) => (s === 'CONNECTED' ? 'green' : s === 'NOT_CONNECTED' ? 'amber' : 'blue') as 'green' | 'amber' | 'blue';
  const connLabel = (s: string) => ({ CONNECTED: ac.connected, NOT_CONNECTED: ac.notConnected, UNVERIFIED: ac.unverified }[s] ?? s);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{ac.emailTitle}</h1>
        <p className="page-sub">{ac.emailSub}</p>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !status ? <div className="card"><TableSkeleton rows={6} cols={4} /></div>
        : (
          <>
            <section className="card">
              <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.connectionStatus}</h2></div>
              <div className="grid gap-4 px-5 py-4 md:grid-cols-2">
                <div className="space-y-2 text-sm">
                  <p><span className="text-ink-700/60">{ac.provider}:</span> <strong className="num">{status.provider}</strong> <Badge tone={connBadge(status.connection.status)}>{connLabel(status.connection.status)}</Badge></p>
                  <p><span className="text-ink-700/60">{ac.senderName}:</span> <strong>{status.senderName}</strong></p>
                  <p dir="ltr"><span className="text-ink-700/60">{ac.senderEmail}:</span> <strong>{status.senderEmail}</strong></p>
                  <p dir="ltr"><span className="text-ink-700/60">{ac.replyTo}:</span> <strong>{status.replyTo}</strong></p>
                  <p dir="ltr" className="rounded-lg bg-sanad-50 px-3 py-2 font-bold text-sanad-700">{status.adminInbox}</p>
                  <p className="tiny-note">{ac.contactEmailNote}</p>
                </div>
                <div className="space-y-2 text-sm">
                  <p><span className="text-ink-700/60">{ac.lastSuccessfulSend}:</span> {status.lastSuccessfulSend ? dateTimeStr(status.lastSuccessfulSend, locale) : '—'}</p>
                  <p><span className="text-ink-700/60">{ac.lastError}:</span> {status.lastError ? <span className="num text-xs" dir="ltr">{status.lastError.error}</span> : '—'}</p>
                  <div>
                    <p className="label">{ac.requiredEnv}</p>
                    <div className="flex flex-wrap gap-1">
                      {status.requiredEnv.map((k) => <code key={k} className="num rounded bg-ink-100 px-2 py-0.5 text-[10px]" dir="ltr">{k}</code>)}
                    </div>
                  </div>
                  <p className="tiny-note">{ac.secretNote}</p>
                  <p className="tiny-note">{status.helpNote}</p>
                  <div className="flex items-end gap-2 pt-2">
                    <Field label={ac.testTo}><input className="input w-64" dir="ltr" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" /></Field>
                    <button className="btn-primary btn-sm mb-0.5" disabled={busy || !testTo.includes('@')} onClick={testSend}>{ac.testSend}</button>
                  </div>
                </div>
              </div>
            </section>

            <section className="card">
              <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.templatesTitle}</h2></div>
              {!templates ? <TableSkeleton rows={3} cols={4} /> : templates.length === 0 ? <EmptyState title={d.states.empty} /> : (
                <table className="tbl">
                  <thead><tr><th>Key</th><th>{ac.titleAr}</th><th>{d.common.status}</th><th className="text-end">{d.common.actions}</th></tr></thead>
                  <tbody>
                    {templates.map((t) => (
                      <tr key={t.key}>
                        <td className="num text-xs" dir="ltr">{t.key}</td>
                        <td className="font-bold">{t.subjectAr}</td>
                        <td><Badge tone={t.enabled ? 'green' : 'gray'}>{t.enabled ? ac.templateEnabled : 'OFF'}</Badge></td>
                        <td className="text-end">
                          <button className="btn-ghost btn-sm" onClick={() => setEditing(t)}>{ac.editTemplate}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="card">
              <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.publishingHistory}</h2></div>
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th>Template</th><th>To</th><th>{d.common.status}</th><th className="text-end">{ac.auditTime}</th></tr></thead>
                  <tbody>
                    {status.deliveries.map((dl) => (
                      <tr key={dl.id}>
                        <td className="num text-xs" dir="ltr">{dl.templateKey}</td>
                        <td className="text-xs" dir="ltr">{dl.toEmail}</td>
                        <td>
                          <Badge tone={dl.status === 'SENT' ? 'green' : dl.status === 'FAILED' ? 'red' : 'amber'}>{dl.status}</Badge>
                          {dl.error ? <p className="num text-[10px] text-ink-700/50" dir="ltr">{dl.error}</p> : null}
                        </td>
                        <td className="text-end text-xs text-ink-700/60">{dateTimeStr(dl.createdAt, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

      <Dialog open={editing !== null} title={ac.editTemplate} onClose={() => setEditing(null)} wide>
        {editing ? (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={ac.titleAr}><input className="input" value={editing.subjectAr} onChange={(e) => setEditing({ ...editing, subjectAr: e.target.value })} /></Field>
              <Field label={ac.titleEn}><input className="input" value={editing.subjectEn} onChange={(e) => setEditing({ ...editing, subjectEn: e.target.value })} /></Field>
            </div>
            <Field label="HTML"><textarea className="textarea font-mono text-xs" rows={12} value={editing.bodyHtml} onChange={(e) => setEditing({ ...editing, bodyHtml: e.target.value })} dir="ltr" /></Field>
            <p className="tiny-note">{ac.secretNote} · HTML يُعقّم على الخادم قبل الحفظ</p>
            <div className="flex gap-2">
              <button className="btn-primary flex-1" disabled={busy} onClick={saveTemplate}>{d.common.save}</button>
              <button className="btn-ghost" onClick={() => setEditing(null)}>{d.common.cancel}</button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
