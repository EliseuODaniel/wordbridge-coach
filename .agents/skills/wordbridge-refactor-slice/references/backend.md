# Rust refactor slice

- Read the handler in `crates/wb-server/src/http/`, its contract in `docs/V2_CONTRACTS.md`, the closest `wb-core` or `wb-storage` module, and the targeted tests.
- Keep HTTP and MCP concerns in `wb-server`, pure domain rules in `wb-core`, and SQL in `wb-storage`.
- Preserve status codes, payload shape, migrations, and transaction boundaries.
- Keep tests deterministic and free of Python or Docker dependencies.
- Validate with `cargo test -p <crate>` before the workspace-wide `clippy` and `test` gates.
