---
name: wordbridge-codex-readiness
description: Use when auditing or improving WordBridge Coach's Codex setup, including AGENTS.md hierarchy, repo-local skills, canonical documentation, validation gates, runtime guidance, and MCP setup without committing user-specific credentials.
---

# WordBridge Codex Readiness

## Workflow

1. Verify root and relevant subdirectory `AGENTS.md` files agree with actual repository behavior.
2. Reconcile `README.md`, `docs/CODEX_SETUP.md`, and canonical architecture/testing/status documents.
3. Confirm repo-local skills represent distinct repeated workflows rather than duplicating `AGENTS.md`.
4. Check local and CI validation gates against current commands.
5. Compare documented Compose, Vite, ports, profiles, and startup behavior with the real runtime.
6. Document MCP setup and dependencies without committing local credentials, tokens, or private configuration.
7. Report exact drift, evidence, changes, and remaining gaps.

## Boundaries

- Keep the official source-of-truth surface small and centralized.
- Do not recreate OpenSpec or another parallel governance system.
- Update onboarding docs and skills together when their workflow changes.
- Use `wordbridge-runtime-triage` for an actual local runtime incident.
