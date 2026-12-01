from __future__ import annotations

import logging
from typing import Any

from celery import Task

from brief_it_worker.celery_app import celery_app
from brief_it_worker.dispatcher import dispatch_outbox_once
from brief_it_worker.pipeline import execute_stage_request

logger = logging.getLogger(__name__)


def _publish_celery_task(
    task_name: str,
    kwargs: dict[str, Any],
    task_id: str,
) -> None:
    celery_app.send_task(task_name, kwargs=kwargs, task_id=task_id)


@celery_app.task(name="brief_it.tasks.dispatch_pending_requests")
def dispatch_pending_requests() -> dict[str, int]:
    summary = dispatch_outbox_once(_publish_celery_task)
    if (
        summary.claimed > 0
        or summary.reconciled.requeued > 0
        or summary.reconciled.failed > 0
    ):
        logger.info(
            "outbox_dispatch_summary claimed=%s dispatched=%s broker_failures=%s "
            "requeued=%s failed=%s completed=%s cancelled=%s",
            summary.claimed,
            summary.dispatched,
            summary.broker_failures,
            summary.reconciled.requeued,
            summary.reconciled.failed,
            summary.reconciled.completed,
            summary.reconciled.cancelled,
        )
    return {
        "claimed": summary.claimed,
        "dispatched": summary.dispatched,
        "broker_failures": summary.broker_failures,
        "requeued": summary.reconciled.requeued,
        "failed": summary.reconciled.failed,
    }


@celery_app.task(bind=True, name="brief_it.tasks.run_research")
def run_research(self: Task, *, request_id: str) -> dict[str, str | None]:
    result = execute_stage_request(
        request_id,
        "research",
        celery_task_id=self.request.id,
    )
    logger.info(
        "stage_run_complete stage=research request_id=%s episode_id=%s outcome=%s reason=%s",
        result.request_id,
        result.episode_id,
        result.outcome,
        result.reason,
    )
    return {
        "outcome": result.outcome,
        "stage": result.stage,
        "reason": result.reason,
    }


@celery_app.task(bind=True, name="brief_it.tasks.run_script")
def run_script(self: Task, *, request_id: str) -> dict[str, str | None]:
    result = execute_stage_request(
        request_id,
        "script",
        celery_task_id=self.request.id,
    )
    logger.info(
        "stage_run_complete stage=script request_id=%s episode_id=%s outcome=%s reason=%s",
        result.request_id,
        result.episode_id,
        result.outcome,
        result.reason,
    )
    return {
        "outcome": result.outcome,
        "stage": result.stage,
        "reason": result.reason,
    }


@celery_app.task(bind=True, name="brief_it.tasks.run_audio")
def run_audio(self: Task, *, request_id: str) -> dict[str, str | None]:
    result = execute_stage_request(
        request_id,
        "audio",
        celery_task_id=self.request.id,
    )
    logger.info(
        "stage_run_complete stage=audio request_id=%s episode_id=%s outcome=%s reason=%s",
        result.request_id,
        result.episode_id,
        result.outcome,
        result.reason,
    )
    return {
        "outcome": result.outcome,
        "stage": result.stage,
        "reason": result.reason,
    }
