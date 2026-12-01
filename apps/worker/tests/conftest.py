from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlparse
from uuid import UUID, uuid4

import psycopg
import pytest
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

from brief_it_worker.config import WorkerSettings


def _is_dedicated_test_dbname(db_name: str) -> bool:
    return db_name == "test" or db_name.endswith("_test")


def _effective_conn_target(conninfo: dict[str, Any]) -> tuple[str | None, str, str]:
    host = str(conninfo.get("hostaddr") or conninfo.get("host") or "").strip() or None
    port = str(conninfo.get("port") or "5432").strip()
    dbname = str(conninfo.get("dbname") or "").strip()
    return (host, port, dbname)


def validate_test_database_url(
    test_url: str | None,
    *,
    app_database_url: str | None = None,
) -> str:
    """Require an explicit, dedicated PostgreSQL test database URL."""
    cleaned = (test_url or "").strip()
    if not cleaned:
        raise ValueError(
            "TEST_DATABASE_URL must be set to a dedicated PostgreSQL test database "
            "(for example, postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it_test). "
            "Run `uv run pytest -m 'not integration'` to run unit tests without PostgreSQL."
        )

    parsed = urlparse(cleaned)
    if parsed.scheme not in ("postgresql", "postgres"):
        raise ValueError(
            f"TEST_DATABASE_URL must use a postgresql:// scheme, got {parsed.scheme!r}."
        )

    try:
        conninfo = conninfo_to_dict(cleaned)
    except psycopg.Error as exc:
        raise ValueError(f"TEST_DATABASE_URL is not a valid libpq connection URI: {exc}") from exc

    db_name = str(conninfo.get("dbname") or "").strip()
    if not db_name:
        raise ValueError("TEST_DATABASE_URL must specify a database name.")

    if not _is_dedicated_test_dbname(db_name):
        raise ValueError(
            "TEST_DATABASE_URL must target a dedicated test database named 'test' or "
            f"ending in '_test' (got {db_name!r}); refusing to touch an application database."
        )

    app_cleaned = (app_database_url or "").strip()
    if app_cleaned:
        try:
            app_conninfo = conninfo_to_dict(app_cleaned)
        except psycopg.Error:
            app_conninfo = None

        same_target = cleaned == app_cleaned or (
            app_conninfo is not None
            and _effective_conn_target(conninfo) == _effective_conn_target(app_conninfo)
        )
        if same_target:
            raise ValueError(
                "TEST_DATABASE_URL must not point to the same database as DATABASE_URL."
            )

    return cleaned


def get_test_database_url() -> str:
    error: str | None = None
    try:
        return validate_test_database_url(
            os.getenv("TEST_DATABASE_URL"),
            app_database_url=os.getenv("DATABASE_URL"),
        )
    except ValueError as exc:
        error = str(exc)
    pytest.fail(error, pytrace=False)


@pytest.fixture
def pg_database_url() -> str:
    url = get_test_database_url()
    connect_error: str | None = None
    connected_db = ""
    try:
        with psycopg.connect(url, connect_timeout=2) as conn, conn.cursor() as cur:
            cur.execute("SELECT current_database()")
            row = cur.fetchone()
            connected_db = str(row[0]) if row else ""
    except psycopg.Error as exc:
        connect_error = f"PostgreSQL unavailable at TEST_DATABASE_URL: {exc}"
    if connect_error is not None:
        pytest.fail(connect_error, pytrace=False)
    if not _is_dedicated_test_dbname(connected_db):
        pytest.fail(
            f"TEST_DATABASE_URL connected to non-test database {connected_db!r}; "
            "refusing to run integration tests.",
            pytrace=False,
        )
    return url


@pytest.fixture
def test_settings(pg_database_url: str) -> WorkerSettings:
    return WorkerSettings(
        database_url=pg_database_url,
        redis_url="redis://127.0.0.1:6379/0",
        pipeline_mode="fixture",
        worker_id="test-worker:1",
        dispatch_interval_seconds=3.0,
        dispatch_batch_size=20,
        dispatch_lease_seconds=60,
        delivery_lease_seconds=120,
        execution_lease_seconds=600,
        retry_backoff_seconds=5,
        broker_backoff_seconds=5,
        fixture_stage_delay_seconds=0.0,
    )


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
