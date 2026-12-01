from __future__ import annotations

from celery import Celery
from celery.signals import worker_process_init, worker_process_shutdown

from brief_it_worker.config import get_settings
from brief_it_worker.db import close_pool, reset_pool_after_fork


def create_celery_app() -> Celery:
    settings = get_settings()
    app = Celery(
        "brief_it_worker",
        broker=settings.redis_url,
        include=["brief_it_worker.tasks"],
    )

    app.conf.update(
        task_serializer="json",
        accept_content=["json"],
        result_serializer="json",
        timezone="UTC",
        enable_utc=True,
        # Postgres stores durable state; no Redis result backend required.
        task_ignore_result=True,
        # Cloud Run worker pools may interrupt long tasks on scale-down/deploy.
        task_acks_late=True,
        task_reject_on_worker_lost=True,
        worker_prefetch_multiplier=1,
        broker_connection_retry_on_startup=True,
        beat_schedule={
            "dispatch-pending-generation-requests": {
                "task": "brief_it.tasks.dispatch_pending_requests",
                "schedule": settings.dispatch_interval_seconds,
            },
        },
    )
    return app


@worker_process_init.connect
def _on_worker_process_init(**_: object) -> None:
    reset_pool_after_fork()


@worker_process_shutdown.connect
def _on_worker_process_shutdown(**_: object) -> None:
    close_pool()


celery_app = create_celery_app()
