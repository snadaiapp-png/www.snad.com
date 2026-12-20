import Link from 'next/link';
import { getDict } from '@/lib/locale-server';

export default async function NotFound() {
  const { d, locale } = await getDict();
  const rtl = locale === 'ar';
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4 text-center">
      <p className="num text-7xl font-black text-sanad-600">404</p>
      <h1 className="mt-4 text-2xl font-black text-ink-900">{d.errors.title404}</h1>
      <p className="mt-2 max-w-sm text-sm text-ink-700/70">{d.errors.sub404}</p>
      <div className="mt-6 flex gap-3">
        <Link href="/" className="btn-ghost">{d.errors.goHome}</Link>
        <Link href="/dashboard" className="btn-primary">{d.errors.goDashboard}</Link>
      </div>
      <p className="tiny-note mt-8">{rtl ? 'رمز الخطأ: NOT_FOUND' : 'Error code: NOT_FOUND'}</p>
    </div>
  );
}
