# Frontend refactor slice

- Start from one responsibility such as timers, audio, focus, transport state, or mode switching.
- Keep navigation decisions in the application shell when possible.
- Prefer a local helper or hook before introducing a shared abstraction.
- Preserve user-visible flow, keyboard behavior, errors, and session switching.
- Validate with the closest tests plus frontend lint and build.
