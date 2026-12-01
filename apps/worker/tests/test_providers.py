from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from brief_it_worker.config import load_settings
from brief_it_worker.dispatcher import compute_retry_backoff_seconds
from brief_it_worker.providers.base import EpisodeContext
from brief_it_worker.providers.fixture import (
    FixtureAudioProvider,
    FixtureResearchProvider,
    FixtureScriptProvider,
)
from conftest import validate_test_database_url


def _sample_context(*, window_seconds: int = 86_400, max_duration: int = 300) -> EpisodeContext:
    end_at = datetime(2026, 12, 1, 12, 0, 0, tzinfo=UTC)
    return EpisodeContext(
        episode_id=uuid4(),
        briefing_id=uuid4(),
        briefing_title="AI & Models",
        prompt="Cover major model launches and pricing changes.",
        language="en",
        max_duration_seconds=max_duration,
        coverage_start_at=end_at - timedelta(seconds=window_seconds),
        coverage_end_at=end_at,
    )


def test_fixture_providers_produce_valid_chained_outputs() -> None:
    context = _sample_context(window_seconds=30, max_duration=300)
    research = FixtureResearchProvider(stage_delay_seconds=0.0).run(context)

    assert len(research.sources) == 3
    for idx, source in enumerate(research.sources, start=1):
        assert source.position == idx
        assert source.published_at is not None
        assert context.coverage_start_at <= source.published_at <= context.coverage_end_at
    assert research.sources[0].event_date is not None
    assert research.sources[0].event_date != research.sources[0].published_at.date()  # type: ignore[union-attr]

    script = FixtureScriptProvider(stage_delay_seconds=0.0).run(
        context,
        research_payload=research.research_payload,
        sources=research.sources,
    )
    assert "AI & Models" in script.headline
    assert "\n\n" in script.transcript_text
    assert script.usage_metrics["wordCount"] > 40

    audio = FixtureAudioProvider(stage_delay_seconds=0.0).run(
        context,
        script_text=script.script_text,
        transcript_text=script.transcript_text,
    )
    assert 30 <= audio.duration_seconds <= 300
    assert audio.storage_bucket is None
    assert audio.object_key is None


def test_fixture_audio_respects_short_duration_cap() -> None:
    context = _sample_context(max_duration=40)
    long_text = " ".join(["word"] * 500)
    audio = FixtureAudioProvider(stage_delay_seconds=0.0).run(
        context,
        script_text=long_text,
        transcript_text=long_text,
    )
    assert audio.duration_seconds == 40


def test_retry_backoff_is_exponential_and_capped() -> None:
    assert compute_retry_backoff_seconds(10, 1) == 10
    assert compute_retry_backoff_seconds(10, 2) == 20
    assert compute_retry_backoff_seconds(10, 3) == 40
    assert compute_retry_backoff_seconds(10, 10) == 300


def test_load_settings_rejects_unsupported_pipeline_mode(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BRIEF_IT_PIPELINE_MODE", "unknown-mode")
    with pytest.raises(ValueError, match="BRIEF_IT_PIPELINE_MODE"):
        load_settings()


def test_load_settings_parses_and_validates_delivery_lease(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BRIEF_IT_DELIVERY_LEASE_SECONDS", "180")
    assert load_settings().delivery_lease_seconds == 180

    monkeypatch.setenv("BRIEF_IT_DELIVERY_LEASE_SECONDS", "5")
    with pytest.raises(ValueError, match="BRIEF_IT_DELIVERY_LEASE_SECONDS"):
        load_settings()


def test_validate_test_database_url_requires_dedicated_test_database() -> None:
    with pytest.raises(ValueError, match="TEST_DATABASE_URL must be set"):
        validate_test_database_url(None)

    with pytest.raises(ValueError, match="ending in '_test'"):
        validate_test_database_url(
            "postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it"
        )

    # libpq query parameter overrides the URL path and must also be caught.
    with pytest.raises(ValueError, match="ending in '_test'"):
        validate_test_database_url(
            "postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it_test?dbname=brief_it"
        )

    with pytest.raises(ValueError, match="same database as DATABASE_URL"):
        validate_test_database_url(
            "postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it_test",
            app_database_url="postgresql://other:pw@127.0.0.1:5432/ignored?dbname=brief_it_test",
        )

    valid_url = "postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it_test"
    assert (
        validate_test_database_url(
            valid_url,
            app_database_url="postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it",
        )
        == valid_url
    )

    query_test_url = "postgresql://brief_it:brief_it_local@127.0.0.1:5432/?dbname=brief_it_test"
    assert (
        validate_test_database_url(
            query_test_url,
            app_database_url="postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it",
        )
        == query_test_url
    )
