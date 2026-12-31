'use client';

import { useRouter } from 'next/navigation';

export default function LocaleSwitcherClient({ locale, className }: { locale?: 'ar' | 'en'; className?: string }) {
  const router = useRouter();
  function switchLocale() {
    const next = (locale ?? (document.documentElement.lang === 'en' ? 'en' : 'ar')) === 'en' ? 'ar' : 'en';
    document.cookie = `sanad_locale=${next};path=/;max-age=31536000`;
    // Full reload so every server + client component re-reads the locale (client dicts are resolved once per mount)
    router.refresh();
    setTimeout(() => window.location.reload(), 50);
  }
  return (
    <button onClick={switchLocale} className={className ?? 'chip'} aria-label={`Switch language — ${locale === 'en' ? 'العربية' : 'English'}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M12 21a9 9 0 110-18 9 9 0 010 18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z" stroke="currentColor" strokeWidth="1.4"/></svg>
      <span>{locale === 'en' ? 'العربية' : 'English'}</span>
    </button>
  );
}
