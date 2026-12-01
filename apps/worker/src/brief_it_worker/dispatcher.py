from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg

from brief_it_worker.config import WorkerSettings, get_settings
from brief_it_worker.db import db_connection

logger = logging.getLogger(__name__)

# Constant 64-bit advisory lock key so overlapping Beat leaders serialize sweeps.
DISPATCHER_RECONCILE_LOCK_KEY = 7_421_903
MAX_RETRY_BACKOFF_SECONDS = 300

STAGE_TASK_NAMES: dict[str, str] = {
    "research": "brief_it.tasks.run_research",
    "script": "brief_it.tasks.run_script",
    "audio": "brief_it.tasks.run_audio",
}

NEXT_STAGE: dict[str, str | None] = {
    "research": "script",
    "script": "audio",
    "audio": None,
}

STAGE_COMPLETION_COLUMNS: dict[str, str] = {
    "research": "research_completed_at",
    "script": "script_completed_at",
    "audio": "ready_at",
}

TaskPublisher = Callable[[str, dict[str, Any], str], None]


@dataclass(frozen=True, slots=True)
class ClaimedRequest:
    id: UUID
    episode_id: UUID
    stage: str
    priority: int
    attempt_count: int
    max_attempts: int
    celery_task_id: str


@dataclass(frozen=True, slots=True)
class ReconcileSummary:
    requeued: int = 0
    failed: int = 0
    completed: int = 0
    cancelled: int = 0


@dataclass(frozen=True, slots=True)
class DispatchSummary:
    reconciled: ReconcileSummary
    claimed: int = 0
    dispatched: int = 0
    broker_failures: int = 0


def compute_retry_backoff_seconds(base_seconds: int, attempt_count: int) -> int:
    exponent = max(attempt_count - 1, 0)
    return min(base_seconds * (2**exponent), MAX_RETRY_BACKOFF_SECONDS)


def ensure_next_stage_request(
    cur: psycopg.Cursor[dict[str, Any]],
    *,
    episode_id: UUID,
    completed_stage: str,
    priority: int,
    max_attempts: int,
    now: datetime,
) -> None:
    next_stage = NEXT_STAGE.get(completed_stage)
    if next_stage is None:
        return

    idempotency_key = f"episode:{episode_id}:stage:{next_stage}:attempt:1"
    cur.execute(
        """
        INSERT INTO generation_requests (
            episode_id,
            stage,
            idempotency_key,
            status,
            priority,
            available_at,
            max_attempts,
            created_at,
            updated_at
        )
        VALUES (%s, %s, %s, 'pending', %s, %s, %s, %s, %s)
        ON CONFLICT (idempotency_key) DO NOTHING
        """,
        (
            episode_id,
            next_stage,
            idempotency_key,
            priority,
            now,
            max_attempts,
            now,
            now,
        ),
    )


def reconcile_stalled_requests(
    conn: psycopg.Connection[dict[str, Any]],
    settings: WorkerSettings,
    *,
    now: datetime | None = None,
) -> ReconcileSummary:
    """Requeue or fail claimed/dispatched outbox requests whose lease expired."""
    current_time = now or datetime.now(UTC)
    requeued = 0
    failed = 0
    completed = 0
    cancelled = 0

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "SELECT pg_try_advisory_xact_lock(%s) AS acquired",
            (DISPATCHER_RECONCILE_LOCK_KEY,),
        )
        lock_row = cur.fetchone()
        if not lock_row or not lock_row["acquired"]:
            return ReconcileSummary()

        cur.execute(
            """
                SELECT
                    id,
                    episode_id,
                    stage,
                    status,
                    priority,
                    attempt_count,
                    max_attempts
                FROM generation_requests
                WHERE status IN ('claimed', 'dispatched')
                  AND lease_expires_at IS NOT NULL
                  AND lease_expires_at <= %s
                ORDER BY lease_expires_at ASC
                LIMIT %s
                FOR UPDATE SKIP LOCKED
                """,
            (current_time, settings.dispatch_batch_size),
        )
        expired_rows = cur.fetchall()

        for req in expired_rows:
            request_id: UUID = req["id"]
            episode_id: UUID = req["episode_id"]
            stage: str = req["stage"]
            priority: int = req["priority"]
            attempt_count: int = req["attempt_count"]
            max_attempts: int = req["max_attempts"]

            # Lock order invariant: generation_requests -> episodes.
            cur.execute(
                """
                    SELECT
                        id,
                        status,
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

            cur.execute(
                """
                    UPDATE episode_attempts
                    SET status = 'timed_out',
                        error_code = 'LEASE_EXPIRED',
                        error_message = 'Stage execution timed out before finishing.',
                        finished_at = %s
                    WHERE generation_request_id = %s
                      AND status = 'running'
                    RETURNING id
                    """,
                (current_time, request_id),
            )
            timed_out_attempts = cur.fetchall()
            had_running_execution = len(timed_out_attempts) > 0

            if episode is None or episode["status"] == "failed":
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
                cancelled += 1
                continue

            completion_col = STAGE_COMPLETION_COLUMNS.get(stage)
            stage_already_done = episode["status"] == "ready" or (
                completion_col is not None and episode[completion_col] is not None
            )
            if stage_already_done:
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
                        priority=priority,
                        max_attempts=max_attempts,
                        now=current_time,
                    )
                completed += 1
                continue

            # Separate broker/delivery recovery from execution retry budgets:
            # if no worker ever started an attempt for this claim, requeue cleanly
            # without exhausting max_attempts.
            if not had_running_execution and attempt_count < max_attempts:
                available_at = current_time + timedelta(
                    seconds=settings.broker_backoff_seconds
                )
                cur.execute(
                    """
                        UPDATE generation_requests
                        SET status = 'pending',
                            available_at = %s,
                            claimed_by = NULL,
                            claimed_at = NULL,
                            lease_expires_at = NULL,
                            celery_task_id = NULL,
                            last_error = 'DELIVERY_LEASE_EXPIRED',
                            updated_at = %s
                        WHERE id = %s
                        """,
                    (available_at, current_time, request_id),
                )
                requeued += 1
            elif attempt_count < max_attempts:
                backoff = compute_retry_backoff_seconds(
                    settings.retry_backoff_seconds,
                    attempt_count,
                )
                available_at = current_time + timedelta(seconds=backoff)
                cur.execute(
                    """
                        UPDATE generation_requests
                        SET status = 'pending',
                            available_at = %s,
                            claimed_by = NULL,
                            claimed_at = NULL,
                            lease_expires_at = NULL,
                            celery_task_id = NULL,
                            last_error = 'LEASE_EXPIRED',
                            updated_at = %s
                        WHERE id = %s
                        """,
                    (available_at, current_time, request_id),
                )
                requeued += 1
            else:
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
                        "Generation timed out after repeated attempts. "
                        "Start a new episode to try again.",
                        current_time,
                        current_time,
                        episode_id,
                    ),
                )
                failed += 1

    return ReconcileSummary(
        requeued=requeued,
        failed=failed,
        completed=completed,
        cancelled=cancelled,
    )


def claim_pending_requests(
    conn: psycopg.Connection[dict[str, Any]],
    settings: WorkerSettings,
    *,
    now: datetime | None = None,
) -> list[ClaimedRequest]:
    """Claim due pending outbox rows with SKIP LOCKED before publishing to Redis."""
    current_time = now or datetime.now(UTC)
    claimed: list[ClaimedRequest] = []

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
                SELECT
                    id,
                    episode_id,
                    stage,
                    priority,
                    attempt_count,
                    max_attempts
                FROM generation_requests
                WHERE status = 'pending'
                  AND available_at <= %s
                ORDER BY priority DESC, available_at ASC, created_at ASC
                LIMIT %s
                FOR UPDATE SKIP LOCKED
                """,
            (current_time, settings.dispatch_batch_size),
        )
        pending_rows = cur.fetchall()

        for req in pending_rows:
            request_id: UUID = req["id"]
            episode_id: UUID = req["episode_id"]
            stage: str = req["stage"]
            priority: int = req["priority"]
            max_attempts: int = req["max_attempts"]

            if stage not in STAGE_TASK_NAMES:
                cur.execute(
                    """
                        UPDATE generation_requests
                        SET status = 'failed',
                            completed_at = %s,
                            last_error = 'UNKNOWN_STAGE',
                            updated_at = %s
                        WHERE id = %s
                        """,
                    (current_time, current_time, request_id),
                )
                continue

            # Lock order invariant: generation_requests -> episodes.
            cur.execute(
                """
                    SELECT id, status, research_completed_at, script_completed_at, ready_at
                    FROM episodes
                    WHERE id = %s
                    FOR UPDATE
                    """,
                (episode_id,),
            )
            episode = cur.fetchone()

            if episode is None or episode["status"] == "failed":
                cur.execute(
                    """
                        UPDATE generation_requests
                        SET status = 'cancelled',
                            completed_at = %s,
                            last_error = 'EPISODE_ALREADY_FAILED',
                            updated_at = %s
                        WHERE id = %s
                        """,
                    (current_time, current_time, request_id),
                )
                continue

            completion_col = STAGE_COMPLETION_COLUMNS.get(stage)
            stage_already_done = episode["status"] == "ready" or (
                completion_col is not None and episode[completion_col] is not None
            )
            if stage_already_done:
                cur.execute(
                    """
                        UPDATE generation_requests
                        SET status = 'completed',
                            completed_at = %s,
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
                        priority=priority,
                        max_attempts=max_attempts,
                        now=current_time,
                    )
                continue

            if int(req["attempt_count"]) >= max_attempts:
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
                continue

            # Claim the row for broker publication without consuming execution
            # attempt_count; workers increment attempt_count when execution starts.
            # Sample after locking the episode row so lock wait does not eat into the lease.
            claim_time = now if now is not None else datetime.now(UTC)
            claim_lease_expires_at = claim_time + timedelta(
                seconds=settings.dispatch_lease_seconds
            )
            task_id = str(uuid4())
            current_attempt_count = int(req["attempt_count"])
            cur.execute(
                """
                    UPDATE generation_requests
                    SET status = 'claimed',
                        claimed_by = %s,
                        claimed_at = %s,
                        lease_expires_at = %s,
                        celery_task_id = %s,
                        updated_at = %s
                    WHERE id = %s
                    """,
                (
                    settings.worker_id,
                    claim_time,
                    claim_lease_expires_at,
                    task_id,
                    claim_time,
                    request_id,
                ),
            )
            claimed.append(
                ClaimedRequest(
                    id=request_id,
                    episode_id=episode_id,
                    stage=stage,
                    priority=priority,
                    attempt_count=current_attempt_count,
                    max_attempts=max_attempts,
                    celery_task_id=task_id,
                )
            )

    return claimed


def _mark_request_dispatched(
    conn: psycopg.Connection[dict[str, Any]],
    req: ClaimedRequest,
    settings: WorkerSettings,
    *,
    now: datetime,
) -> None:
    delivery_lease_expires_at = now + timedelta(
        seconds=settings.delivery_lease_seconds
    )
    with conn.transaction(), conn.cursor() as cur:
        # Guard on status = 'claimed' so a fast worker's execution lease or
        # completion is never overwritten.
        cur.execute(
            """
                UPDATE generation_requests
                SET status = 'dispatched',
                    dispatched_at = %s,
                    lease_expires_at = %s,
                    updated_at = %s
                WHERE id = %s
                  AND status = 'claimed'
                  AND celery_task_id = %s
                """,
            (
                now,
                delivery_lease_expires_at,
                now,
                req.id,
                req.celery_task_id,
            ),
        )


def _release_claim_after_broker_error(
    conn: psycopg.Connection[dict[str, Any]],
    req: ClaimedRequest,
    settings: WorkerSettings,
    *,
    now: datetime,
) -> None:
    retry_at = now + timedelta(seconds=settings.broker_backoff_seconds)
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
                UPDATE generation_requests
                SET status = 'pending',
                    available_at = %s,
                    claimed_by = NULL,
                    claimed_at = NULL,
                    lease_expires_at = NULL,
                    celery_task_id = NULL,
                    last_error = 'BROKER_PUBLISH_FAILED',
                    updated_at = %s
                WHERE id = %s
                  AND status = 'claimed'
                  AND celery_task_id = %s
                """,
            (retry_at, now, req.id, req.celery_task_id),
        )


def dispatch_outbox_once(
    publisher: TaskPublisher,
    *,
    settings: WorkerSettings | None = None,
    database_url: str | None = None,
    now: datetime | None = None,
) -> DispatchSummary:
    """Run one reconciliation + pending-claim + broker-publish pass."""
    active_settings = settings or get_settings()
    current_time = now or datetime.now(UTC)

    with db_connection(database_url) as conn:
        reconciled = reconcile_stalled_requests(conn, active_settings, now=current_time)
        claimed = claim_pending_requests(conn, active_settings, now=current_time)

        dispatched = 0
        broker_failures = 0

        for req in claimed:
            task_name = STAGE_TASK_NAMES[req.stage]
            try:
                publisher(
                    task_name,
                    {"request_id": str(req.id)},
                    req.celery_task_id,
                )
            except Exception as exc:
                broker_failures += 1
                logger.warning(
                    "outbox_broker_publish_failed request_id=%s stage=%s error_type=%s",
                    req.id,
                    req.stage,
                    type(exc).__name__,
                )
                _release_claim_after_broker_error(
                    conn,
                    req,
                    active_settings,
                    now=datetime.now(UTC) if now is None else current_time,
                )
            else:
                dispatched += 1
                _mark_request_dispatched(
                    conn,
                    req,
                    active_settings,
                    now=datetime.now(UTC) if now is None else current_time,
                )

    return DispatchSummary(
        reconciled=reconciled,
        claimed=len(claimed),
        dispatched=dispatched,
        broker_failures=broker_failures,
    )
