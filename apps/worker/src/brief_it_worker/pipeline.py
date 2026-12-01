from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from brief_it_worker.config import WorkerSettings, get_settings
from brief_it_worker.db import db_connection
from brief_it_worker.dispatcher import (
    STAGE_COMPLETION_COLUMNS,
    compute_retry_backoff_seconds,
    ensure_next_stage_request,
)
from brief_it_worker.providers.base import (
    AudioResult,
    EpisodeContext,
    PipelineProviders,
    ResearchResult,
    ScriptResult,
    SourceItem,
    StageExecutionError,
)
from brief_it_worker.providers.registry import build_providers

logger = logging.getLogger(__name__)

STAGE_EPISODE_STATUS: dict[str, str] = {
    "research": "researching",
    "script": "scripting",
    "audio": "generating_audio",
}

STAGE_FAILURE_USER_MESSAGES: dict[str, str] = {
    "research": "Research could not be completed for this episode. Try generating a new episode.",
    "script": "We could not finish writing this episode script. Try generating a new episode.",
    "audio": "Audio could not be generated for this episode. Try generating a new episode.",
}

StageOutcomeKind = Literal[
    "succeeded",
    "requeued",
    "failed",
    "skipped",
    "already_completed",
]


@dataclass(frozen=True, slots=True)
class StageRunOutcome:
    outcome: StageOutcomeKind
    request_id: UUID
    episode_id: UUID | None
    stage: str
    attempt_id: UUID | None = None
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class _PreparedStageRun:
    request_id: UUID
    episode_id: UUID
    stage: str
    priority: int
    attempt_count: int
    max_attempts: int
    attempt_id: UUID
    celery_task_id: str | None
    context: EpisodeContext
    research_payload: dict[str, Any]
    sources: list[SourceItem]
    script_text: str
    transcript_text: str


def _provider_metadata(
    providers: PipelineProviders,
    stage: str,
) -> tuple[str, str | None, str | None]:
    if stage == "research":
        provider = providers.research
    elif stage == "script":
        provider = providers.script
    elif stage == "audio":
        provider = providers.audio
    else:
        raise ValueError(f"Unsupported stage: {stage!r}")
    return provider.provider_name, provider.model_name, provider.prompt_version


def _load_episode_sources(
    cur: psycopg.Cursor[dict[str, Any]],
    episode_id: UUID,
) -> list[SourceItem]:
    cur.execute(
        """
        SELECT
            position,
            title,
            url,
            canonical_url,
            domain,
            publisher,
            author,
            published_at,
            event_date,
            excerpt,
            story_key,
            cited_in_script
        FROM episode_sources
        WHERE episode_id = %s
        ORDER BY position ASC
        """,
        (episode_id,),
    )
    rows = cur.fetchall()
    return [
        SourceItem(
            position=int(row["position"]),
            title=str(row["title"]),
            url=str(row["url"]),
            canonical_url=row["canonical_url"],
            domain=row["domain"],
            publisher=row["publisher"],
            author=row["author"],
            published_at=row["published_at"],
            event_date=row["event_date"],
            excerpt=row["excerpt"],
            story_key=row["story_key"],
            cited_in_script=bool(row["cited_in_script"]),
        )
        for row in rows
    ]


def _prepare_stage_run(
    conn: psycopg.Connection[dict[str, Any]],
    *,
    request_id: UUID,
    expected_stage: str,
    providers: PipelineProviders,
    settings: WorkerSettings,
    celery_task_id: str | None,
    now: datetime | None,
) -> _PreparedStageRun | StageRunOutcome:
    provider_name, model_name, prompt_version = _provider_metadata(
        providers,
        expected_stage,
    )

    with conn.transaction(), conn.cursor() as cur:
        # Lock order invariant: generation_requests -> episodes.
        cur.execute(
            """
            SELECT
                id,
                episode_id,
                stage,
                status,
                priority,
                attempt_count,
                max_attempts,
                celery_task_id,
                lease_expires_at
            FROM generation_requests
            WHERE id = %s
            FOR UPDATE
            """,
            (request_id,),
        )
        req = cur.fetchone()
        if req is None:
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=None,
                stage=expected_stage,
                reason="request_not_found",
            )

        episode_id: UUID = req["episode_id"]
        stage: str = req["stage"]
        req_status: str = req["status"]

        if stage != expected_stage:
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=expected_stage,
                reason="stage_mismatch",
            )

        if req_status in ("completed", "failed", "cancelled"):
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason=f"request_{req_status}",
            )

        # Accept a broker delivery only for an active claim whose task ID matches.
        if celery_task_id is not None and (
            req_status not in ("claimed", "dispatched")
            or req["celery_task_id"] != celery_task_id
        ):
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="stale_task_id",
            )

        cur.execute(
            """
            SELECT
                id,
                briefing_id,
                briefing_title_snapshot,
                prompt_snapshot,
                language,
                max_duration_seconds,
                coverage_start_at,
                coverage_end_at,
                status,
                research_payload,
                script_text,
                transcript_text,
                research_completed_at,
                script_completed_at,
                ready_at
            FROM episodes
            WHERE id = %s
            FOR UPDATE
            """,
            (episode_id,),
        )
        episode = cur.fetchone()
        if episode is None:
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="episode_not_found",
            )

        # Sample time after acquiring row locks so lock wait does not eat into leases.
        current_time = now if now is not None else datetime.now(UTC)

        if episode["status"] == "failed":
            cur.execute(
                """
                UPDATE generation_requests
                SET status = 'cancelled',
                    completed_at = %s,
                    lease_expires_at = NULL,
                    last_error = 'EPISODE_ALREADY_FAILED',
                    updated_at = %s
                WHERE id = %s
                """,
                (current_time, current_time, request_id),
            )
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="episode_already_failed",
            )

        completion_col = STAGE_COMPLETION_COLUMNS[stage]
        if episode["status"] == "ready" or episode[completion_col] is not None:
            cur.execute(
                """
                UPDATE generation_requests
                SET status = 'completed',
                    completed_at = %s,
                    lease_expires_at = NULL,
                    last_error = NULL,
                    updated_at = %s
                WHERE id = %s
                """,
                (current_time, current_time, request_id),
            )
            if episode["status"] != "ready":
                ensure_next_stage_request(
                    cur,
                    episode_id=episode_id,
                    completed_stage=stage,
                    priority=int(req["priority"]),
                    max_attempts=int(req["max_attempts"]),
                    now=current_time,
                )
            return StageRunOutcome(
                outcome="already_completed",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="stage_already_completed",
            )

        # Reject broker deliveries whose claim lease already expired; leave
        # expiration recovery and fresh claiming strictly to reconciliation.
        lease_expires_at: datetime | None = req["lease_expires_at"]
        if (
            celery_task_id is not None
            and (lease_expires_at is None or lease_expires_at <= current_time)
        ) or (
            celery_task_id is None
            and lease_expires_at is not None
            and lease_expires_at <= current_time
        ):
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="lease_expired",
            )

        # Never start a second attempt while one is running or under the same
        # claim task ID; expired attempts must be reconciled before a fresh claim.
        cur.execute(
            """
            SELECT id
            FROM episode_attempts
            WHERE generation_request_id = %s
              AND status = 'running'
            LIMIT 1
            """,
            (request_id,),
        )
        if cur.fetchone() is not None:
            return StageRunOutcome(
                outcome="skipped",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="attempt_already_running",
            )

        effective_task_id = celery_task_id or req["celery_task_id"]
        if effective_task_id is not None:
            cur.execute(
                """
                SELECT id
                FROM episode_attempts
                WHERE generation_request_id = %s
                  AND celery_task_id = %s
                LIMIT 1
                """,
                (request_id, effective_task_id),
            )
            if cur.fetchone() is not None:
                return StageRunOutcome(
                    outcome="skipped",
                    request_id=request_id,
                    episode_id=episode_id,
                    stage=stage,
                    reason="claim_already_attempted",
                )

        current_attempt_count = int(req["attempt_count"])
        max_attempts = int(req["max_attempts"])
        if current_attempt_count >= max_attempts:
            cur.execute(
                """
                UPDATE generation_requests
                SET status = 'failed',
                    completed_at = %s,
                    lease_expires_at = NULL,
                    last_error = 'MAX_ATTEMPTS_EXHAUSTED',
                    updated_at = %s
                WHERE id = %s
                """,
                (current_time, current_time, request_id),
            )
            cur.execute(
                """
                UPDATE episodes
                SET status = 'failed',
                    failed_stage = %s,
                    error_code = 'MAX_ATTEMPTS_EXHAUSTED',
                    error_message = %s,
                    failed_at = %s,
                    updated_at = %s
                WHERE id = %s
                  AND status NOT IN ('ready', 'failed')
                """,
                (
                    stage,
                    "Generation stopped after repeated attempts. "
                    "Start a new episode to try again.",
                    current_time,
                    current_time,
                    episode_id,
                ),
            )
            return StageRunOutcome(
                outcome="failed",
                request_id=request_id,
                episode_id=episode_id,
                stage=stage,
                reason="MAX_ATTEMPTS_EXHAUSTED",
            )

        # Consume one execution attempt only when a worker actually starts work.
        next_attempt_count = current_attempt_count + 1
        execution_lease_expires_at = current_time + timedelta(
            seconds=settings.execution_lease_seconds
        )
        cur.execute(
            """
            UPDATE generation_requests
            SET status = 'dispatched',
                attempt_count = %s,
                dispatched_at = COALESCE(dispatched_at, %s),
                lease_expires_at = %s,
                celery_task_id = COALESCE(celery_task_id, %s),
                updated_at = %s
            WHERE id = %s
            """,
            (
                next_attempt_count,
                current_time,
                execution_lease_expires_at,
                effective_task_id,
                current_time,
                request_id,
            ),
        )

        cur.execute(
            """
            UPDATE episodes
            SET status = %s,
                started_at = COALESCE(started_at, %s),
                updated_at = %s
            WHERE id = %s
            """,
            (STAGE_EPISODE_STATUS[stage], current_time, current_time, episode_id),
        )

        cur.execute(
            """
            SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
            FROM episode_attempts
            WHERE episode_id = %s
              AND stage = %s
            """,
            (episode_id, stage),
        )
        next_attempt_row = cur.fetchone()
        attempt_number = int(next_attempt_row["next_attempt"]) if next_attempt_row else 1

        cur.execute(
            """
            INSERT INTO episode_attempts (
                episode_id,
                generation_request_id,
                stage,
                attempt_number,
                status,
                worker_id,
                celery_task_id,
                provider,
                model_name,
                prompt_version,
                started_at,
                created_at
            )
            VALUES (%s, %s, %s, %s, 'running', %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                episode_id,
                request_id,
                stage,
                attempt_number,
                settings.worker_id,
                effective_task_id,
                provider_name,
                model_name,
                prompt_version,
                current_time,
                current_time,
            ),
        )
        attempt_row = cur.fetchone()
        assert attempt_row is not None
        attempt_id: UUID = attempt_row["id"]

        sources = _load_episode_sources(cur, episode_id) if stage == "script" else []
        context = EpisodeContext(
            episode_id=episode_id,
            briefing_id=episode["briefing_id"],
            briefing_title=str(episode["briefing_title_snapshot"]),
            prompt=str(episode["prompt_snapshot"]),
            language=str(episode["language"]),
            max_duration_seconds=int(episode["max_duration_seconds"]),
            coverage_start_at=episode["coverage_start_at"],
            coverage_end_at=episode["coverage_end_at"],
        )

        return _PreparedStageRun(
            request_id=request_id,
            episode_id=episode_id,
            stage=stage,
            priority=int(req["priority"]),
            attempt_count=next_attempt_count,
            max_attempts=max_attempts,
            attempt_id=attempt_id,
            celery_task_id=effective_task_id,
            context=context,
            research_payload=episode["research_payload"] or {},
            sources=sources,
            script_text=episode["script_text"] or "",
            transcript_text=episode["transcript_text"] or "",
        )


def _refresh_execution_lease(
    conn: psycopg.Connection[dict[str, Any]],
    prepared: _PreparedStageRun,
    settings: WorkerSettings,
) -> bool:
    """Reset the execution lease after prepare commits; return False if expired or superseded."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            SELECT status, celery_task_id, lease_expires_at
            FROM generation_requests
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.request_id,),
        )
        req = cur.fetchone()
        refreshed_at = datetime.now(UTC)
        if (
            req is None
            or req["status"] != "dispatched"
            or req["celery_task_id"] != prepared.celery_task_id
            or req["lease_expires_at"] is None
            or req["lease_expires_at"] <= refreshed_at
        ):
            return False

        lease_expires_at = refreshed_at + timedelta(
            seconds=settings.execution_lease_seconds
        )
        cur.execute(
            """
            UPDATE generation_requests
            SET lease_expires_at = %s,
                updated_at = %s
            WHERE id = %s
              AND EXISTS (
                  SELECT 1
                  FROM episode_attempts
                  WHERE id = %s
                    AND status = 'running'
              )
            """,
            (
                lease_expires_at,
                refreshed_at,
                prepared.request_id,
                prepared.attempt_id,
            ),
        )
        return cur.rowcount == 1


def _commit_stage_success(
    conn: psycopg.Connection[dict[str, Any]],
    prepared: _PreparedStageRun,
    result: ResearchResult | ScriptResult | AudioResult,
    *,
    now: datetime,
) -> StageRunOutcome:
    with conn.transaction(), conn.cursor() as cur:
        # Lock order invariant: generation_requests -> episodes.
        cur.execute(
            """
            SELECT id, status, priority, max_attempts, celery_task_id
            FROM generation_requests
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.request_id,),
        )
        req = cur.fetchone()

        cur.execute(
            """
            SELECT id, status, research_completed_at, script_completed_at, ready_at
            FROM episodes
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.episode_id,),
        )
        episode = cur.fetchone()

        cur.execute(
            """
            SELECT status
            FROM episode_attempts
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.attempt_id,),
        )
        attempt_row = cur.fetchone()

        fencing_mismatch = (
            attempt_row is None
            or attempt_row["status"] != "running"
            or req is None
            or req["status"] not in ("claimed", "dispatched")
            or (
                prepared.celery_task_id is not None
                and req["celery_task_id"] != prepared.celery_task_id
            )
        )
        if (
            fencing_mismatch
            or episode is None
            or episode["status"] in ("ready", "failed")
            or episode[STAGE_COMPLETION_COLUMNS[prepared.stage]] is not None
        ):
            return StageRunOutcome(
                outcome="skipped",
                request_id=prepared.request_id,
                episode_id=prepared.episode_id,
                stage=prepared.stage,
                attempt_id=prepared.attempt_id,
                reason="superseded_before_commit",
            )

        if isinstance(result, ResearchResult):
            cur.execute(
                """
                UPDATE episodes
                SET research_payload = %s,
                    research_completed_at = %s,
                    updated_at = %s
                WHERE id = %s
                """,
                (Jsonb(result.research_payload), now, now, prepared.episode_id),
            )
            cur.execute(
                "DELETE FROM episode_sources WHERE episode_id = %s",
                (prepared.episode_id,),
            )
            for idx, source in enumerate(result.sources, start=1):
                cur.execute(
                    """
                    INSERT INTO episode_sources (
                        episode_id,
                        position,
                        title,
                        url,
                        canonical_url,
                        domain,
                        publisher,
                        author,
                        published_at,
                        event_date,
                        excerpt,
                        story_key,
                        cited_in_script,
                        created_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        prepared.episode_id,
                        source.position or idx,
                        source.title,
                        source.url,
                        source.canonical_url,
                        source.domain,
                        source.publisher,
                        source.author,
                        source.published_at,
                        source.event_date,
                        source.excerpt,
                        source.story_key,
                        source.cited_in_script,
                        now,
                    ),
                )
            ensure_next_stage_request(
                cur,
                episode_id=prepared.episode_id,
                completed_stage="research",
                priority=int(req["priority"]),
                max_attempts=int(req["max_attempts"]),
                now=now,
            )

        elif isinstance(result, ScriptResult):
            cur.execute(
                """
                UPDATE episodes
                SET headline = %s,
                    summary = %s,
                    script_text = %s,
                    transcript_text = %s,
                    script_completed_at = %s,
                    updated_at = %s
                WHERE id = %s
                """,
                (
                    result.headline,
                    result.summary,
                    result.script_text,
                    result.transcript_text,
                    now,
                    now,
                    prepared.episode_id,
                ),
            )
            ensure_next_stage_request(
                cur,
                episode_id=prepared.episode_id,
                completed_stage="script",
                priority=int(req["priority"]),
                max_attempts=int(req["max_attempts"]),
                now=now,
            )

        elif isinstance(result, AudioResult):
            cur.execute(
                """
                UPDATE episodes
                SET audio_storage_bucket = %s,
                    audio_object_key = %s,
                    audio_mime_type = %s,
                    audio_byte_size = %s,
                    audio_duration_seconds = %s,
                    audio_completed_at = %s,
                    ready_at = %s,
                    status = 'ready',
                    failed_stage = NULL,
                    error_code = NULL,
                    error_message = NULL,
                    updated_at = %s
                WHERE id = %s
                """,
                (
                    result.storage_bucket,
                    result.object_key,
                    result.mime_type,
                    result.byte_size,
                    result.duration_seconds,
                    now,
                    now,
                    now,
                    prepared.episode_id,
                ),
            )

        cur.execute(
            """
            UPDATE episode_attempts
            SET status = 'succeeded',
                provider = %s,
                model_name = %s,
                prompt_version = %s,
                usage_metrics = %s,
                finished_at = %s
            WHERE id = %s
            """,
            (
                result.provider,
                result.model_name,
                result.prompt_version,
                Jsonb(result.usage_metrics),
                now,
                prepared.attempt_id,
            ),
        )

        cur.execute(
            """
            UPDATE generation_requests
            SET status = 'completed',
                completed_at = %s,
                lease_expires_at = NULL,
                last_error = NULL,
                updated_at = %s
            WHERE id = %s
            """,
            (now, now, prepared.request_id),
        )

    return StageRunOutcome(
        outcome="succeeded",
        request_id=prepared.request_id,
        episode_id=prepared.episode_id,
        stage=prepared.stage,
        attempt_id=prepared.attempt_id,
    )


def _commit_stage_failure(
    conn: psycopg.Connection[dict[str, Any]],
    prepared: _PreparedStageRun,
    *,
    error_code: str,
    user_message: str,
    retryable: bool,
    settings: WorkerSettings,
    now: datetime,
) -> StageRunOutcome:
    with conn.transaction(), conn.cursor() as cur:
        # Lock order invariant: generation_requests -> episodes.
        cur.execute(
            """
            SELECT id, status, attempt_count, max_attempts, celery_task_id
            FROM generation_requests
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.request_id,),
        )
        req = cur.fetchone()

        cur.execute(
            """
            SELECT id, status
            FROM episodes
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.episode_id,),
        )
        episode = cur.fetchone()

        cur.execute(
            """
            SELECT status
            FROM episode_attempts
            WHERE id = %s
            FOR UPDATE
            """,
            (prepared.attempt_id,),
        )
        attempt_row = cur.fetchone()

        cur.execute(
            """
            UPDATE episode_attempts
            SET status = 'failed',
                error_code = %s,
                error_message = %s,
                finished_at = %s
            WHERE id = %s
              AND status = 'running'
            """,
            (error_code, user_message, now, prepared.attempt_id),
        )

        fencing_mismatch = (
            attempt_row is None
            or attempt_row["status"] != "running"
            or req is None
            or req["status"] not in ("claimed", "dispatched")
            or (
                prepared.celery_task_id is not None
                and req["celery_task_id"] != prepared.celery_task_id
            )
        )
        if (
            fencing_mismatch
            or episode is None
            or episode["status"] in ("ready", "failed")
        ):
            return StageRunOutcome(
                outcome="skipped",
                request_id=prepared.request_id,
                episode_id=prepared.episode_id,
                stage=prepared.stage,
                attempt_id=prepared.attempt_id,
                reason="superseded_before_failure_commit",
            )

        attempt_count = int(req["attempt_count"])
        max_attempts = int(req["max_attempts"])

        if retryable and attempt_count < max_attempts:
            backoff = compute_retry_backoff_seconds(
                settings.retry_backoff_seconds,
                attempt_count,
            )
            available_at = now + timedelta(seconds=backoff)
            cur.execute(
                """
                UPDATE generation_requests
                SET status = 'pending',
                    available_at = %s,
                    claimed_by = NULL,
                    claimed_at = NULL,
                    lease_expires_at = NULL,
                    celery_task_id = NULL,
                    last_error = %s,
                    updated_at = %s
                WHERE id = %s
                """,
                (available_at, error_code, now, prepared.request_id),
            )
            return StageRunOutcome(
                outcome="requeued",
                request_id=prepared.request_id,
                episode_id=prepared.episode_id,
                stage=prepared.stage,
                attempt_id=prepared.attempt_id,
                reason=error_code,
            )

        cur.execute(
            """
            UPDATE generation_requests
            SET status = 'failed',
                completed_at = %s,
                lease_expires_at = NULL,
                last_error = %s,
                updated_at = %s
            WHERE id = %s
            """,
            (now, error_code, now, prepared.request_id),
        )
        cur.execute(
            """
            UPDATE episodes
            SET status = 'failed',
                failed_stage = %s,
                error_code = %s,
                error_message = %s,
                failed_at = %s,
                updated_at = %s
            WHERE id = %s
              AND status NOT IN ('ready', 'failed')
            """,
            (
                prepared.stage,
                error_code,
                user_message,
                now,
                now,
                prepared.episode_id,
            ),
        )

    return StageRunOutcome(
        outcome="failed",
        request_id=prepared.request_id,
        episode_id=prepared.episode_id,
        stage=prepared.stage,
        attempt_id=prepared.attempt_id,
        reason=error_code,
    )


def execute_stage_request(
    request_id: UUID | str,
    expected_stage: str,
    *,
    providers: PipelineProviders | None = None,
    settings: WorkerSettings | None = None,
    database_url: str | None = None,
    celery_task_id: str | None = None,
    now: datetime | None = None,
) -> StageRunOutcome:
    """Execute one idempotent stage job (`research`, `script`, or `audio`)."""
    parsed_request_id = (
        request_id if isinstance(request_id, UUID) else UUID(str(request_id))
    )
    active_settings = settings or get_settings()
    active_providers = providers or build_providers(active_settings)

    with db_connection(database_url) as conn:
        prepared = _prepare_stage_run(
            conn,
            request_id=parsed_request_id,
            expected_stage=expected_stage,
            providers=active_providers,
            settings=active_settings,
            celery_task_id=celery_task_id,
            now=now,
        )
        if isinstance(prepared, StageRunOutcome):
            return prepared

        if now is None and not _refresh_execution_lease(conn, prepared, active_settings):
            return StageRunOutcome(
                outcome="skipped",
                request_id=prepared.request_id,
                episode_id=prepared.episode_id,
                stage=prepared.stage,
                attempt_id=prepared.attempt_id,
                reason="superseded_before_execution",
            )

    try:
        if prepared.stage == "research":
            stage_result: ResearchResult | ScriptResult | AudioResult = (
                active_providers.research.run(prepared.context)
            )
        elif prepared.stage == "script":
            stage_result = active_providers.script.run(
                prepared.context,
                research_payload=prepared.research_payload,
                sources=prepared.sources,
            )
        elif prepared.stage == "audio":
            stage_result = active_providers.audio.run(
                prepared.context,
                script_text=prepared.script_text,
                transcript_text=prepared.transcript_text,
            )
        else:
            raise StageExecutionError(
                "UNSUPPORTED_STAGE",
                "This generation stage is not supported.",
                retryable=False,
            )
    except StageExecutionError as exc:
        logger.warning(
            "stage_execution_failed request_id=%s episode_id=%s stage=%s "
            "attempt_id=%s error_code=%s retryable=%s",
            prepared.request_id,
            prepared.episode_id,
            prepared.stage,
            prepared.attempt_id,
            exc.code,
            exc.retryable,
        )
        finish_time = datetime.now(UTC) if now is None else now
        with db_connection(database_url) as conn:
            return _commit_stage_failure(
                conn,
                prepared,
                error_code=exc.code,
                user_message=exc.user_message,
                retryable=exc.retryable,
                settings=active_settings,
                now=finish_time,
            )
    except Exception as exc:
        logger.warning(
            "stage_execution_unexpected_error request_id=%s episode_id=%s stage=%s "
            "attempt_id=%s error_type=%s",
            prepared.request_id,
            prepared.episode_id,
            prepared.stage,
            prepared.attempt_id,
            type(exc).__name__,
        )
        finish_time = datetime.now(UTC) if now is None else now
        with db_connection(database_url) as conn:
            return _commit_stage_failure(
                conn,
                prepared,
                error_code="UNEXPECTED_STAGE_ERROR",
                user_message=STAGE_FAILURE_USER_MESSAGES.get(
                    prepared.stage,
                    "Something interrupted this episode before it could finish.",
                ),
                retryable=True,
                settings=active_settings,
                now=finish_time,
            )

    finish_time = datetime.now(UTC) if now is None else now
    with db_connection(database_url) as conn:
        return _commit_stage_success(
            conn,
            prepared,
            stage_result,
            now=finish_time,
        )
