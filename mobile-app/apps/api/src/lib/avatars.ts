import { createHash } from "node:crypto";
import { resolvePublicMediaUrl } from "./media.js";
import { redisDel, redisGetString, redisMGetStrings, redisSetStringPx } from "./redis.js";

const AVATAR_PREFIX = "/api/public/avatar/";
const SIGNED_CACHE_MAX = 1000;
const OAUTH_CACHE_MAX = 1000;
const L2_SIGNED_TTL_MS = 18 * 60_000;

function avatarL2Key(relPath: string): string {
  const digest = createHash("sha256").update(relPath).digest("hex").slice(0, 28);
  return `ebry:mob:avatar:${digest}`;
}

const signedAvatarCache = new Map<string, { url: string | null; expiresAt: number }>();
const oauthAvatarCache = new Map<string, { url: string | null; expiresAt: number }>();

function setBoundedCache(
  cache: Map<string, { url: string | null; expiresAt: number }>,
  max: number,
  key: string,
  url: string | null,
  expiresAt: number,
): void {
  const now = Date.now();
  if (cache.size >= max) {
    for (const [k, v] of cache.entries()) {
      if (v.expiresAt <= now) cache.delete(k);
    }
    if (cache.size >= max) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  cache.set(key, { url, expiresAt });
}

/**
 * SEC-004 parity with Website (`src/lib/social-threads.functions.ts`):
 * Only sign objects inside the private `avatars` bucket that strictly belong to `ownerId`.
 */
export function isOwnedAvatarPath(relPath: string, ownerId: string): boolean {
  if (!relPath || relPath.includes("..") || relPath.includes("\\")) return false;
  if (!relPath.startsWith(`${ownerId}/`)) return false;
  const filename = relPath.slice(ownerId.length + 1);
  return /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|avif|gif)$/i.test(filename);
}

/**
 * Validasi path sampul profil Teras (`<ownerId>/banner-<uuid>.<ext>`),
 * selaras 1:1 dengan CHECK constraint `social_profiles.banner_path` & website.
 */
export function isOwnedBannerPath(relPath: string, ownerId: string): boolean {
  if (!relPath || relPath.includes("..") || relPath.includes("\\")) return false;
  if (!relPath.startsWith(`${ownerId}/`)) return false;
  const filename = relPath.slice(ownerId.length + 1);
  return /^banner-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp|avif)$/i.test(
    filename,
  );
}

function isStrictHttpsAvatarUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && Boolean(u.hostname);
  } catch {
    return false;
  }
}

async function fetchOAuthAvatars(admin: any, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!admin?.auth?.admin?.getUserById || userIds.length === 0) return out;

  const now = Date.now();
  const toLookup: string[] = [];

  for (const uid of userIds.slice(0, 16)) {
    const cached = oauthAvatarCache.get(uid);
    if (cached && cached.expiresAt > now) {
      if (cached.url) out.set(uid, cached.url);
    } else {
      toLookup.push(uid);
    }
  }

  if (toLookup.length > 0) {
    await Promise.all(
      toLookup.map(async (uid) => {
        try {
          const { data } = await admin.auth.admin.getUserById(uid);
          const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
          const raw =
            (typeof meta.avatar_url === "string" && meta.avatar_url) ||
            (typeof meta.picture === "string" && meta.picture) ||
            null;
          const safe = raw && isStrictHttpsAvatarUrl(raw) ? raw : null;
          setBoundedCache(oauthAvatarCache, OAUTH_CACHE_MAX, uid, safe, now + 5 * 60_000);
          if (safe) out.set(uid, safe);
        } catch {
          setBoundedCache(oauthAvatarCache, OAUTH_CACHE_MAX, uid, null, now + 60_000);
        }
      }),
    );
  }

  return out;
}

export interface AvatarResolveInput {
  userId: string;
  rawAvatarUrl?: string | null;
  storeLogoUrl?: string | null;
}

/**
 * Resolves renderable HTTPS avatar URLs for a batch of users with 100% Website parity:
 * 1. Private `avatars` bucket path (`/api/public/avatar/<uid>/<file>`) -> short-lived Supabase signed URL (30m TTL, cached 20m).
 * 2. Public catalog image proxy path (`/api/public/catalog-image/...`) -> resolved public origin URL.
 * 3. Fallback to Google/OAuth `auth.users.user_metadata.avatar_url` / `picture` (cached 5m).
 * 4. Fallback to active store `logo_url` if the user owns an active store.
 * Rejects arbitrary external URLs stored in `profiles.avatar_url` (SEC-004 anti-tracker/SSRF).
 */
export async function resolveUserAvatarMap(
  admin: any,
  entries: AvatarResolveInput[],
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  if (entries.length === 0) return result;

  const now = Date.now();
  const pathsToSign: string[] = [];
  const missingOAuthIds: string[] = [];
  const cachedSigned = new Map<string, string>();

  for (const entry of entries) {
    const raw = typeof entry.rawAvatarUrl === "string" ? entry.rawAvatarUrl.trim() : "";
    if (raw.startsWith(AVATAR_PREFIX)) {
      const relPath = raw.slice(AVATAR_PREFIX.length);
      if (isOwnedAvatarPath(relPath, entry.userId)) {
        const hit = signedAvatarCache.get(relPath);
        if (hit && hit.expiresAt > now) {
          if (hit.url) cachedSigned.set(relPath, hit.url);
          else missingOAuthIds.push(entry.userId);
        } else {
          pathsToSign.push(relPath);
        }
      } else {
        missingOAuthIds.push(entry.userId);
      }
    } else if (!raw) {
      missingOAuthIds.push(entry.userId);
    }
  }

  const freshlySigned = new Map<string, string>();
  const uniquePathsToCheck = Array.from(new Set(pathsToSign));
  const pathsMissingL2: string[] = [];

  if (uniquePathsToCheck.length > 0) {
    const remoteValues = await redisMGetStrings(uniquePathsToCheck.map(avatarL2Key));
    for (let i = 0; i < uniquePathsToCheck.length; i += 1) {
      const relPath = uniquePathsToCheck[i]!;
      const remote = remoteValues[i] ?? null;
      if (remote && isStrictHttpsAvatarUrl(remote)) {
        cachedSigned.set(relPath, remote);
        setBoundedCache(signedAvatarCache, SIGNED_CACHE_MAX, relPath, remote, now + L2_SIGNED_TTL_MS);
      } else {
        pathsMissingL2.push(relPath);
      }
    }
  }

  const [, oauthMap] = await Promise.all([
    pathsMissingL2.length > 0 && admin?.storage?.from
      ? (async () => {
          try {
            const { data: signed } = await admin.storage
              .from("avatars")
              .createSignedUrls(pathsMissingL2, 1800);
            const seen = new Set<string>();
            for (const item of (signed ?? []) as Array<{ path?: string; signedUrl?: string }>) {
              if (item.path && item.signedUrl) {
                seen.add(item.path);
                freshlySigned.set(item.path, item.signedUrl);
                setBoundedCache(
                  signedAvatarCache,
                  SIGNED_CACHE_MAX,
                  item.path,
                  item.signedUrl,
                  now + 20 * 60_000,
                );
                void redisSetStringPx(avatarL2Key(item.path), item.signedUrl, L2_SIGNED_TTL_MS);
              }
            }
            for (const p of pathsMissingL2) {
              if (!seen.has(p)) {
                setBoundedCache(signedAvatarCache, SIGNED_CACHE_MAX, p, null, now + 60_000);
              }
            }
          } catch {
            // Non-fatal: falls back to OAuth / store logo / initials
          }
        })()
      : Promise.resolve(),
    missingOAuthIds.length > 0
      ? fetchOAuthAvatars(admin, Array.from(new Set(missingOAuthIds)))
      : Promise.resolve(new Map<string, string>()),
  ]);

  for (const entry of entries) {
    const raw = typeof entry.rawAvatarUrl === "string" ? entry.rawAvatarUrl.trim() : "";
    let resolved: string | null = null;

    if (raw.startsWith(AVATAR_PREFIX)) {
      const relPath = raw.slice(AVATAR_PREFIX.length);
      if (isOwnedAvatarPath(relPath, entry.userId)) {
        resolved = freshlySigned.get(relPath) ?? cachedSigned.get(relPath) ?? null;
      }
    } else if (raw.startsWith("/api/public/catalog-image/")) {
      resolved = resolvePublicMediaUrl(raw);
    }

    if (!resolved) {
      resolved = oauthMap.get(entry.userId) ?? null;
    }
    if (!resolved && entry.storeLogoUrl) {
      resolved = resolvePublicMediaUrl(entry.storeLogoUrl);
    }

    result.set(entry.userId, resolved);
  }

  return result;
}

export async function resolveSingleUserAvatar(
  admin: any,
  userId: string,
  rawAvatarUrl?: string | null,
  storeLogoUrl?: string | null,
): Promise<string | null> {
  const map = await resolveUserAvatarMap(admin, [{ userId, rawAvatarUrl, storeLogoUrl }]);
  return map.get(userId) ?? null;
}

/**
 * Resolve signed HTTPS URL untuk gambar sampul profil Teras (`social_profiles.banner_path`)
 * dari bucket privat `avatars` dengan verifikasi kepemilikan ketat (SEC-004) + cache L1/L2.
 */
export async function resolveUserBannerUrl(
  admin: any,
  userId: string,
  rawBannerPath?: string | null,
): Promise<string | null> {
  const raw = typeof rawBannerPath === "string" ? rawBannerPath.trim() : "";
  if (!raw) return null;
  const relPath = raw.startsWith(AVATAR_PREFIX) ? raw.slice(AVATAR_PREFIX.length) : raw;
  if (!isOwnedBannerPath(relPath, userId)) return null;

  const now = Date.now();
  const hit = signedAvatarCache.get(relPath);
  if (hit && hit.expiresAt > now) {
    return hit.url;
  }

  const remote = await redisGetString(avatarL2Key(relPath));
  if (remote && isStrictHttpsAvatarUrl(remote)) {
    setBoundedCache(signedAvatarCache, SIGNED_CACHE_MAX, relPath, remote, now + L2_SIGNED_TTL_MS);
    return remote;
  }

  if (!admin?.storage?.from) return null;
  try {
    const { data: signed } = await admin.storage.from("avatars").createSignedUrls([relPath], 1800);
    const item = Array.isArray(signed) ? (signed[0] as { signedUrl?: string } | undefined) : undefined;
    if (item?.signedUrl) {
      setBoundedCache(
        signedAvatarCache,
        SIGNED_CACHE_MAX,
        relPath,
        item.signedUrl,
        now + 20 * 60_000,
      );
      void redisSetStringPx(avatarL2Key(relPath), item.signedUrl, L2_SIGNED_TTL_MS);
      return item.signedUrl;
    }
    setBoundedCache(signedAvatarCache, SIGNED_CACHE_MAX, relPath, null, now + 60_000);
    return null;
  } catch {
    return null;
  }
}

export function invalidateUserAvatarCache(userId: string): void {
  oauthAvatarCache.delete(userId);
  const prefix = `${userId}/`;
  const l2Keys: string[] = [];
  for (const key of signedAvatarCache.keys()) {
    if (key.startsWith(prefix)) {
      signedAvatarCache.delete(key);
      l2Keys.push(avatarL2Key(key));
    }
  }
  if (l2Keys.length > 0) {
    void redisDel(...l2Keys);
  }
}

export function clearAvatarCaches(): void {
  signedAvatarCache.clear();
  oauthAvatarCache.clear();
}
