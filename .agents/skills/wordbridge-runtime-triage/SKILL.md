---
name: wordbridge-runtime-triage
description: Use when starting WordBridge Coach v2 locally or diagnosing the `wordbridge` binary, its port, health check, SQLite database, embedded frontend, MCP stdio output, or offline audio. Do not use for feature work (use wordbridge-change-workflow) or for the retired v1 Docker stack.
---

# WordBridge Runtime Triage

## Workflow

1. Inspect `git status --short` so runtime artifacts are not confused with source changes.
2. Check whether port `3007` is free before starting the server, and identify its owner if it is not.
3. Rebuild when the UI changed: `npm run build` in `frontend/`, then `cargo build --release -p wb-server`. The binary embeds `frontend/dist/`, so a stale build serves a stale UI.
4. Start with `./scripts/windows/Run-WordBridge.ps1`. Use `-Port` and `-DataRoot` for an isolated test instance, so the real database in `%LOCALAPPDATA%/WordBridgeCoach` stays untouched.
5. Verify `GET http://127.0.0.1:3007/health` and the affected browser path.
6. For audio problems, run `./target/release/wordbridge.exe setup-audio --check`.
7. For MCP problems, confirm that `wordbridge mcp` writes only JSON-RPC to `stdout`; logs belong in `stderr`.
8. Stop only the processes you started.

## Boundaries

- Before any operation that may change the real database, make a verified backup with `./scripts/windows/Invoke-WordBridgeBackup.ps1`.
- Do not bind outside loopback without `WORDBRIDGE_AUTH_TOKEN`; the refusal to start is intended.
- Treat a silent button as both a UX and runtime signal until evidence isolates the layer.
- Schema changes belong in `crates/wb-storage/src/migrations.rs`, never in manual edits to the database.
