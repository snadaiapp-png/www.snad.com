'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[app] runtime error:', error);
  }, [error]);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4 text-center">
      <p className="num text-7xl font-black text-[#b3372f]">500</p>
      <h1 className="mt-4 text-2xl font-black text-ink-900" dir="rtl">حدث خطأ غير متوقع / Unexpected error</h1>
      <p className="mt-2 max-w-sm text-sm text-ink-700/70">الرجاء إعادة المحاولة — Please try again.</p>
      <div className="mt-6 flex gap-3">
        <button className="btn-primary" onClick={reset}>إعادة المحاولة / Retry</button>
        <Link href="/" className="btn-ghost">الرئيسية / Home</Link>
      </div>
    </div>
  );
}
