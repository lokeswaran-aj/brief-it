from __future__ import annotations

import os
import socket
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

PipelineMode = Literal["fixture"]
SUPPORTED_PIPELINE_MODES: tuple[PipelineMode, ...] = ("fixture",)


def _parse_int_env(name: str, default: int, *, minimum: int = 1) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        parsed = int(raw.strip())
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer, got {raw!r}") from exc
    if parsed < minimum:
        raise ValueError(f"{name} must be >= {minimum}, got {parsed}")
    return parsed


def _parse_float_env(name: str, default: float, *, minimum: float = 0.0) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        parsed = float(raw.strip())
    except ValueError as exc:
        raise ValueError(f"{name} must be a number, got {raw!r}") from exc
    if parsed < minimum:
        raise ValueError(f"{name} must be >= {minimum}, got {parsed}")
    return parsed


def _parse_pipeline_mode(raw: str | None) -> PipelineMode:
    value = (raw or "fixture").strip().lower()
    if value not in SUPPORTED_PIPELINE_MODES:
        supported = ", ".join(SUPPORTED_PIPELINE_MODES)
        raise ValueError(
            f"BRIEF_IT_PIPELINE_MODE must be one of ({supported}), got {raw!r}"
        )
    return value  # type: ignore[return-value]


@dataclass(frozen=True, slots=True)
class WorkerSettings:
    database_url: str
    redis_url: str
    pipeline_mode: PipelineMode
    worker_id: str
    dispatch_interval_seconds: float
    dispatch_batch_size: int
    dispatch_lease_seconds: int
    delivery_lease_seconds: int
    execution_lease_seconds: int
    retry_backoff_seconds: int
    broker_backoff_seconds: int
    fixture_stage_delay_seconds: float


def load_settings() -> WorkerSettings:
    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it",
    ).strip()
    redis_url = os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0").strip()
    worker_id = os.getenv("BRIEF_IT_WORKER_ID", "").strip() or (
        f"{socket.gethostname()}:{os.getpid()}"
    )

    return WorkerSettings(
        database_url=database_url,
        redis_url=redis_url,
        pipeline_mode=_parse_pipeline_mode(os.getenv("BRIEF_IT_PIPELINE_MODE")),
        worker_id=worker_id,
        dispatch_interval_seconds=_parse_float_env(
            "BRIEF_IT_DISPATCH_INTERVAL_SECONDS",
            3.0,
            minimum=0.5,
        ),
        dispatch_batch_size=_parse_int_env(
            "BRIEF_IT_DISPATCH_BATCH_SIZE",
            20,
            minimum=1,
        ),
        dispatch_lease_seconds=_parse_int_env(
            "BRIEF_IT_DISPATCH_LEASE_SECONDS",
            60,
            minimum=5,
        ),
        delivery_lease_seconds=_parse_int_env(
            "BRIEF_IT_DELIVERY_LEASE_SECONDS",
            120,
            minimum=10,
        ),
        execution_lease_seconds=_parse_int_env(
            "BRIEF_IT_EXECUTION_LEASE_SECONDS",
            600,
            minimum=15,
        ),
        retry_backoff_seconds=_parse_int_env(
            "BRIEF_IT_RETRY_BACKOFF_SECONDS",
            10,
            minimum=1,
        ),
        broker_backoff_seconds=_parse_int_env(
            "BRIEF_IT_BROKER_BACKOFF_SECONDS",
            5,
            minimum=1,
        ),
        fixture_stage_delay_seconds=_parse_float_env(
            "BRIEF_IT_FIXTURE_STAGE_DELAY_SECONDS",
            1.5,
            minimum=0.0,
        ),
    )


@lru_cache(maxsize=1)
def get_settings() -> WorkerSettings:
    return load_settings()
