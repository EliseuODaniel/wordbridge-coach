---
name: wordbridge-runtime-triage
description: Use when bringing WordBridge Coach up locally, diagnosing Docker Compose, Vite, ports, startup order, health checks, or optional audio and AI profiles, and cleaning local runtime processes after verification.
---

# WordBridge Runtime Triage

## Workflow

1. Inspect `git status --short` so runtime artifacts are not confused with source changes.
2. Inspect ports `8000`, `3007`, `5432`, `55432`, `8001`, `8010`, and `8080` before starting services.
3. Start the default `db`, `api`, and `frontend` path before optional profiles.
4. Use `WORDBRIDGE_DB_PORT=55432` when host port `5432` is occupied.
5. Run migrations and seed after API health when not using `scripts/quick_start.sh`.
6. Enable `audio` only for TTS work and `ai` only for local LLM or LanguageTool work.
7. Run `./scripts/smoke_local.sh` after Compose, Nginx, startup, or API/frontend boundary changes.
8. Verify `/health`, `/api/v1/users/`, and the affected browser path.
9. Stop manually started Vite processes and run `docker compose down --remove-orphans` after testing.

## Boundaries

- Keep default-runtime failures separate from optional-profile failures.
- Treat a silent button as both a UX and runtime signal until evidence isolates the layer.
- Prefer repairing the supported runtime over documenting a fallback as normal.
- Keep schema and indexes in Alembic migrations; keep `scripts/init.sql` table-agnostic.
- Use `INSTALL_ARGOS=true` only for explicit offline Argos validation.
