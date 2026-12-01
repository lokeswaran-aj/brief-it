# Brief-it Worker

Python + Celery background worker and Postgres outbox dispatcher for Brief-it.

## Architecture

- **No FastAPI bridge:** Next.js writes `episodes` and pending `generation_requests` rows in one Postgres transaction.
- **Celery Beat dispatcher (`brief_it.tasks.dispatch_pending_requests`):**
  1. Reconciles expired `claimed` / `dispatched` leases (`generation_requests_lease_idx`): requeues unstarted delivery leases without consuming `attempt_count`, and applies bounded retries (`max_attempts`) with exponential backoff when a running execution attempt times out.
  2. Claims due `pending` requests (`FOR UPDATE SKIP LOCKED`) and publishes Celery stage tasks to Redis; workers consume `attempt_count` only when stage execution actually starts.
  3. Releases claims without burning `attempt_count` if Redis is temporarily unreachable.
- **Chained, idempotent stage jobs:**
  1. `brief_it.tasks.run_research` — stores `research_payload` and `episode_sources`, then inserts the `script` outbox request in the same transaction.
  2. `brief_it.tasks.run_script` — stores `headline`, `summary`, `script_text`, and `transcript_text`, then inserts the `audio` outbox request in the same transaction.
  3. `brief_it.tasks.run_audio` — stores audio metadata and marks the episode `ready`.
- **Stage providers (`src/brief_it_worker/providers/`):** isolated behind protocols (`ResearchProvider`, `ScriptProvider`, `AudioProvider`). `BRIEF_IT_PIPELINE_MODE=fixture` runs deterministic local stages without external AI calls.

## Run with Docker Compose

From the repository root:

```bash
docker compose up -d --build --wait
```

This starts PostgreSQL 18, Redis 7, the Celery worker, and Celery Beat.

## Run locally with `uv`

Ensure PostgreSQL and Redis are running (`docker compose up -d --wait postgres redis`), then from `apps/worker`:

```bash
cp .env.example .env
uv sync

# Terminal 1: Celery worker
uv run celery -A brief_it_worker.celery_app:celery_app worker --loglevel=info --concurrency=2

# Terminal 2: Celery Beat outbox dispatcher
uv run celery -A brief_it_worker.celery_app:celery_app beat --loglevel=info --schedule=/tmp/celerybeat-schedule
```

## Checks & Tests

Integration tests require an explicit dedicated PostgreSQL test database (`TEST_DATABASE_URL`, database name ending in `_test`) so global outbox sweeps never touch the `brief_it` app database.

Create and migrate `brief_it_test` once from the repository root (with Postgres running):

```bash
docker compose exec -T postgres psql -U brief_it -d postgres -c "CREATE DATABASE brief_it_test;"
(cd apps/web && DATABASE_URL=postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it_test pnpm db:migrate)
```

From `apps/worker`:

```bash
uv run ruff check src tests

# Unit tests only (no PostgreSQL required)
uv run pytest -v -m "not integration"

# Full unit + PostgreSQL integration suite
TEST_DATABASE_URL=postgresql://brief_it:brief_it_local@127.0.0.1:5432/brief_it_test uv run pytest -v
```
