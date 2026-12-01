from __future__ import annotations

import threading
import time
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from psycopg.rows import dict_row

from brief_it_worker import pipeline as pipeline_module
from brief_it_worker.config import WorkerSettings
from brief_it_worker.dispatcher import (
    claim_pending_requests,
    dispatch_outbox_once,
    reconcile_stalled_requests,
)
from brief_it_worker.pipeline import execute_stage_request
from brief_it_worker.providers.base import (
    AudioResult,
    EpisodeContext,
    PipelineProviders,
    ScriptResult,
    SourceItem,
    StageExecutionError,
)
from brief_it_worker.providers.fixture import (
    FixtureAudioProvider,
    FixtureResearchProvider,
    FixtureScriptProvider,
)
from brief_it_worker.providers.registry import build_providers
from conftest import insert_queued_episode

pytestmark = pytest.mark.integration


def _fetch_episode(database_url: str, episode_id: UUID) -> dict[str, Any]:
    with psycopg.connect(database_url, row_factory=dict_row) as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM episodes WHERE id = %s", (episode_id,))
        row = cur.fetchone()
        assert row is not None
        return row


def _fetch_requests(database_url: str, episode_id: UUID) -> list[dict[str, Any]]:
    with psycopg.connect(database_url, row_factory=dict_row) as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM generation_requests WHERE episode_id = %s ORDER BY created_at ASC",
            (episode_id,),
        )
        return cur.fetchall()


def _fetch_attempts(database_url: str, episode_id: UUID) -> list[dict[str, Any]]:
    with psycopg.connect(database_url, row_factory=dict_row) as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT * FROM episode_attempts
            WHERE episode_id = %s
            ORDER BY started_at ASC, attempt_number ASC
            """,
            (episode_id,),
        )
        return cur.fetchall()


def _fetch_sources(database_url: str, episode_id: UUID) -> list[dict[str, Any]]:
    with psycopg.connect(database_url, row_factory=dict_row) as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM episode_sources WHERE episode_id = %s ORDER BY position ASC",
            (episode_id,),
        )
        return cur.fetchall()


def test_full_three_stage_outbox_pipeline(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    episode_id, research_req_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
    )
    providers = build_providers(test_settings)
    published: list[tuple[str, dict[str, Any], str]] = []

    def fake_publish(task_name: str, kwargs: dict[str, Any], task_id: str) -> None:
        published.append((task_name, kwargs, task_id))

    # Stage 1: dispatch + run research.
    summary1 = dispatch_outbox_once(
        fake_publish,
        settings=test_settings,
        database_url=database_url,
    )
    assert summary1.dispatched >= 1
    research_pub = next(
        p for p in published if p[1]["request_id"] == str(research_req_id)
    )
    assert research_pub[0] == "brief_it.tasks.run_research"
    # Claiming/dispatching reserves broker delivery without consuming execution attempts.
    req_before_exec = _fetch_requests(database_url, episode_id)[0]
    assert req_before_exec["status"] == "dispatched"
    assert req_before_exec["attempt_count"] == 0

    outcome1 = execute_stage_request(
        research_req_id,
        "research",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=research_pub[2],
    )
    assert outcome1.outcome == "succeeded"

    ep_after_research = _fetch_episode(database_url, episode_id)
    assert ep_after_research["status"] == "researching"
    assert ep_after_research["research_completed_at"] is not None
    assert ep_after_research["research_payload"] is not None
    assert len(_fetch_sources(database_url, episode_id)) == 3

    requests_after_research = _fetch_requests(database_url, episode_id)
    assert [r["stage"] for r in requests_after_research] == ["research", "script"]
    assert requests_after_research[0]["status"] == "completed"
    assert requests_after_research[0]["attempt_count"] == 1
    assert requests_after_research[1]["status"] == "pending"
    script_req_id = requests_after_research[1]["id"]

    # Stage 2: dispatch + run script.
    published.clear()
    dispatch_outbox_once(
        fake_publish,
        settings=test_settings,
        database_url=database_url,
    )
    script_pub = next(
        p for p in published if p[1]["request_id"] == str(script_req_id)
    )
    assert script_pub[0] == "brief_it.tasks.run_script"

    outcome2 = execute_stage_request(
        script_req_id,
        "script",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=script_pub[2],
    )
    assert outcome2.outcome == "succeeded"

    ep_after_script = _fetch_episode(database_url, episode_id)
    assert ep_after_script["status"] == "scripting"
    assert ep_after_script["script_completed_at"] is not None
    assert ep_after_script["headline"]
    assert ep_after_script["transcript_text"]

    requests_after_script = _fetch_requests(database_url, episode_id)
    assert [r["stage"] for r in requests_after_script] == [
        "research",
        "script",
        "audio",
    ]
    audio_req_id = requests_after_script[2]["id"]

    # Stage 3: dispatch + run audio -> episode ready.
    published.clear()
    dispatch_outbox_once(
        fake_publish,
        settings=test_settings,
        database_url=database_url,
    )
    audio_pub = next(p for p in published if p[1]["request_id"] == str(audio_req_id))
    assert audio_pub[0] == "brief_it.tasks.run_audio"

    outcome3 = execute_stage_request(
        audio_req_id,
        "audio",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=audio_pub[2],
    )
    assert outcome3.outcome == "succeeded"

    ep_ready = _fetch_episode(database_url, episode_id)
    assert ep_ready["status"] == "ready"
    assert ep_ready["ready_at"] is not None
    assert 30 <= ep_ready["audio_duration_seconds"] <= 300

    attempts = _fetch_attempts(database_url, episode_id)
    assert [(a["stage"], a["status"]) for a in attempts] == [
        ("research", "succeeded"),
        ("script", "succeeded"),
        ("audio", "succeeded"),
    ]

    # Idempotent redelivery of completed stage is a clean no-op.
    redelivery = execute_stage_request(
        research_req_id,
        "research",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=research_pub[2],
    )
    assert redelivery.outcome == "skipped"
    assert len(_fetch_attempts(database_url, episode_id)) == 3


def test_broker_outage_preserves_pending_request_without_burning_attempts(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    now = datetime.now(UTC)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        now=now,
    )

    def broken_broker(_name: str, _kwargs: dict[str, Any], _task_id: str) -> None:
        raise ConnectionError("Redis unavailable")

    summary = dispatch_outbox_once(
        broken_broker,
        settings=test_settings,
        database_url=database_url,
        now=now,
    )
    assert summary.broker_failures >= 1

    reqs = _fetch_requests(database_url, episode_id)
    assert reqs[0]["id"] == request_id
    assert reqs[0]["status"] == "pending"
    assert reqs[0]["attempt_count"] == 0
    assert reqs[0]["last_error"] == "BROKER_PUBLISH_FAILED"
    assert reqs[0]["available_at"] > now

    # Once broker recovers and backoff elapses, dispatch succeeds.
    published: list[str] = []
    recovered_summary = dispatch_outbox_once(
        lambda _n, kw, _tid: published.append(kw["request_id"]),
        settings=test_settings,
        database_url=database_url,
        now=now + timedelta(seconds=test_settings.broker_backoff_seconds + 1),
    )
    assert recovered_summary.dispatched >= 1
    assert str(request_id) in published


def test_skip_locked_prevents_concurrent_double_claiming(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    now = datetime.now(UTC)

    # Create a second briefing so we can insert two active manual episodes simultaneously.
    second_briefing_id = uuid4()
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            INSERT INTO briefings (id, user_id, title, prompt, language, cover_theme)
            VALUES (%s, %s, 'Second Briefing', 'Track climate tech.', 'en', 'slate')
            """,
            (second_briefing_id, db_sandbox["user_id"]),
        )

    _, req1_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        now=now,
    )
    _, req2_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=second_briefing_id,
        now=now,
    )

    with (
        psycopg.connect(database_url, row_factory=dict_row) as holder_conn,
        psycopg.connect(database_url, row_factory=dict_row) as worker_conn,
        holder_conn.transaction(),
        holder_conn.cursor() as cur,
    ):
        cur.execute(
            "SELECT id FROM generation_requests WHERE id = %s FOR UPDATE",
            (req1_id,),
        )
        claimed = claim_pending_requests(worker_conn, test_settings, now=now)

    claimed_ids = {item.id for item in claimed}
    assert req1_id not in claimed_ids
    assert req2_id in claimed_ids


def test_reconcile_stalled_requests_requeues_then_fails_after_max_attempts(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    now = datetime.now(UTC)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        max_attempts=2,
        now=now,
    )

    # Simulate attempt 1 dispatched and stalled past its lease.
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            UPDATE generation_requests
            SET status = 'dispatched',
                attempt_count = 1,
                lease_expires_at = %s,
                celery_task_id = 'stalled-task-1'
            WHERE id = %s
            """,
            (now - timedelta(seconds=10), request_id),
        )
        cur.execute(
            """
            INSERT INTO episode_attempts (
                episode_id, generation_request_id, stage, attempt_number, status
            )
            VALUES (%s, %s, 'research', 1, 'running')
            """,
            (episode_id, request_id),
        )

    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        first_reconcile = reconcile_stalled_requests(conn, test_settings, now=now)
    assert first_reconcile.requeued == 1

    reqs = _fetch_requests(database_url, episode_id)
    assert reqs[0]["status"] == "pending"
    assert reqs[0]["attempt_count"] == 1
    assert _fetch_attempts(database_url, episode_id)[0]["status"] == "timed_out"

    # Simulate attempt 2 (max_attempts=2) stalling as well -> episode marked failed.
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            UPDATE generation_requests
            SET status = 'dispatched',
                attempt_count = 2,
                lease_expires_at = %s,
                celery_task_id = 'stalled-task-2'
            WHERE id = %s
            """,
            (now - timedelta(seconds=1), request_id),
        )
        cur.execute(
            """
            INSERT INTO episode_attempts (
                episode_id, generation_request_id, stage, attempt_number, status
            )
            VALUES (%s, %s, 'research', 2, 'running')
            """,
            (episode_id, request_id),
        )

    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        second_reconcile = reconcile_stalled_requests(conn, test_settings, now=now)
    assert second_reconcile.failed == 1

    ep = _fetch_episode(database_url, episode_id)
    assert ep["status"] == "failed"
    assert ep["failed_stage"] == "research"
    assert ep["error_code"] == "MAX_ATTEMPTS_EXHAUSTED"


def test_stage_retry_preserves_prior_stage_outputs_and_non_retryable_fails_cleanly(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    episode_id, research_req_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        max_attempts=3,
    )

    class FlakyScriptProvider:
        provider_name = "fixture"
        model_name: str | None = "flaky-script"
        prompt_version: str | None = "test-v1"

        def __init__(self) -> None:
            self.calls = 0

        def run(
            self,
            context: EpisodeContext,
            *,
            research_payload: dict[str, Any],
            sources: list[SourceItem],
        ) -> ScriptResult:
            self.calls += 1
            if self.calls == 1:
                raise StageExecutionError(
                    "TEMP_LLM_ERROR",
                    "Temporary script generation failure.",
                    retryable=True,
                )
            return FixtureScriptProvider().run(
                context,
                research_payload=research_payload,
                sources=sources,
            )

    class BrokenAudioProvider:
        provider_name = "fixture"
        model_name: str | None = "broken-audio"
        prompt_version: str | None = "test-v1"

        def run(
            self,
            context: EpisodeContext,
            *,
            script_text: str,
            transcript_text: str,
        ) -> AudioResult:
            raise StageExecutionError(
                "UNSUPPORTED_VOICE",
                "Audio synthesis failed for this language.",
                retryable=False,
            )

    providers = PipelineProviders(
        research=FixtureResearchProvider(),
        script=FlakyScriptProvider(),
        audio=BrokenAudioProvider(),
    )

    # Complete research cleanly.
    assert (
        execute_stage_request(
            research_req_id,
            "research",
            providers=providers,
            settings=test_settings,
            database_url=database_url,
        ).outcome
        == "succeeded"
    )
    script_req_id = _fetch_requests(database_url, episode_id)[1]["id"]

    # First script attempt fails transiently -> requeued, research outputs preserved.
    first_script = execute_stage_request(
        script_req_id,
        "script",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
    )
    assert first_script.outcome == "requeued"
    assert len(_fetch_sources(database_url, episode_id)) == 3
    assert _fetch_episode(database_url, episode_id)["research_completed_at"] is not None

    # Second script attempt succeeds.
    second_script = execute_stage_request(
        script_req_id,
        "script",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
    )
    assert second_script.outcome == "succeeded"

    audio_req_id = _fetch_requests(database_url, episode_id)[2]["id"]
    audio_outcome = execute_stage_request(
        audio_req_id,
        "audio",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
    )
    assert audio_outcome.outcome == "failed"

    ep_failed = _fetch_episode(database_url, episode_id)
    assert ep_failed["status"] == "failed"
    assert ep_failed["failed_stage"] == "audio"
    assert ep_failed["error_code"] == "UNSUPPORTED_VOICE"
    # Research and script outputs remain persisted on the failed episode.
    assert ep_failed["research_completed_at"] is not None
    assert ep_failed["script_completed_at"] is not None
    assert ep_failed["transcript_text"] is not None


def test_zombie_worker_commit_is_fenced_after_lease_reconciliation(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
    )

    published: list[tuple[str, dict[str, Any], str]] = []
    dispatch_outbox_once(
        lambda name, kwargs, task_id: published.append((name, kwargs, task_id)),
        settings=test_settings,
        database_url=database_url,
    )
    task_id = next(p[2] for p in published if p[1]["request_id"] == str(request_id))

    class SlowResearchProvider(FixtureResearchProvider):
        def run(self, context: EpisodeContext):  # type: ignore[override]
            # Simulate lease reconciliation expiring this attempt mid-execution.
            with (
                psycopg.connect(database_url, row_factory=dict_row) as conn,
                conn.transaction(),
                conn.cursor() as cur,
            ):
                cur.execute(
                    """
                    UPDATE episode_attempts
                    SET status = 'timed_out', finished_at = now()
                    WHERE generation_request_id = %s AND status = 'running'
                    """,
                    (request_id,),
                )
                cur.execute(
                    """
                    UPDATE generation_requests
                    SET status = 'pending',
                        celery_task_id = NULL,
                        lease_expires_at = NULL
                    WHERE id = %s
                    """,
                    (request_id,),
                )
            return super().run(context)

    providers = PipelineProviders(
        research=SlowResearchProvider(),
        script=FixtureScriptProvider(),
        audio=FixtureAudioProvider(),
    )

    outcome = execute_stage_request(
        request_id,
        "research",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=task_id,
    )
    assert outcome.outcome == "skipped"
    assert outcome.reason == "superseded_before_commit"

    # Episode must NOT have been mutated by the zombie worker, and request stays pending.
    ep = _fetch_episode(database_url, episode_id)
    assert ep["research_completed_at"] is None
    assert len(_fetch_sources(database_url, episode_id)) == 0
    assert _fetch_requests(database_url, episode_id)[0]["status"] == "pending"


def test_delivery_lease_expirations_do_not_exhaust_execution_attempts(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    current = datetime.now(UTC)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        max_attempts=2,
        now=current,
    )

    published: list[tuple[str, dict[str, Any], str]] = []

    def fake_publish(name: str, kwargs: dict[str, Any], task_id: str) -> None:
        published.append((name, kwargs, task_id))

    # Expire delivery leases 3 times (> max_attempts=2) with no worker ever starting.
    for _ in range(3):
        published.clear()
        summary = dispatch_outbox_once(
            fake_publish,
            settings=test_settings,
            database_url=database_url,
            now=current,
        )
        assert summary.dispatched >= 1
        req = _fetch_requests(database_url, episode_id)[0]
        assert req["status"] == "dispatched"
        assert req["attempt_count"] == 0
        assert req["lease_expires_at"] == current + timedelta(
            seconds=test_settings.delivery_lease_seconds
        )

        # Advance past delivery_lease_seconds without starting execution.
        current += timedelta(seconds=test_settings.delivery_lease_seconds + 1)
        with psycopg.connect(database_url, row_factory=dict_row) as conn:
            reconciled = reconcile_stalled_requests(conn, test_settings, now=current)
        assert reconciled.requeued == 1
        assert reconciled.failed == 0

        req_after = _fetch_requests(database_url, episode_id)[0]
        assert req_after["status"] == "pending"
        assert req_after["attempt_count"] == 0
        assert req_after["celery_task_id"] is None
        assert req_after["last_error"] == "DELIVERY_LEASE_EXPIRED"
        assert _fetch_episode(database_url, episode_id)["status"] == "queued"

        current += timedelta(seconds=test_settings.broker_backoff_seconds + 1)

    # Once a worker actually picks up a fresh claim, execution succeeds on attempt 1.
    published.clear()
    dispatch_outbox_once(
        fake_publish,
        settings=test_settings,
        database_url=database_url,
        now=current,
    )
    fresh_task_id = next(
        p[2] for p in published if p[1]["request_id"] == str(request_id)
    )
    outcome = execute_stage_request(
        request_id,
        "research",
        providers=build_providers(test_settings),
        settings=test_settings,
        database_url=database_url,
        celery_task_id=fresh_task_id,
        now=current,
    )
    assert outcome.outcome == "succeeded"
    assert _fetch_requests(database_url, episode_id)[0]["attempt_count"] == 1


def test_late_broker_delivery_is_rejected_after_requeue_to_pending(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    current = datetime.now(UTC)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        now=current,
    )

    published: list[tuple[str, dict[str, Any], str]] = []
    dispatch_outbox_once(
        lambda name, kwargs, task_id: published.append((name, kwargs, task_id)),
        settings=test_settings,
        database_url=database_url,
        now=current,
    )
    stale_task_id = next(
        p[2] for p in published if p[1]["request_id"] == str(request_id)
    )

    # Reconcile expired delivery back to pending with backoff and NULL celery_task_id.
    reconcile_time = current + timedelta(seconds=test_settings.delivery_lease_seconds + 1)
    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        reconciled = reconcile_stalled_requests(conn, test_settings, now=reconcile_time)
    assert reconciled.requeued == 1

    # Late delivery of the old broker message must NOT start work on the pending row.
    outcome = execute_stage_request(
        request_id,
        "research",
        providers=build_providers(test_settings),
        settings=test_settings,
        database_url=database_url,
        celery_task_id=stale_task_id,
        now=reconcile_time,
    )
    assert outcome.outcome == "skipped"
    assert outcome.reason == "stale_task_id"

    req = _fetch_requests(database_url, episode_id)[0]
    assert req["status"] == "pending"
    assert req["attempt_count"] == 0
    assert len(_fetch_attempts(database_url, episode_id)) == 0


def test_expired_running_attempt_is_not_restarted_under_same_claim(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    current = datetime.now(UTC)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
        max_attempts=1,
        now=current,
    )

    published: list[tuple[str, dict[str, Any], str]] = []
    dispatch_outbox_once(
        lambda name, kwargs, task_id: published.append((name, kwargs, task_id)),
        settings=test_settings,
        database_url=database_url,
        now=current,
    )
    task_id = next(p[2] for p in published if p[1]["request_id"] == str(request_id))

    # Simulate an in-flight attempt 1 owned by this claim whose execution lease is set.
    lease_expiry = current + timedelta(seconds=test_settings.execution_lease_seconds)
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            UPDATE generation_requests
            SET attempt_count = 1,
                lease_expires_at = %s
            WHERE id = %s
            """,
            (lease_expiry, request_id),
        )
        cur.execute(
            """
            INSERT INTO episode_attempts (
                episode_id,
                generation_request_id,
                stage,
                attempt_number,
                status,
                celery_task_id,
                started_at
            )
            VALUES (%s, %s, 'research', 1, 'running', %s, %s)
            """,
            (episode_id, request_id, task_id, current),
        )

    providers = build_providers(test_settings)

    # 1. Duplicate delivery while lease is still active is skipped.
    active_dup = execute_stage_request(
        request_id,
        "research",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=task_id,
        now=current + timedelta(seconds=10),
    )
    assert active_dup.outcome == "skipped"
    assert active_dup.reason == "attempt_already_running"

    # 2. Duplicate delivery after lease expiry must also be skipped without restarting
    #    under the same claim or exceeding max_attempts=1.
    after_expiry = lease_expiry + timedelta(seconds=5)
    expired_dup = execute_stage_request(
        request_id,
        "research",
        providers=providers,
        settings=test_settings,
        database_url=database_url,
        celery_task_id=task_id,
        now=after_expiry,
    )
    assert expired_dup.outcome == "skipped"
    assert expired_dup.reason == "lease_expired"

    attempts = _fetch_attempts(database_url, episode_id)
    assert len(attempts) == 1
    assert attempts[0]["status"] == "running"
    assert _fetch_requests(database_url, episode_id)[0]["attempt_count"] == 1

    # 3. Reconciliation handles the expired attempt and enforces max_attempts=1.
    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        reconciled = reconcile_stalled_requests(conn, test_settings, now=after_expiry)
    assert reconciled.failed == 1
    assert _fetch_attempts(database_url, episode_id)[0]["status"] == "timed_out"
    assert _fetch_episode(database_url, episode_id)["status"] == "failed"
    assert _fetch_episode(database_url, episode_id)["error_code"] == "MAX_ATTEMPTS_EXHAUSTED"


def _wait_until_session_blocks_waiter(
    cur: psycopg.Cursor[dict[str, Any]],
    *,
    timeout_seconds: float = 5.0,
) -> bool:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        # Refresh PostgreSQL's per-transaction stats snapshot so newly blocked
        # sessions appear in pg_stat_activity while this transaction holds its lock.
        cur.execute("SELECT pg_stat_clear_snapshot()")
        cur.execute(
            """
            SELECT 1
            FROM pg_stat_activity
            WHERE pid <> pg_backend_pid()
              AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
            LIMIT 1
            """
        )
        if cur.fetchone() is not None:
            return True
        time.sleep(0.01)
    return False


def test_claim_lease_starts_after_episode_lock_wait(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    short_settings = replace(test_settings, dispatch_lease_seconds=20)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
    )

    lock_acquired = threading.Event()
    dispatcher_blocked = threading.Event()
    release_boundary: list[datetime] = []

    def hold_episode_lock() -> None:
        with (
            psycopg.connect(database_url, row_factory=dict_row) as conn,
            conn.transaction(),
            conn.cursor() as cur,
        ):
            cur.execute("SELECT id FROM episodes WHERE id = %s FOR UPDATE", (episode_id,))
            lock_acquired.set()
            if _wait_until_session_blocks_waiter(cur):
                dispatcher_blocked.set()
            release_boundary.append(datetime.now(UTC))

    observed_claim_leases: list[datetime] = []

    def inspecting_publish(_name: str, kwargs: dict[str, Any], _task_id: str) -> None:
        if kwargs["request_id"] == str(request_id):
            req = _fetch_requests(database_url, episode_id)[0]
            assert req["status"] == "claimed"
            assert req["lease_expires_at"] is not None
            observed_claim_leases.append(req["lease_expires_at"])

    locker = threading.Thread(target=hold_episode_lock)
    locker.start()
    assert lock_acquired.wait(timeout=5)

    try:
        summary = dispatch_outbox_once(
            inspecting_publish,
            settings=short_settings,
            database_url=database_url,
        )
    finally:
        locker.join(timeout=5)

    assert dispatcher_blocked.is_set()
    assert summary.dispatched >= 1
    assert len(observed_claim_leases) == 1
    lease_started_at = observed_claim_leases[0] - timedelta(
        seconds=short_settings.dispatch_lease_seconds
    )
    assert lease_started_at >= release_boundary[0]


def test_superseded_lease_refresh_skips_provider_call(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    database_url: str = db_sandbox["database_url"]
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
    )

    published: list[tuple[str, dict[str, Any], str]] = []
    dispatch_outbox_once(
        lambda name, kwargs, task_id: published.append((name, kwargs, task_id)),
        settings=test_settings,
        database_url=database_url,
    )
    task_id = next(p[2] for p in published if p[1]["request_id"] == str(request_id))

    real_refresh = pipeline_module._refresh_execution_lease

    def supersede_then_refresh(
        conn: psycopg.Connection[dict[str, Any]],
        prepared: Any,
        settings: WorkerSettings,
    ) -> bool:
        # Simulate reconciliation timing out the attempt after prepare commits.
        with (
            psycopg.connect(database_url, row_factory=dict_row) as rec_conn,
            rec_conn.transaction(),
            rec_conn.cursor() as cur,
        ):
            cur.execute(
                """
                UPDATE episode_attempts
                SET status = 'timed_out', finished_at = now()
                WHERE id = %s
                """,
                (prepared.attempt_id,),
            )
            cur.execute(
                """
                UPDATE generation_requests
                SET status = 'pending',
                    celery_task_id = NULL,
                    lease_expires_at = NULL
                WHERE id = %s
                """,
                (request_id,),
            )
        return real_refresh(conn, prepared, settings)

    monkeypatch.setattr(pipeline_module, "_refresh_execution_lease", supersede_then_refresh)

    class CountingResearchProvider(FixtureResearchProvider):
        def __init__(self) -> None:
            super().__init__(stage_delay_seconds=0.0)
            self.calls = 0

        def run(self, context: EpisodeContext):  # type: ignore[override]
            self.calls += 1
            return super().run(context)

    research_provider = CountingResearchProvider()
    outcome = execute_stage_request(
        request_id,
        "research",
        providers=PipelineProviders(
            research=research_provider,
            script=FixtureScriptProvider(stage_delay_seconds=0.0),
            audio=FixtureAudioProvider(stage_delay_seconds=0.0),
        ),
        settings=test_settings,
        database_url=database_url,
        celery_task_id=task_id,
    )

    assert outcome.outcome == "skipped"
    assert outcome.reason == "superseded_before_execution"
    assert research_provider.calls == 0
    assert _fetch_requests(database_url, episode_id)[0]["status"] == "pending"


def test_expired_lease_refresh_does_not_renew_or_call_provider(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    database_url: str = db_sandbox["database_url"]
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
    )

    published: list[tuple[str, dict[str, Any], str]] = []
    dispatch_outbox_once(
        lambda name, kwargs, task_id: published.append((name, kwargs, task_id)),
        settings=test_settings,
        database_url=database_url,
    )
    task_id = next(p[2] for p in published if p[1]["request_id"] == str(request_id))

    real_refresh = pipeline_module._refresh_execution_lease
    expired_at = datetime.now(UTC) - timedelta(seconds=5)

    def expire_lease_then_refresh(
        conn: psycopg.Connection[dict[str, Any]],
        prepared: Any,
        settings: WorkerSettings,
    ) -> bool:
        # Simulate worker pause past execution_lease_seconds before reconciliation runs.
        with (
            psycopg.connect(database_url, row_factory=dict_row) as exp_conn,
            exp_conn.transaction(),
            exp_conn.cursor() as cur,
        ):
            cur.execute(
                """
                UPDATE generation_requests
                SET lease_expires_at = %s
                WHERE id = %s
                """,
                (expired_at, request_id),
            )
        return real_refresh(conn, prepared, settings)

    monkeypatch.setattr(pipeline_module, "_refresh_execution_lease", expire_lease_then_refresh)

    class CountingResearchProvider(FixtureResearchProvider):
        def __init__(self) -> None:
            super().__init__(stage_delay_seconds=0.0)
            self.calls = 0

        def run(self, context: EpisodeContext):  # type: ignore[override]
            self.calls += 1
            return super().run(context)

    research_provider = CountingResearchProvider()
    outcome = execute_stage_request(
        request_id,
        "research",
        providers=PipelineProviders(
            research=research_provider,
            script=FixtureScriptProvider(stage_delay_seconds=0.0),
            audio=FixtureAudioProvider(stage_delay_seconds=0.0),
        ),
        settings=test_settings,
        database_url=database_url,
        celery_task_id=task_id,
    )

    assert outcome.outcome == "skipped"
    assert outcome.reason == "superseded_before_execution"
    assert research_provider.calls == 0
    # Lease must stay expired so reconciliation can recover the stalled attempt.
    req = _fetch_requests(database_url, episode_id)[0]
    assert req["status"] == "dispatched"
    assert req["lease_expires_at"] == expired_at
    assert _fetch_attempts(database_url, episode_id)[0]["status"] == "running"


def test_execution_lease_starts_after_lock_wait_and_prepare_commit(
    db_sandbox: dict[str, Any],
    test_settings: WorkerSettings,
) -> None:
    database_url: str = db_sandbox["database_url"]
    short_settings = replace(test_settings, execution_lease_seconds=30)
    episode_id, request_id = insert_queued_episode(
        database_url,
        user_id=db_sandbox["user_id"],
        briefing_id=db_sandbox["briefing_id"],
    )

    published: list[tuple[str, dict[str, Any], str]] = []
    dispatch_outbox_once(
        lambda name, kwargs, task_id: published.append((name, kwargs, task_id)),
        settings=short_settings,
        database_url=database_url,
    )
    task_id = next(p[2] for p in published if p[1]["request_id"] == str(request_id))

    lock_acquired = threading.Event()
    worker_blocked = threading.Event()
    release_boundary: list[datetime] = []

    def hold_episode_lock() -> None:
        with (
            psycopg.connect(database_url, row_factory=dict_row) as conn,
            conn.transaction(),
            conn.cursor() as cur,
        ):
            cur.execute("SELECT id FROM episodes WHERE id = %s FOR UPDATE", (episode_id,))
            lock_acquired.set()
            if _wait_until_session_blocks_waiter(cur):
                worker_blocked.set()
            release_boundary.append(datetime.now(UTC))

    observed_lease: list[datetime] = []
    observed_attempt_count: list[int] = []

    class InspectingResearchProvider(FixtureResearchProvider):
        def run(self, context: EpisodeContext):  # type: ignore[override]
            req = _fetch_requests(database_url, episode_id)[0]
            observed_lease.append(req["lease_expires_at"])
            observed_attempt_count.append(int(req["attempt_count"]))
            return super().run(context)

    locker = threading.Thread(target=hold_episode_lock)
    locker.start()
    assert lock_acquired.wait(timeout=5)

    try:
        outcome = execute_stage_request(
            request_id,
            "research",
            providers=PipelineProviders(
                research=InspectingResearchProvider(stage_delay_seconds=0.0),
                script=FixtureScriptProvider(stage_delay_seconds=0.0),
                audio=FixtureAudioProvider(stage_delay_seconds=0.0),
            ),
            settings=short_settings,
            database_url=database_url,
            celery_task_id=task_id,
        )
    finally:
        locker.join(timeout=5)

    assert outcome.outcome == "succeeded"
    assert worker_blocked.is_set()
    assert observed_attempt_count == [1]
    assert len(observed_lease) == 1
    assert len(release_boundary) == 1
    # Execution lease must start no earlier than the lock-release boundary.
    lease_started_at = observed_lease[0] - timedelta(
        seconds=short_settings.execution_lease_seconds
    )
    assert lease_started_at >= release_boundary[0]


def test_migration_0003_db_constraints_enforced(db_sandbox: dict[str, Any]) -> None:
    """Verify composite FK and 300-second duration cap constraints from migration 0003."""
    database_url: str = db_sandbox["database_url"]
    user_id: UUID = db_sandbox["user_id"]
    briefing_id: UUID = db_sandbox["briefing_id"]
    now = datetime.now(UTC)

    # 1. max_duration_seconds = 301 must fail CHECK constraint.
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        pytest.raises(psycopg.errors.CheckViolation),
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            INSERT INTO episodes (
                briefing_id, user_id, trigger_type, briefing_title_snapshot,
                prompt_snapshot, language, max_duration_seconds,
                coverage_start_at, coverage_end_at
            )
            VALUES (%s, %s, 'manual', 'Title', 'Prompt', 'en', 301, %s, %s)
            """,
            (briefing_id, user_id, now - timedelta(hours=1), now),
        )

    # 2. Cross-stage attempt -> request FK must fail ForeignKeyViolation.
    episode_id, research_req_id = insert_queued_episode(
        database_url,
        user_id=user_id,
        briefing_id=briefing_id,
    )
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        pytest.raises(psycopg.errors.ForeignKeyViolation),
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            INSERT INTO episode_attempts (
                episode_id, generation_request_id, stage, attempt_number, status
            )
            VALUES (%s, %s, 'script', 1, 'running')
            """,
            (episode_id, research_req_id),
        )

    # 3. Direct delete of referenced generation_request is blocked, while episode cascade succeeds.
    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            INSERT INTO episode_attempts (
                episode_id, generation_request_id, stage, attempt_number, status
            )
            VALUES (%s, %s, 'research', 1, 'succeeded')
            """,
            (episode_id, research_req_id),
        )

    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        pytest.raises(psycopg.errors.ForeignKeyViolation),
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            "DELETE FROM generation_requests WHERE id = %s",
            (research_req_id,),
        )

    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute("DELETE FROM episodes WHERE id = %s", (episode_id,))
