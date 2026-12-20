'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { dict, type Dict, type Locale } from '@/lib/i18n';

const LocaleContext = createContext<Locale>('ar');

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** SSR-safe dictionary hook: locale is provided by the server root layout. */
export function useDict(): { d: Dict; locale: Locale } {
  const locale = useContext(LocaleContext);
  return { d: dict[locale], locale };
}
