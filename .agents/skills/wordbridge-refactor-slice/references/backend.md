# Backend refactor slice

- Read the FastAPI endpoint, request/response schema, closest service, and targeted tests.
- Keep HTTP concerns in the route and explicit domain/application rules in helpers or services.
- Preserve status codes, payload shape, database boundaries, and validated chat/Spec4 flows.
- Do not parallelize pytest suites that share the same test database.
- Validate with the smallest affected backend suite before broader backend checks.
