import { cookies } from 'next/headers';
import { dirOf, type Locale } from '@/lib/i18n';

export const LOCALE_COOKIE_LABEL = 'sanad_locale';

export { dirOf };

export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  return store.get(LOCALE_COOKIE_LABEL)?.value === 'en' ? 'en' : 'ar';
}

export async function getDict() {
  const locale = await getLocale();
  const { getDict } = await import('@/lib/i18n');
  return { locale, dir: dirOf(locale), d: getDict(locale) };
}
