import { describe, expect, it } from "vitest";
import { ownsThreadsProfileImage, threadsProfileImageExtension } from "../threads-profile-media";

const owner = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const image = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("Threads profile image references", () => {
  it("accepts only the caller's generated path and its expected media kind", () => {
    expect(ownsThreadsProfileImage(`${owner}/${image}.jpg`, owner, "avatar")).toBe(true);
    expect(ownsThreadsProfileImage(`${owner}/banner-${image}.webp`, owner, "banner")).toBe(true);
    expect(ownsThreadsProfileImage(`${other}/banner-${image}.webp`, owner, "banner")).toBe(false);
    expect(ownsThreadsProfileImage(`${owner}/${image}.jpg`, owner, "banner")).toBe(false);
    expect(ownsThreadsProfileImage(`${owner}/banner-${image}.webp`, owner, "avatar")).toBe(false);
    expect(ownsThreadsProfileImage(`${owner}/../banner-${image}.webp`, owner, "banner")).toBe(false);
    expect(ownsThreadsProfileImage(`${owner}/${image}.svg`, owner, "avatar")).toBe(false);
  });

  it("chooses extensions from supported MIME types rather than filenames", () => {
    expect(threadsProfileImageExtension("image/jpeg")).toBe("jpg");
    expect(threadsProfileImageExtension("image/avif")).toBe("avif");
    expect(threadsProfileImageExtension("image/svg+xml")).toBeNull();
    expect(threadsProfileImageExtension("constructor")).toBeNull();
  });
});
