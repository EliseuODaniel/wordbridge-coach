---
name: wordbridge-refactor-slice
description: Use when planning or implementing a structural WordBridge Coach refactor in a small behavior-preserving slice, especially Rust crate or HTTP handler extraction, or React view simplification, with targeted validation. Do not use for features or bug fixes (use wordbridge-change-workflow).
---

# WordBridge Refactor Slice

## Workflow

1. Identify the observable behavior and contract that must remain true.
2. Name the coupling, duplication, or responsibility being reduced.
3. Choose one independently testable extraction; do not mix it with unrelated features or cleanup.
4. Read the relevant direct reference:
   - Rust crate, handler, or storage code: [references/backend.md](references/backend.md)
   - frontend view or shell: [references/frontend.md](references/frontend.md)
5. Implement the slice and add or update the closest regression test.
6. Run targeted validation, then broaden only if the extraction crosses shared contracts.
7. Record a decision only when the architecture or refactor sequence materially changes.

## Boundaries

- Prefer pure helpers and contract-preserving extractions before redesigning data flow.
- Preserve the contracts in `docs/V2_CONTRACTS.md` and validated study, reader, and conversation behavior unless the task explicitly changes it.
- Use `wordbridge-change-workflow` for ordinary feature or fix work.
- Use `wordbridge-runtime-triage` when the problem is operational rather than structural.
