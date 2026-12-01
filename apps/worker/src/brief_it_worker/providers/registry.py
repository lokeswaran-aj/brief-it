from __future__ import annotations

from brief_it_worker.config import WorkerSettings
from brief_it_worker.providers.base import PipelineProviders
from brief_it_worker.providers.fixture import (
    FixtureAudioProvider,
    FixtureResearchProvider,
    FixtureScriptProvider,
)


def build_providers(settings: WorkerSettings) -> PipelineProviders:
    if settings.pipeline_mode == "fixture":
        delay = settings.fixture_stage_delay_seconds
        return PipelineProviders(
            research=FixtureResearchProvider(stage_delay_seconds=delay),
            script=FixtureScriptProvider(stage_delay_seconds=delay),
            audio=FixtureAudioProvider(stage_delay_seconds=delay),
        )

    raise ValueError(f"Unsupported pipeline mode: {settings.pipeline_mode!r}")
