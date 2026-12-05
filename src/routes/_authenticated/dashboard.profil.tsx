import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { pushSocialToast } from "@/components/threads/social-toast";
import { TerasMark } from "@/components/threads/teras-brand";
import { ThreadsProfileView } from "@/components/threads/threads-profile-view";
import { ThreadsRightRail } from "@/components/threads/threads-right-rail";
import { useSession } from "@/hooks/use-session";
import {
  getPublicCreatorProfile,
  getSocialBootstrap,
  toggleUserFollow,
} from "@/lib/social-threads.functions";

export const Route = createFileRoute("/_authenticated/dashboard/profil")({
  head: () => ({
    meta: [{ title: "Profil Teras Saya | Ebrystore" }, { name: "robots", content: "noindex" }],
  }),
  component: MyThreadsProfilePage,
});

function MyThreadsProfilePage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useSession();
  const bootstrapFn = useServerFn(getSocialBootstrap);
  const profileFn = useServerFn(getPublicCreatorProfile);
  const followFn = useServerFn(toggleUserFollow);

  const bootstrapQ = useQuery({
    queryKey: ["social-bootstrap"],
    queryFn: () => bootstrapFn({}),
    staleTime: 60_000,
  });

  const handle = bootstrapQ.data?.me?.handle;

  const profileQ = useQuery({
    queryKey: ["my-threads-profile", handle ?? ""],
    queryFn: () => profileFn({ data: { handle: handle! } }),
    enabled: Boolean(handle),
  });

  async function handleFollowCreator(targetUserId: string) {
    const matched = (bootstrapQ.data?.suggestedCreators ?? []).find((c) => c.id === targetUserId);
    const res = await followFn({ data: { targetUserId } });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const who = matched?.handle ? `@${matched.handle}` : matched?.displayName;
    pushSocialToast({
      id: `follow:${targetUserId}`,
      kind: res.following ? "follow" : "unfollow",
      message: res.following
        ? who
          ? `Mengikuti ${who}`
          : "Mengikuti akun ini"
        : who
          ? `Berhenti mengikuti ${who}`
          : "Berhenti mengikuti",
      actorName: matched?.displayName,
      actorHandle: matched?.handle,
      actorAvatarUrl: matched?.avatarUrl,
      action: {
        label: "Urungkan",
        onClick: () => {
          void handleFollowCreator(targetUserId);
        },
      },
    });
    void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
    void queryClient.invalidateQueries({ queryKey: ["my-threads-profile"] });
  }

  if (bootstrapQ.isPending || (Boolean(handle) && profileQ.isPending)) {
    return (
      <div className="flex w-full items-start justify-center gap-7 lg:justify-start lg:gap-8">
        <div className="threads-stage-column flex min-h-[24rem] w-full max-w-[660px] flex-1 items-center justify-center text-xs text-muted-foreground sm:rounded-t-[24px] sm:border-x sm:border-t sm:border-border/55">
          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          Memuat profil Teras...
        </div>
      </div>
    );
  }

  const creator = profileQ.data?.creator ?? bootstrapQ.data?.me ?? null;
  if (!creator) {
    return (
      <div className="threads-stage-column max-w-[660px] space-y-3 p-10 text-center sm:rounded-t-[24px] sm:border-x sm:border-t sm:border-border/55">
        <TerasMark className="mx-auto size-6 text-foreground" />
        <p className="text-sm font-semibold text-foreground">Profil belum tersedia</p>
        <Link
          to="/dashboard"
          className="ios-press inline-flex min-h-11 items-center rounded-xl bg-foreground px-5 text-xs font-semibold text-background"
        >
          Kembali ke Beranda
        </Link>
      </div>
    );
  }

  const sessionAvatar =
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined) ||
    null;
  const resolvedCreator = {
    ...creator,
    avatarUrl: creator.avatarUrl || sessionAvatar,
    isSelf: true,
  };

  return (
    <div className="flex w-full items-start justify-center gap-7 lg:justify-start lg:gap-8">
      <ThreadsProfileView
        creator={resolvedCreator}
        threads={profileQ.data?.threads ?? []}
        replies={profileQ.data?.replies ?? []}
        reels={profileQ.data?.reels ?? []}
        products={profileQ.data?.products ?? []}
        services={profileQ.data?.services ?? []}
        isAuthenticated
        onRefresh={() => {
          void queryClient.invalidateQueries({ queryKey: ["my-threads-profile"] });
          void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
        }}
      />
      <ThreadsRightRail
        me={resolvedCreator}
        trendingTags={bootstrapQ.data?.trendingTags ?? []}
        suggestedCreators={bootstrapQ.data?.suggestedCreators ?? []}
        activeTag={null}
        onSelectTag={() => {
          void navigate({ to: "/dashboard" });
        }}
        onFollowCreator={(uid) => void handleFollowCreator(uid)}
      />
    </div>
  );
}
