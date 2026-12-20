'use client';

import { ReactNode } from 'react';
import { t as tr, type Dict } from '@/lib/i18n';

type DictLike = Dict | Record<string, unknown>;

export function Badge({ tone, children }: { tone: 'green' | 'blue' | 'amber' | 'red' | 'gray' | 'gold'; children: ReactNode }) {
  return <span className={`badge-${tone}`}>{children}</span>;
}

export function statusTone(status: string): 'green' | 'blue' | 'amber' | 'red' | 'gray' | 'gold' {
  switch (status) {
    case 'ACTIVE': case 'PAID': case 'DELIVERED': case 'WON': case 'ACCEPTED': case 'RESOLVED': case 'VIP': case 'QUALIFIED': case 'CONVERTED': return 'green';
    case 'NEW': case 'CONFIRMED': case 'SENT': case 'CONTACTED': case 'PENDING': case 'SHIPPED': return 'blue';
    case 'UNPAID': case 'DRAFT': case 'MEDIUM': case 'DISCOVERY': case 'PROPOSAL': case 'NEGOTIATION': case 'WAIT': return 'amber';
    case 'OVERDUE': case 'URGENT': case 'HIGH': case 'LOST': case 'REJECTED': case 'INACTIVE': case 'SUSPENDED': return 'red';
    case 'ARCHIVED': case 'CLOSED': case 'CANCELLED': case 'LOW': case 'DRAFTS': return 'gray';
    default: return 'gray';
  }
}

export function StatusBadge({ status, prefix, d }: { status: string; prefix?: string; d: DictLike }) {
  const label = prefix ? tr(d as Dict, `${prefix}${status}`) : status;
  return <Badge tone={statusTone(status)}>{label}</Badge>;
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <svg width="42" height="42" viewBox="0 0 24 24" fill="none" aria-hidden className="text-ink-700/25">
        <path d="M3 13h4l2 3h6l2-3h4M3 13l2-7h14l2 7M3 13v6h18v-6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      <p className="text-sm font-bold text-ink-700">{title}</p>
      {hint ? <p className="max-w-xs text-xs text-ink-700/60">{hint}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry, retryLabel }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <p className="text-sm font-bold text-[#b3372f]">{message}</p>
      {onRetry ? <button className="btn-ghost btn-sm" onClick={onRetry}>{retryLabel}</button> : null}
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="p-4" role="status" aria-busy="true">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3 py-2.5">
          {Array.from({ length: cols }).map((_, c) => (
            <div key={c} className="skeleton h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Dialog({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="dialog-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`dialog-panel ${wide ? 'max-w-2xl' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-ink-900">{title}</h3>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage, labels }: {
  page: number; pageSize: number; total: number;
  onPage: (p: number) => void;
  labels: { prev: string; next: string; showing: string; of: string; results: string };
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 px-4 py-3">
      <p className="tiny-note">{labels.showing} {from}–{to} {labels.of} {total} {labels.results}</p>
      <div className="flex items-center gap-2">
        <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>{labels.prev}</button>
        <span className="tiny-note num">{page} / {pages}</span>
        <button className="btn-ghost btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>{labels.next}</button>
      </div>
    </div>
  );
}

export function KpiCard({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'ok' | 'warn' | 'err' }) {
  const color = tone === 'err' ? 'text-[#b3372f]' : tone === 'warn' ? 'text-amber-700' : tone === 'ok' ? 'text-sanad-700' : 'text-ink-900';
  return (
    <div className="card-p">
      <p className="text-xs font-bold uppercase tracking-wide text-ink-700/60">{label}</p>
      <p className={`kpi-value mt-2 num ${color}`}>{value}</p>
      {hint ? <p className="tiny-note mt-1">{hint}</p> : null}
    </div>
  );
}
