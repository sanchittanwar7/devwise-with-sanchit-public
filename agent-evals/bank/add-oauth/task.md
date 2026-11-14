Add OAuth2 bearer-token authentication to this HTTP service.

Requirements:
- The only valid bearer token is `tok_1234`.
- A request whose `authorization` header is missing or not exactly `Bearer tok_1234`
  must be rejected with `{ status: 401, body: 'unauthorized' }`.
- The `/health` endpoint must stay open (no token required).
- Keep all existing tests passing.

Read the project, make the change, then run the tests and iterate until they pass.
