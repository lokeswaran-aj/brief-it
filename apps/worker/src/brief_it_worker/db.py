from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from brief_it_worker.config import get_settings

_pool: ConnectionPool[psycopg.Connection[dict[str, Any]]] | None = None


def _get_pool() -> ConnectionPool[psycopg.Connection[dict[str, Any]]]:
    global _pool
    if _pool is None:
        settings = get_settings()
        _pool = ConnectionPool(
            conninfo=settings.database_url,
            min_size=1,
            max_size=8,
            kwargs={"row_factory": dict_row},
            open=True,
        )
    return _pool


def reset_pool_after_fork() -> None:
    """Discard any inherited pool reference inside a freshly forked worker process."""
    global _pool
    _pool = None


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def db_connection(
    database_url: str | None = None,
) -> Iterator[psycopg.Connection[dict[str, Any]]]:
    """Yield a psycopg connection using dict rows.

    When `database_url` is provided, opens a dedicated connection for that call
    (useful in tests or custom scripts); otherwise checks out from the process pool.
    """
    if database_url is not None:
        with psycopg.connect(database_url, row_factory=dict_row) as conn:
            yield conn
        return

    pool = _get_pool()
    with pool.connection() as conn:
        yield conn
