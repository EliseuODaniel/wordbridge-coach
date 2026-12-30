---
name: wordbridge-change-workflow
description: Use when implementing a non-refactor WordBridge Coach code change that needs repository-specific scope control, proportional validation, documentation reconciliation, and a safe Git handoff across the Rust crates, frontend, content data, or E2E surfaces. Do not use for structural refactors (use wordbridge-refactor-slice) or runtime diagnosis (use wordbridge-runtime-triage).
---

# WordBridge Change Workflow

## Workflow

1. Read the closest `AGENTS.md`, affected code, nearby tests, and only the canonical docs needed.
2. State the observable behavior or contract being changed and keep one coherent outcome in scope.
3. Implement the smallest complete slice; keep backend, frontend, config, and user-facing names aligned.
4. Run the narrowest reliable checks, escalating when shared contracts or runtime boundaries changed.
5. Reconcile `README.md`, `docs/`, or decisions only when behavior, setup, architecture, or direction changed.
6. Inspect `git status` and the targeted diff, preserve unrelated work, and stage only the validated slice.
7. Report exact checks, skipped checks, residual risk, branch, and publication state.

## Validation routing

- Rust: `cargo test -p <crate>` first, then `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace`.
- Frontend: the closest Vitest file first, then `npm run check` in `frontend/`.
- REST, MCP, or schema contracts: compare with `docs/V2_CONTRACTS.md` and update it in the same change.
- Runtime boundaries: build the release binary and verify `/health` with `wordbridge-runtime-triage`.
- E2E: run only flows affected by the change or critical regression surface.

## Boundaries

- Use `wordbridge-refactor-slice` for structural refactors.
- Use `wordbridge-runtime-triage` for port, startup, database, MCP, or audio diagnosis.
- Never discard unrelated user changes or hide skipped validation.
- Prefer consolidating canonical docs over creating snapshot documents.
