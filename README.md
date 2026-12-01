# Brief-it

Personalized audio briefings from topics you follow, delivered on your schedule.

## Run locally

Use Node.js 24 LTS, pnpm 11.6.0, Python 3.12+ with `uv`, and Docker with Compose. From the repository root:

```bash
cp .env.example .env
cp apps/web/.env.example apps/web/.env
docker compose up -d --build --wait
```

Apply database migrations and start the web app:

```bash
cd apps/web
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

Open http://localhost:3000. The Next.js app lives in `apps/web`, with routes in `app/`, and the Python/Celery background worker lives in `apps/worker`.

PostgreSQL runs on `127.0.0.1:5432` and Redis runs on `127.0.0.1:6379` with persistent Docker volumes. Docker Compose also runs the Celery `worker` and `beat` outbox dispatcher in `fixture` mode by default (`BRIEF_IT_PIPELINE_MODE=fixture`). The root `.env` configures Docker Compose; `apps/web/.env` supplies `DATABASE_URL` to Next.js. Keep their credentials and port in sync.

From the repository root, stop local services with `docker compose down`; database and Redis volumes are retained.

Checks:
- Web (`apps/web`): `pnpm lint`, `pnpm typecheck`, and `pnpm build`
- Worker (`apps/worker`): `uv run ruff check src tests` and `uv run pytest -v`

See [the web setup](apps/web/README.md), [the worker setup](apps/worker/README.md), and [project decisions](AGENTS.md).
