---
name: wordbridge-refactor-slice
description: Use when planning or implementing a structural WordBridge Coach refactor in a small behavior-preserving slice, especially FastAPI endpoint/service extraction or frontend session-component simplification with targeted validation.
---

# WordBridge Refactor Slice

## Workflow

1. Identify the observable behavior and contract that must remain true.
2. Name the coupling, duplication, or responsibility being reduced.
3. Choose one independently testable extraction; do not mix it with unrelated features or cleanup.
4. Read the relevant direct reference:
   - backend endpoint or service: [references/backend.md](references/backend.md)
   - frontend session or shell: [references/frontend.md](references/frontend.md)
5. Implement the slice and add or update the closest regression test.
6. Run targeted validation, then broaden only if the extraction crosses shared contracts.
7. Record a decision only when the architecture or refactor sequence materially changes.

## Boundaries

- Prefer pure helpers and contract-preserving extractions before redesigning data flow.
- Preserve validated chat, study-session, and Spec4 behavior unless the task explicitly changes it.
- Use `wordbridge-change-workflow` for ordinary feature or fix work.
- Use `wordbridge-runtime-triage` when the problem is operational rather than structural.
