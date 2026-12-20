'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Offer countdown (§11) — anchored to SERVER time (endsAt + serverTime captured
 * at mount; drift corrected). When it hits zero it stays zero — no auto-restart,
 * no fake scarcity. The parent refetches authoritative state on expiry.
 */
export default function Countdown({ endsAt, serverTime, rtl, compact, className, onExpired }: {
  endsAt: string;
  serverTime?: string;
  rtl: boolean;
  compact?: boolean;
  className?: string;
  onExpired?: () => void;
}) {
  const offsetRef = useRef(0);
  const [now, setNow] = useState<number | null>(null);
  const expiredRef = useRef(false);

  useMemo(() => {
    const server = serverTime ? Date.parse(serverTime) : Date.now();
    offsetRef.current = server - Date.now();
  }, [serverTime, endsAt]);

  useEffect(() => {
    setNow(Date.now() + offsetRef.current);
    const t = setInterval(() => setNow(Date.now() + offsetRef.current), 1000);
    return () => clearInterval(t);
  }, [endsAt]);

  useEffect(() => {
    if (now != null && !expiredRef.current) {
      const end = Date.parse(endsAt);
      if (now >= end) { expiredRef.current = true; onExpired?.(); }
    }
  }, [now, endsAt, onExpired]);

  const end = Date.parse(endsAt);
  if (!endsAt || Number.isNaN(end)) return null;
  const remaining = Math.max(0, end - (now ?? end));

  if (remaining <= 0) {
    return (
      <p className={className} style={{ color: 'var(--store-offer, #dc2626)' }}>
        <span className="text-xs font-black">{rtl ? 'انتهى العرض — السعر حسب القواعد المعتمدة' : 'Offer ended — standard price applies'}</span>
      </p>
    );
  }

  const d = Math.floor(remaining / 86400000);
  const h = Math.floor((remaining % 86400000) / 3600000);
  const m = Math.floor((remaining % 3600000) / 60000);
  const s = Math.floor((remaining % 60000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <p className={className} aria-live="off" style={{ color: 'var(--store-offer, #dc2626)' }}>
      <span className="font-black" style={{ animation: 'cd-pulse 2s infinite' }}>
        {compact
          ? `${d > 0 ? `${d}:` : ''}${pad(h)}:${pad(m)}:${pad(s)}`
          : `${rtl ? 'ينتهي خلال' : 'Ends in'} ${d > 0 ? `${d} ${rtl ? 'يوم' : 'd'} ` : ''}${pad(h)}:${pad(m)}:${pad(s)}`}
      </span>
      {!compact && <span className="ms-1 text-[10px] text-ink-400">{rtl ? '(توقيت الخادم)' : '(server time)'}</span>}
    </p>
  );
}
