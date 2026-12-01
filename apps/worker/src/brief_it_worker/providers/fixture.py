from __future__ import annotations

import hashlib
import re
import time
from datetime import timedelta
from typing import Any

from brief_it_worker.providers.base import (
    AudioResult,
    EpisodeContext,
    ResearchResult,
    ScriptResult,
    SourceItem,
)

FIXTURE_PROVIDER_NAME = "fixture"
FIXTURE_PROMPT_VERSION = "fixture-v1"
WORDS_PER_SECOND = 2.6


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return cleaned[:48] or "briefing"


def _maybe_delay(seconds: float) -> None:
    if seconds > 0:
        time.sleep(seconds)


class FixtureResearchProvider:
    provider_name = FIXTURE_PROVIDER_NAME
    model_name: str | None = "fixture-research-v1"
    prompt_version: str | None = FIXTURE_PROMPT_VERSION

    def __init__(self, *, stage_delay_seconds: float = 0.0) -> None:
        self._stage_delay_seconds = stage_delay_seconds

    def run(self, context: EpisodeContext) -> ResearchResult:
        _maybe_delay(self._stage_delay_seconds)

        topic_slug = _slugify(context.briefing_title)
        end_at = context.coverage_end_at
        span = end_at - context.coverage_start_at
        mid_point = context.coverage_start_at + (span / 2)
        earlier_point = max(
            context.coverage_start_at,
            end_at - timedelta(hours=18),
        )
        prior_event_day = (end_at - timedelta(days=1)).date()

        story_seed = hashlib.sha256(
            f"{context.briefing_id}:{end_at.date().isoformat()}".encode()
        ).hexdigest()[:10]

        sources = [
            SourceItem(
                position=1,
                title=f"{context.briefing_title}: key releases and pricing shifts",
                url=f"https://example.com/brief-it/{topic_slug}/releases-{story_seed}",
                canonical_url=f"https://example.com/brief-it/{topic_slug}/releases-{story_seed}",
                domain="example.com",
                publisher="Morning Dispatch",
                published_at=max(context.coverage_start_at, end_at - timedelta(hours=2)),
                event_date=prior_event_day,
                excerpt=(
                    f"Summary of the primary announcements tracked for "
                    f"{context.briefing_title} during this coverage window."
                ),
                story_key=f"{topic_slug}:releases:{story_seed}",
                cited_in_script=True,
            ),
            SourceItem(
                position=2,
                title=f"Operator benchmarks and adoption notes for {context.briefing_title}",
                url=f"https://example.com/brief-it/{topic_slug}/benchmarks-{story_seed}",
                canonical_url=f"https://example.com/brief-it/{topic_slug}/benchmarks-{story_seed}",
                domain="example.com",
                publisher="Field Notes Weekly",
                published_at=mid_point,
                event_date=mid_point.date(),
                excerpt=(
                    "Independent teams shared practical latency, cost, and "
                    "reliability measurements from production rollouts."
                ),
                story_key=f"{topic_slug}:benchmarks:{story_seed}",
                cited_in_script=True,
            ),
            SourceItem(
                position=3,
                title=f"What teams are watching next in {context.briefing_title}",
                url=f"https://example.com/brief-it/{topic_slug}/outlook-{story_seed}",
                canonical_url=f"https://example.com/brief-it/{topic_slug}/outlook-{story_seed}",
                domain="example.com",
                publisher="Industry Ledger",
                published_at=earlier_point,
                event_date=earlier_point.date(),
                excerpt=(
                    "Upcoming milestones, open questions, and concrete signals "
                    "expected in the next cycle."
                ),
                story_key=f"{topic_slug}:outlook:{story_seed}",
                cited_in_script=True,
            ),
        ]

        research_payload: dict[str, Any] = {
            "mode": "fixture",
            "briefing_title": context.briefing_title,
            "language": context.language,
            "coverage_start_at": context.coverage_start_at.isoformat(),
            "coverage_end_at": context.coverage_end_at.isoformat(),
            "stories": [
                {
                    "position": item.position,
                    "title": item.title,
                    "publisher": item.publisher,
                    "story_key": item.story_key,
                    "published_at": item.published_at.isoformat()
                    if item.published_at
                    else None,
                    "event_date": item.event_date.isoformat()
                    if item.event_date
                    else None,
                    "key_point": item.excerpt,
                }
                for item in sources
            ],
        }

        return ResearchResult(
            research_payload=research_payload,
            sources=sources,
            provider=self.provider_name,
            model_name=self.model_name,
            prompt_version=self.prompt_version,
            usage_metrics={
                "searchCalls": 0,
                "scrapeCalls": 0,
                "sourceCount": len(sources),
            },
        )


class FixtureScriptProvider:
    provider_name = FIXTURE_PROVIDER_NAME
    model_name: str | None = "fixture-script-v1"
    prompt_version: str | None = FIXTURE_PROMPT_VERSION

    def __init__(self, *, stage_delay_seconds: float = 0.0) -> None:
        self._stage_delay_seconds = stage_delay_seconds

    def run(
        self,
        context: EpisodeContext,
        *,
        research_payload: dict[str, Any],
        sources: list[SourceItem],
    ) -> ScriptResult:
        _maybe_delay(self._stage_delay_seconds)

        stories = research_payload.get("stories")
        story_count = len(stories) if isinstance(stories, list) else len(sources)
        window_end_label = (
            f"{context.coverage_end_at.strftime('%b')} {context.coverage_end_at.day}"
        )

        headline = f"{context.briefing_title}: {window_end_label} update"
        summary = (
            f"A concise {story_count}-story briefing covering recent announcements, "
            f"practical operator takeaways, and what to watch next."
        )

        lead_title = sources[0].title if len(sources) > 0 else context.briefing_title
        second_title = (
            sources[1].title if len(sources) > 1 else "production adoption notes"
        )
        third_title = sources[2].title if len(sources) > 2 else "upcoming signals"

        paragraphs = [
            (
                f"Here is your {context.briefing_title} briefing for {window_end_label}. "
                f"We pulled together {story_count} verified updates from your coverage window."
            ),
            (
                f"First, {lead_title}. Reporting from the past day highlights meaningful "
                "changes in release pacing and pricing that directly affect teams shipping "
                "in production."
            ),
            (
                f"Second, {second_title}. Practitioners shared concrete measurements on "
                "latency, cost predictability, and migration trade-offs, separating durable "
                "improvements from headline noise."
            ),
            (
                f"Finally, {third_title}. Looking ahead, watch how these updates land across "
                "developer workflows over the coming cycle. That wraps up today's briefing."
            ),
        ]

        transcript_text = "\n\n".join(paragraphs)
        script_text = transcript_text
        word_count = len(transcript_text.split())

        return ScriptResult(
            headline=headline,
            summary=summary,
            script_text=script_text,
            transcript_text=transcript_text,
            provider=self.provider_name,
            model_name=self.model_name,
            prompt_version=self.prompt_version,
            usage_metrics={
                "inputTokens": 0,
                "outputTokens": 0,
                "wordCount": word_count,
            },
        )


class FixtureAudioProvider:
    provider_name = FIXTURE_PROVIDER_NAME
    model_name: str | None = "fixture-audio-v1"
    prompt_version: str | None = FIXTURE_PROMPT_VERSION

    def __init__(self, *, stage_delay_seconds: float = 0.0) -> None:
        self._stage_delay_seconds = stage_delay_seconds

    def run(
        self,
        context: EpisodeContext,
        *,
        script_text: str,
        transcript_text: str,
    ) -> AudioResult:
        _maybe_delay(self._stage_delay_seconds)

        words = len((script_text or transcript_text).split())
        estimated_seconds = max(30, round(words / WORDS_PER_SECOND))
        capped_duration = min(context.max_duration_seconds, estimated_seconds)

        # Fixture mode intentionally omits Cloud Storage object keys until PR 4
        # wires Gemini TTS synthesis and private GCS playback.
        return AudioResult(
            duration_seconds=capped_duration,
            storage_bucket=None,
            object_key=None,
            mime_type=None,
            byte_size=None,
            provider=self.provider_name,
            model_name=self.model_name,
            prompt_version=self.prompt_version,
            usage_metrics={
                "audioSeconds": capped_duration,
            },
        )
