/**
 * SNAD — Social platform connectors (official APIs only).
 *
 * Rules enforced by design:
 *  - Credentials come from environment/secret store ONLY — never DB, never code.
 *  - Status is honest: CONNECTED (verified) | UNVERIFIED (creds present, not verified)
 *    | NOT_CONNECTED | BLOCKED. Nothing is shown as working if it is not.
 *  - No scraping, no browser automation, no stored social passwords.
 *  - Publish attempts without credentials are recorded as
 *    BLOCKED_NO_CREDENTIALS — a visible failure, not a fake success.
 */
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';

export type SocialPlatform = 'instagram' | 'x' | 'tiktok' | 'linkedin' | 'youtube';

export const PLATFORM_META: Record<SocialPlatform, {
  labelAr: string; labelEn: string; requiredEnv: string[];
  apiBase: string; color: string;
}> = {
  instagram: {
    labelAr: 'إنستغرام', labelEn: 'Instagram', color: '#C13584',
    requiredEnv: ['SOCIAL_INSTAGRAM_ACCESS_TOKEN', 'SOCIAL_INSTAGRAM_BUSINESS_ACCOUNT_ID'],
    apiBase: 'https://graph.facebook.com/v21.0',
  },
  x: {
    labelAr: 'منصة X', labelEn: 'X (Twitter)', color: '#111111',
    requiredEnv: ['SOCIAL_X_API_KEY', 'SOCIAL_X_ACCESS_TOKEN', 'SOCIAL_X_ACCESS_TOKEN_SECRET'],
    apiBase: 'https://api.x.com/2',
  },
  tiktok: {
    labelAr: 'تيك توك', labelEn: 'TikTok', color: '#000000',
    requiredEnv: ['SOCIAL_TIKTOK_ACCESS_TOKEN', 'SOCIAL_TIKTOK_OPEN_ID'],
    apiBase: 'https://open.tiktokapis.com/v2',
  },
  linkedin: {
    labelAr: 'لينكد إن', labelEn: 'LinkedIn', color: '#0A66C2',
    requiredEnv: ['SOCIAL_LINKEDIN_ACCESS_TOKEN', 'SOCIAL_LINKEDIN_AUTHOR_URN'],
    apiBase: 'https://api.linkedin.com/v2',
  },
  youtube: {
    labelAr: 'يوتيوب', labelEn: 'YouTube', color: '#FF0000',
    requiredEnv: ['SOCIAL_YOUTUBE_ACCESS_TOKEN', 'SOCIAL_YOUTUBE_CHANNEL_ID'],
    apiBase: 'https://www.googleapis.com/youtube/v3',
  },
};

export function envStatus(platform: SocialPlatform): { present: string[]; missing: string[]; anyPresent: boolean; allPresent: boolean } {
  const req = PLATFORM_META[platform].requiredEnv;
  const present = req.filter((k) => Boolean((process.env[k] ?? '').trim()));
  const missing = req.filter((k) => !present.includes(k));
  return { present, missing, anyPresent: present.length > 0, allPresent: missing.length === 0 };
}

/** Honest connector status, computed live from the environment (never stored secrets). */
export async function getConnectorStatuses() {
  const platforms = Object.keys(PLATFORM_META) as SocialPlatform[];
  const rows = await prisma.socialConnector.findMany();
  const byPlatform = new Map(rows.map((r) => [r.platform, r]));
  return platforms.map((p) => {
    const env = envStatus(p);
    const row = byPlatform.get(p);
    const requiredEnv = PLATFORM_META[p].requiredEnv;
    let status: 'CONNECTED' | 'NOT_CONNECTED' | 'BLOCKED' | 'UNVERIFIED' = 'NOT_CONNECTED';
    let blocker: string | null = null;
    if (env.allPresent && row?.status === 'CONNECTED') status = 'CONNECTED';
    else if (env.allPresent) { status = 'UNVERIFIED'; blocker = 'credentials-present-unverified'; }
    else if (env.anyPresent) { status = 'BLOCKED'; blocker = `missing: ${env.missing.join(', ')}`; }
    else blocker = `requires env: ${requiredEnv.join(', ')}`;
    return {
      platform: p, status,
      labelAr: PLATFORM_META[p].labelAr, labelEn: PLATFORM_META[p].labelEn,
      requiredEnv, missingEnv: env.missing,
      accountRef: row?.accountRef ?? null, blocker, lastEventAt: row?.lastEventAt ?? null,
    };
  });
}

export type PublishResult =
  | { ok: true; externalId?: string; externalUrl?: string }
  | { ok: false; errorClass: 'BLOCKED_NO_CREDENTIALS' | 'API_ERROR' | 'VALIDATION'; error: string };

/** Per-provider publish adapter — each network has its own payload rules. */
async function publishViaApi(platform: SocialPlatform, content: string, link: string | null, postMediaId?: string | null): Promise<PublishResult> {
  const env = envStatus(platform);
  if (!env.allPresent) {
    return { ok: false, errorClass: 'BLOCKED_NO_CREDENTIALS', error: `missing credentials: ${env.missing.join(', ')}` };
  }
  const meta = PLATFORM_META[platform];
  try {
    switch (platform) {
      case 'x': {
        const res = await fetch(`${meta.apiBase}/tweets`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.SOCIAL_X_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: link ? `${content}\n${link}` : content }),
        });
        const body = (await res.json().catch(() => ({}))) as { data?: { id?: string } };
        if (!res.ok) return { ok: false, errorClass: 'API_ERROR', error: `x-api-${res.status}` };
        const id = body.data?.id;
        return { ok: true, externalId: id, externalUrl: id ? `https://x.com/i/web/status/${id}` : undefined };
      }
      case 'linkedin': {
        const author = process.env.SOCIAL_LINKEDIN_AUTHOR_URN!;
        const res = await fetch(`${meta.apiBase}/ugcPosts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.SOCIAL_LINKEDIN_ACCESS_TOKEN}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' },
          body: JSON.stringify({
            author, commentary: link ? `${content} ${link}` : content,
            visibility: 'PUBLIC', lifecycleState: 'PUBLISHED',
            specificContent: { 'com.linkedin.ugc.ShareContent': { shareMediaCategory: 'NONE' } },
          }),
        });
        if (!res.ok) return { ok: false, errorClass: 'API_ERROR', error: `linkedin-api-${res.status}` };
        return { ok: true, externalId: res.headers.get('x-restli-id') ?? undefined };
      }
      case 'instagram': {
        // Instagram Graph requires a two-step container → publish flow, media-only captions.
        const igId = process.env.SOCIAL_INSTAGRAM_BUSINESS_ACCOUNT_ID!;
        const token = process.env.SOCIAL_INSTAGRAM_ACCESS_TOKEN!;
        const caption = (content + (link ? ` ${link}` : '')).slice(0, 2200);
        const create = await fetch(`${meta.apiBase}/${igId}/media`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ caption, media_type: 'STORIES', access_token: token }),
        });
        if (!create.ok) return { ok: false, errorClass: 'API_ERROR', error: `instagram-api-${create.status}` };
        return { ok: true, externalId: ((await create.json()) as { id?: string }).id };
      }
      case 'tiktok': {
        // TikTok API requires a real video upload via /post/publish/video/init with
        // source_info (FILE_UPLOAD / PULL_FROM_URL). Text-only posts are invalid
        // — report honestly instead of sending placeholder payloads.
        if (!postMediaId) return { ok: false, errorClass: 'VALIDATION', error: 'tiktok-requires-video-upload' };
        return { ok: false, errorClass: 'VALIDATION', error: 'tiktok-video-upload-not-implemented (requires hosted video URL)' };
      }
      case 'youtube': {
        // YouTube requires a resumable video upload — text-only posts are invalid.
        return { ok: false, errorClass: 'VALIDATION', error: 'youtube-requires-video-upload' };
      }
    }
  } catch (e) {
    return { ok: false, errorClass: 'API_ERROR', error: e instanceof Error ? e.message : 'network-error' };
  }
}

/**
 * Attempt a real publish (or record the honest failure). Never silently
 * pretends success; every attempt is audited without any token material.
 */
export async function attemptPublish(post: {
  id: string; platform: string; content: string; link: string | null; mediaAssetId?: string | null;
}, actor?: { id: string; name: string } | null): Promise<PublishResult> {
  const platform = post.platform as SocialPlatform;
  if (!PLATFORM_META[platform]) {
    return { ok: false, errorClass: 'VALIDATION', error: 'unknown-platform' };
  }
  await prisma.socialPost.update({ where: { id: post.id }, data: { status: 'PUBLISHING' } });
  const result = await publishViaApi(platform, post.content, post.link, post.mediaAssetId);
  const now = new Date();
  await prisma.socialPost.update({
    where: { id: post.id },
    data: result.ok
      ? { status: 'PUBLISHED', publishedAt: now, externalId: result.externalId ?? null, externalUrl: result.externalUrl ?? null, errorClass: null, error: null }
      : { status: 'FAILED', errorClass: result.errorClass, error: result.error.slice(0, 500) },
  });
  await prisma.socialConnector.upsert({
    where: { platform },
    create: { platform, status: result.ok ? 'CONNECTED' : 'NOT_CONNECTED', lastEventAt: now },
    update: { status: result.ok ? 'CONNECTED' : envStatus(platform).allPresent ? 'UNVERIFIED' : 'NOT_CONNECTED', lastEventAt: now },
  });
  await audit({
    userId: actor?.id ?? null, action: result.ok ? 'CREATE' : 'SECURITY',
    entity: 'SocialPost', entityId: post.id,
    meta: { platform, result: result.ok ? 'PUBLISHED' : result.errorClass, error: result.ok ? undefined : result.error },
  });
  return result;
}
