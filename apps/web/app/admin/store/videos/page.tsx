import { getSessionUser } from '@/lib/auth/session';
import VideosClient from '@/components/admin/store/videos-client';

export default async function VideosPage() {
  const user = await getSessionUser();
  return <VideosClient rtl={user?.locale !== 'en'} />;
}
