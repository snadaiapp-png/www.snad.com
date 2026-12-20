'use client';

import { useEffect, useRef, useState } from 'react';
import { apiFetch, errCode, type ApiError } from '@/lib/client/api';

/** Small toast/flash system */
type Toast = { id: number; text: string; tone: 'ok' | 'err' };
let pushToast: ((text: string, tone?: 'ok' | 'err') => void) | null = null;

export function toast(text: string, tone: 'ok' | 'err' = 'ok') {
  pushToast?.(text, tone);
}

export function ToastHost() {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    pushToast = (text, tone = 'ok') => {
      const id = ++seq.current;
      setItems((prev) => [...prev, { id, text, tone }]);
      setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 3800);
    };
    return () => { pushToast = null; };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4" role="status" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto rounded-lg px-4 py-2.5 text-sm font-bold text-white shadow-lg ${
            t.tone === 'ok' ? 'bg-sanad-600' : 'bg-[#b3372f]'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

export { apiFetch, errCode };
export type { ApiError };
