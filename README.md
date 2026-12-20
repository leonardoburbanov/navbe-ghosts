# Navbe Ghost

Simulations for conversational AI agents. Plan by epics: [docs/PLAN.md](docs/PLAN.md).

## Local development

```sh
pnpm install
cp .env.example .env      # set BETTER_AUTH_SECRET and ALLOWED_EMAILS
pnpm dev:db               # embedded Postgres, keep it running
pnpm build:core && pnpm db:migrate
pnpm dev                  # web :3000, api :3001, mcp :3002
```

`pnpm test` runs the checks. No Docker or Postgres install needed.

## Deploy (Vercel)

One project, three services (`vercel.json`). Set `DATABASE_URL`, `BETTER_AUTH_URL`,
`BETTER_AUTH_SECRET`, `ALLOWED_EMAILS`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`,
and run `pnpm db:migrate` against the production database.
The GitHub OAuth callback is `<BETTER_AUTH_URL>/api/auth/callback/github`.

## Local limits

The embedded Postgres (PGlite) resets connections when many runs hit it at once from web and api.
For big local batches use a real Postgres in `DATABASE_URL`; production uses Neon.
