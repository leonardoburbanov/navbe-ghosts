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

## Claude (MCP)

The `mcp` service exposes `POST /mcp` (MCP 2026-07-28, stateless) behind OAuth: Better Auth is the authorization server
(`/api/auth/oauth2/*`, discovery under `/.well-known/*`), clients register by CIMD or DCR, and every tool runs as the signed-in user.

- Claude.ai: Settings → Connectors → add custom connector → `https://ghosts.navbeai.com/mcp`.
- Claude Code: `claude mcp add --transport http navbe-ghost https://ghosts.navbeai.com/mcp`, or install this repo as a plugin (`.claude-plugin`, `.mcp.json`, `skills/`).
- Tools: `list_projects`, `list_environments`, `list_simulations`, `save_simulation`, `run_simulations`, `get_batch`, `list_runs`, `get_run`, `cancel`, `show_run` (mini app with the run as a chat).
- Check a running server: `node apps/mcp/scripts/smoke.mjs <mcp-url> <access-token>`.

### Alerts in Claude Code (MCP Events, beta)

The server offers two event types (poll delivery, per project): `run.failed` and `batch.finished`.
Payloads are ids plus the failed turn and a short reason; use `get_run` / `get_batch` for details.
Claude Code v2.1.345+ only, from a local terminal:

```powershell
$env:CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS = "1"; claude
```

Export the variable in the shell itself (it is read at startup, `settings.json` env is too late). It works in a terminal session, not in the Desktop Code tab, and not through the claude.ai connector.
Then ask: "Subscribe to batch.finished and run.failed for project <projectId>" and approve the prompt. Verified in production: a passing and a failing batch delivered `batch.finished` and `run.failed`.

To get them on your phone: in that session run `/remote-control`, enable **Push when Claude decides** in `/config`, and ask Claude to notify you when an event arrives. Verified with the Claude mobile app. Events come from the `event_log` table.
Check locally: `node apps/mcp/scripts/events-smoke.mjs <mcp-url> <access-token> <projectId>`.

## Schedules

A schedule runs a batch (simulations x repetitions in one environment) on a 5-field cron in an IANA timezone, as the user who created it.
Create them in the project page ("Schedules") or from Claude (`save_schedule`, `list_schedules`, `delete_schedule`).
Each row in `schedule` is mirrored as a dynamic Vercel Schedule (namespace `navbe`, name = schedule id) that posts to the `schedules` queue topic;
`app/queues/schedules/route.ts` starts the batch, once per execution id. Locally nothing fires: use "Run now".
Hobby plans allow one run per 15 minutes at most. Inspect with `vercel schedules list --namespace navbe`.

## Daily review

The simplest way to hear about failures: ask Claude for a scheduled task that runs the `review-runs` skill once a day. The MCP server suggests it after you create a schedule.
