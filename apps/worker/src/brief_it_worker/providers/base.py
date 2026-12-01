from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Protocol
from uuid import UUID


class StageExecutionError(Exception):
    """Typed stage failure carrying a safe user-facing summary and retryability."""

    def __init__(
        self,
        code: str,
        user_message: str,
        *,
        retryable: bool = True,
    ) -> None:
        super().__init__(code)
        self.code = code
        self.user_message = user_message
        self.retryable = retryable


@dataclass(frozen=True, slots=True)
class EpisodeContext:
    episode_id: UUID
    briefing_id: UUID
    briefing_title: str
    prompt: str
    language: str
    max_duration_seconds: int
    coverage_start_at: datetime
    coverage_end_at: datetime


@dataclass(frozen=True, slots=True)
class SourceItem:
    position: int
    title: str
    url: str
    canonical_url: str | None = None
    domain: str | None = None
    publisher: str | None = None
    author: str | None = None
    published_at: datetime | None = None
    event_date: date | None = None
    excerpt: str | None = None
    story_key: str | None = None
    cited_in_script: bool = True


@dataclass(frozen=True, slots=True)
class ResearchResult:
    research_payload: dict[str, Any]
    sources: list[SourceItem]
    provider: str
    model_name: str | None = None
    prompt_version: str | None = None
    usage_metrics: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class ScriptResult:
    headline: str
    summary: str
    script_text: str
    transcript_text: str
    provider: str
    model_name: str | None = None
    prompt_version: str | None = None
    usage_metrics: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class AudioResult:
    duration_seconds: int
    provider: str
    storage_bucket: str | None = None
    object_key: str | None = None
    mime_type: str | None = None
    byte_size: int | None = None
    model_name: str | None = None
    prompt_version: str | None = None
    usage_metrics: dict[str, Any] = field(default_factory=dict)


class ResearchProvider(Protocol):
    provider_name: str
    model_name: str | None
    prompt_version: str | None

    def run(self, context: EpisodeContext) -> ResearchResult: ...


class ScriptProvider(Protocol):
    provider_name: str
    model_name: str | None
    prompt_version: str | None

    def run(
        self,
        context: EpisodeContext,
        *,
        research_payload: dict[str, Any],
        sources: list[SourceItem],
    ) -> ScriptResult: ...


class AudioProvider(Protocol):
    provider_name: str
    model_name: str | None
    prompt_version: str | None

    def run(
        self,
        context: EpisodeContext,
        *,
        script_text: str,
        transcript_text: str,
    ) -> AudioResult: ...


@dataclass(frozen=True, slots=True)
class PipelineProviders:
    research: ResearchProvider
    script: ScriptProvider
    audio: AudioProvider
