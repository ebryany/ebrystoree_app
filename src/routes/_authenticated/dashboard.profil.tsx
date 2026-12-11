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
      <div className="flex w-full min-w-0 items-start gap-6">
        <div className="threads-stage-column teras-center-stage flex min-h-[24rem] w-full min-w-0 flex-1 items-center justify-center text-xs text-muted-foreground md:rounded-2xl md:border md:border-border/80">
          <Loader2 className="mr-2 size-4 animate-spin text-primary" aria-hidden="true" />
          Memuat profil Teras...
        </div>
      </div>
    );
  }

  const creator = profileQ.data?.creator ?? bootstrapQ.data?.me ?? null;
  if (!creator) {
    return (
      <div className="threads-stage-column teras-center-stage space-y-3 p-10 text-center md:rounded-2xl md:border md:border-border/80">
        <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
          <TerasMark className="size-5" />
        </span>
        <p className="font-display text-sm font-bold text-foreground">Profil belum tersedia</p>
        <Link
          to="/dashboard"
          className="ios-press inline-flex min-h-10 items-center rounded-control bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92"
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
    <div className="flex w-full min-w-0 items-start gap-6">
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
