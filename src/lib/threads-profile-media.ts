export const THREADS_PROFILE_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;

export const THREADS_PROFILE_IMAGE_LIMIT = 2 * 1024 * 1024;

export function threadsProfileImageExtension(type: string) {
  return Object.hasOwn(THREADS_PROFILE_IMAGE_TYPES, type)
    ? THREADS_PROFILE_IMAGE_TYPES[type as keyof typeof THREADS_PROFILE_IMAGE_TYPES]
    : null;
}

export function ownsThreadsProfileImage(path: string, userId: string, kind: "avatar" | "banner") {
  const match =
    /^([\da-f-]+)\/(banner-)?[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.(?:jpg|png|webp|avif)$/.exec(
      path,
    );
  return match?.[1] === userId && Boolean(match[2]) === (kind === "banner");
}
