# 13. Running and deploying

## 13.1 Local development

Requirements: Node.js ≥ 22, PostgreSQL 16 (local or `docker compose up -d db`).

```bash
npm ci
cp .env.example .env          # set DATABASE_URL; ANTHROPIC_API_KEY optional
npm run db:migrate
npm run user:create -- --email you@example.com      # prompts for a password (min. 10 chars)
npm run dev                   # web on http://localhost:3000
npm run worker                # second terminal: scheduler + background jobs
```

Optional, for the LinkedIn source (included in the Docker image): Python ≥ 3.11 with JobSpy.

```bash
python3 -m venv .venv-jobspy
.venv-jobspy/bin/pip install -r scripts/jobspy/requirements.txt
# in .env: JOBSPY_PYTHON=.venv-jobspy/bin/python   (Windows: .venv-jobspy\Scripts\python.exe)
```

Optional demo account with clearly labelled fictional data (no AI calls):
`npm run db:seed -- --email demo@example.com` (refuses to write into an account that already has documents).

## 13.2 Tests

```bash
npm test                                   # unit tests (no DB)
createdb cip_test                          # once
DATABASE_URL=postgres://cip:cip@localhost:5432/cip_test npm run test:integration
npm run build && npm run test:e2e          # Playwright; uses cip_test, seeds demo data
# PLAYWRIGHT_CHROME_PATH=/usr/bin/google-chrome to use a system Chrome
```

Integration tests run the full pipeline (import → analysis → questions → CV tailoring → export) with a deterministic AI test double; they never call the real API.

## 13.3 Docker Compose (single server)

```bash
cp .env.example .env    # fill SESSION_SECRET, APP_ENCRYPTION_KEY, ANTHROPIC_API_KEY, POSTGRES_PASSWORD (optional)
docker compose up -d --build
docker compose run --rm migrate node_modules/.bin/tsx scripts/create-user.ts --email you@example.com
```

Services: `db` (PostgreSQL 16, volume `pgdata`), `migrate` (one-off), `web` (Next.js on 127.0.0.1:3000), `worker` (scheduler + queues). HTTPS: set `CIP_DOMAIN` and run `docker compose --profile https up -d` (Caddy with automatic certificates).

Production refuses to start with the default `SESSION_SECRET` or `APP_ENCRYPTION_KEY`.

## 13.4 Operations

- Health: `GET /api/v1/health` (DB connectivity and whether AI is configured).
- Logs: JSON on stdout (pino) + sanitised events in the Logs page.
- Backups: `docker compose exec db pg_dump -U cip cip > backup.sql`.
- Upgrades: `git pull && docker compose up -d --build` (migrations run automatically before web and worker start).
- Scaling: web is stateless; run one worker (pg-boss handles locking, so more workers are safe but not needed for one user).
