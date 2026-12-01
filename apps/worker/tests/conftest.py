from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from psycopg.rows import dict_row

from brief_it_worker.config import WorkerSettings

DEFAULT_TEST_DATABASE_URL = "postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it"


def get_test_database_url() -> str:
    return os.getenv("TEST_DATABASE_URL") or os.getenv(
        "DATABASE_URL", DEFAULT_TEST_DATABASE_URL
    )


@pytest.fixture
def test_settings() -> WorkerSettings:
    return WorkerSettings(
        database_url=get_test_database_url(),
        redis_url="redis://127.0.0.1:6379/0",
        pipeline_mode="fixture",
        worker_id="test-worker:1",
        dispatch_interval_seconds=3.0,
        dispatch_batch_size=20,
        dispatch_lease_seconds=60,
        execution_lease_seconds=600,
        retry_backoff_seconds=5,
        broker_backoff_seconds=5,
        fixture_stage_delay_seconds=0.0,
    )


@pytest.fixture
def pg_database_url() -> str:
    url = get_test_database_url()
    try:
        with psycopg.connect(url, connect_timeout=2) as conn, conn.cursor() as cur:
            cur.execute("SELECT 1")
    except psycopg.Error as exc:
        pytest.skip(f"PostgreSQL unavailable for integration tests: {exc}")
    return url


@pytest.fixture
def db_sandbox(pg_database_url: str) -> Iterator[dict[str, Any]]:
    """Create an isolated user + briefing in Postgres and cascade-delete on teardown."""
    user_id = uuid4()
    briefing_id = uuid4()
    email = f"worker-test-{user_id}@example.test"

    with (
        psycopg.connect(pg_database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            INSERT INTO users (id, name, email, email_verified)
            VALUES (%s, %s, %s, true)
            """,
            (user_id, "Worker Test User", email),
        )
        cur.execute(
            """
            INSERT INTO briefings (id, user_id, title, prompt, language, cover_theme)
            VALUES (%s, %s, %s, %s, 'en', 'forest')
            """,
            (
                briefing_id,
                user_id,
                "Foundation Model Updates",
                "Track major foundation model releases and inference pricing shifts.",
            ),
        )

    try:
        yield {
            "database_url": pg_database_url,
            "user_id": user_id,
            "briefing_id": briefing_id,
        }
    finally:
        with (
            psycopg.connect(pg_database_url, row_factory=dict_row) as conn,
            conn.transaction(),
            conn.cursor() as cur,
        ):
            cur.execute("DELETE FROM users WHERE id = %s", (user_id,))


def insert_queued_episode(
    database_url: str,
    *,
    user_id: UUID,
    briefing_id: UUID,
    priority: int = 10,
    max_attempts: int = 3,
    now: datetime | None = None,
) -> tuple[UUID, UUID]:
    """Insert a queued episode and its initial pending research outbox request."""
    current = now or datetime.now(UTC)
    coverage_start = current - timedelta(hours=24)
    episode_id = uuid4()
    request_id = uuid4()

    with (
        psycopg.connect(database_url, row_factory=dict_row) as conn,
        conn.transaction(),
        conn.cursor() as cur,
    ):
        cur.execute(
            """
            INSERT INTO episodes (
                id,
                briefing_id,
                user_id,
                trigger_type,
                scheduled_for,
                briefing_title_snapshot,
                prompt_snapshot,
                language,
                max_duration_seconds,
                coverage_start_at,
                coverage_end_at,
                status,
                delivery_status,
                created_at,
                updated_at
            )
            VALUES (%s, %s, %s, 'manual', NULL, %s, %s, 'en', 300, %s, %s,
                    'queued', 'not_applicable', %s, %s)
            """,
            (
                episode_id,
                briefing_id,
                user_id,
                "Foundation Model Updates",
                "Track major foundation model releases and inference pricing shifts.",
                coverage_start,
                current,
                current,
                current,
            ),
        )
        cur.execute(
            """
            INSERT INTO generation_requests (
                id,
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
            VALUES (%s, %s, 'research', %s, 'pending', %s, %s, %s, %s, %s)
            """,
            (
                request_id,
                episode_id,
                f"episode:{episode_id}:stage:research:attempt:1",
                priority,
                current,
                max_attempts,
                current,
                current,
            ),
        )

    return episode_id, request_id
