# Rules for AI assistants in this repository

- Never commit to `main`. Every change goes on a branch and through a pull request.
- Keep to one step of `docs/PLAN.md` per pull request.
- Append every user prompt to `PROMPTS.md`, verbatim, in the pull request it led to. Never rewrite earlier entries. Replace secrets with `[redacted]`.
- Never write a real key, token or traveller's personal data to a tracked file, log or prompt.
- Test bookings only. Code must refuse a Duffel token that does not start with `duffel_test_` and a LiteAPI key that does not start with `sand_` or `sandbox_`.
- Nothing is booked without the user's on-screen approval of that specific item and price.
- When a variable or service is added, update `.env.example` and `docs/INTEGRATIONS.md` in the same pull request.
