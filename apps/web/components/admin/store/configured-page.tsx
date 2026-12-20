import { getSessionUser } from '@/lib/auth/session';
import CrudModule from '@/components/admin/store/crud-module';

/** Config-driven simple modules — passes a serializable config KEY (never functions) across the RSC boundary. */
export default async function ConfiguredStorePage({ configKey }: { configKey: string }) {
  const user = await getSessionUser();
  return <CrudModule configKey={configKey} rtl={user?.locale !== 'en'} />;
}
