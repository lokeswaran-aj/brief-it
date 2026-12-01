import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActiveBriefingSync } from "@/app/(app)/active-briefing-context";
import { PromptCollapsible } from "@/components/briefings/prompt-collapsible";
import { EpisodeListRow } from "@/components/episodes/episode-list";
import { EpisodeProgressView } from "@/components/episodes/episode-progress-view";
import { requireSession } from "@/lib/auth-session";
import {
  countBriefingEpisodes,
  getBriefingEpisodes,
  getUserEpisodeDetail,
  serializeEpisodeDetail,
} from "@/lib/episodes/queries";

export const metadata: Metadata = {
  title: "Episode · Brief-it",
};

const PREVIOUS_EPISODES_LIMIT = 10;

export default async function EpisodeDetailPage({
  params,
}: PageProps<"/episodes/[id]">) {
  const [{ user }, { id }] = await Promise.all([requireSession(), params]);
  const detail = await getUserEpisodeDetail(user.id, id);

  if (!detail) {
    notFound();
  }

  const [olderEpisodes, totalBriefingEpisodes] = await Promise.all([
    getBriefingEpisodes(user.id, detail.briefing.id, {
      limit: PREVIOUS_EPISODES_LIMIT,
      before: {
        createdAt: detail.episode.createdAt,
        id: detail.episode.id,
      },
    }),
    countBriefingEpisodes(user.id, detail.briefing.id),
  ]);

  const relatedEpisodes =
    olderEpisodes.length > 0
      ? olderEpisodes
      : totalBriefingEpisodes > 1
        ? await getBriefingEpisodes(user.id, detail.briefing.id, {
            limit: PREVIOUS_EPISODES_LIMIT,
            excludeEpisodeId: detail.episode.id,
          })
        : [];

  const relatedHeading =
    olderEpisodes.length > 0 ? "Previous episodes" : "Recent episodes";
  const allEpisodesLabel =
    totalBriefingEpisodes > 1
      ? `All ${totalBriefingEpisodes} episodes`
      : "All episodes";

  const serialized = serializeEpisodeDetail(detail);

  return (
    <div className="space-y-8">
      <ActiveBriefingSync briefingId={detail.briefing.id} />

      <div>
        <Link
          href={`/briefings/${detail.briefing.id}`}
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Back to {detail.briefing.title}</span>
        </Link>
      </div>

      <EpisodeProgressView
        key={`${serialized.id}:${serialized.updatedAt}`}
        initialEpisode={serialized}
      />

      <PromptCollapsible
        prompt={detail.episode.promptSnapshot}
        label="Topic instructions for this episode"
        defaultOpen={false}
      />

      {relatedEpisodes.length > 0 ? (
        <section
          aria-labelledby="previous-episodes-heading"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="previous-episodes-heading"
              className="font-serif text-[26px] leading-tight tracking-[-0.01em] text-foreground"
            >
              {relatedHeading}
            </h2>
            <Link
              href={`/briefings/${detail.briefing.id}`}
              className="text-[13px] font-medium text-primary underline-offset-4 hover:underline"
            >
              {allEpisodesLabel}
            </Link>
          </div>

          <ul className="divide-y divide-border border-y border-border">
            {relatedEpisodes.map((episode) => (
              <EpisodeListRow key={episode.id} episode={episode} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
