import { ForbiddenError, deleteSchedule, listSchedules, saveSchedule, eventsSince, InvalidInputError, cancelBatch, cancelRun, getBatch, getRun, listEnvironments, listRuns, listSimulations, listUserProjects, saveSimulation, startBatch } from "@navbe/core";
import { McpServer } from "@modelcontextprotocol/server";
import { EventsExtension } from "@modelcontextprotocol/server/ext/events";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import * as z from "zod";
import runView from "./ui/run-html.js";

const UI = "ui://navbe-ghost/run";
const cut = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n)}…` : s);

/** The run as Claude and the mini app see it: turns, replies and failures; raw bodies only where something failed. */
export async function briefRun(userId: string, runId: string) {
  const r = await getRun(userId, runId);
  return {
    id: r.id, simulation: r.simulationName, environment: r.environmentName, status: r.status,
    customerId: r.customerId, error: r.error, projectId: r.projectId,
    turns: r.turns.map((t, i) => {
      const d = r.done.find((x) => x.idx === i);
      const bad = d && d.status !== "ok";
      return {
        n: i + 1, user: t.text, checks: t.checks, status: d?.status ?? "pending", http: d?.httpStatus, ms: d?.latencyMs,
        reply: d?.reply, failures: d?.failures, error: d?.error,
        ...(bad ? { request: cut(d.request, 1500), response: cut(d.response, 3000) } : {}),
      };
    }),
  };
}

const check = z.object({
  type: z.enum(["contains", "not_contains", "field_exists", "field_equals", "list_contains"]),
  path: z.string().optional().describe("JSON path in the agent response, e.g. tool_executions[*].tool; needed for field_* and list_contains"),
  value: z.string().optional(),
});
const turn = z.object({ text: z.string().describe("What the simulated customer says"), checks: z.array(check).default([]) });

// Events are read from the event_log table by poll, which fits a stateless serverless server (no held connections).
const POLL_ONLY = { delivery: { push: false, webhook: false } } as const;
const eventInput = z.object({ projectId: z.string().describe("Project to watch") });
const FAILED = z.object({ runId: z.string(), batchId: z.string().nullable(), projectId: z.string(), simulation: z.string(), status: z.string(), failedTurn: z.number().nullable(), reason: z.string() });
const FINISHED = z.object({ batchId: z.string(), projectId: z.string(), total: z.number(), passed: z.number(), failed: z.number(), error: z.number(), canceled: z.number() });

export function buildServer(userId: string) {
  const events = new EventsExtension({ defaultNextPollMs: 5000, getPrincipal: () => userId });
  const watch = (name: string, description: string, payloadSchema: z.ZodObject<z.ZodRawShape>) =>
    events.registerEvent(name, {
      description, inputSchema: eventInput, payloadSchema, ...POLL_ONLY,
      check: async (ctx, { projectId }, cursor) => {
        const r = await eventsSince(userId, projectId, [name], cursor, ctx.maxEvents);
        return { events: r.events.map((e) => ({ eventId: e.eventId, timestamp: e.createdAt.toISOString(), data: e.data })), cursor: r.cursor, hasMore: r.hasMore };
      },
    });
  watch("run.failed", "A simulation run ended failed or in error. Payload has ids and the failed turn; fetch details with get_run.", FAILED);
  watch("batch.finished", "Every run of a batch has finished. Payload has the counts; fetch details with get_batch.", FINISHED);
  const server = new McpServer(
    { name: "navbe-ghost", version: "1.0.0" },
    {
      extensions: [events], instructions: "Navbe Ghost stores simulated conversations against a conversational agent and runs them. Start with list_projects. A simulation is an ordered list of customer turns, each with optional checks on the agent's reply. Runs finish asynchronously: poll get_batch, then read failures with get_run. Never run against a production environment unless the user asked; then pass confirmProduction. After the user creates a schedule, or asks to be told about failures, suggest once a recurring Claude scheduled task (for example daily) and, if they accept, create it with this prompt: \"Review the Navbe Ghost runs of the last 24 hours. If any failed or errored, explain each distinct failure (simulation, turn, expected, actual reply, likely cause) and ask whether to fix it; change nothing without an answer. If none failed, say so in one line.\"" },
  );

  const reply = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: { data } as Record<string, unknown> });
  const guard = <A>(fn: (a: A) => Promise<unknown>) => async (a: A) => {
    try {
      return reply(await fn(a));
    } catch (e) {
      if (e instanceof ForbiddenError || e instanceof InvalidInputError) return { isError: true, content: [{ type: "text" as const, text: e.message }] };
      throw e;
    }
  };
  const tool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, fn: (a: z.infer<z.ZodObject<S>>) => Promise<unknown>, readOnly = true) =>
    server.registerTool(name, { description, inputSchema: z.object(shape), annotations: { readOnlyHint: readOnly } }, guard(fn));

  tool("list_projects", "List the projects you can access.", {}, () => listUserProjects(userId));
  tool("list_environments", "List a project's environments (secrets are never returned, only their names).", { projectId: z.string() }, ({ projectId }) => listEnvironments(userId, projectId));
  tool("list_simulations", "List a project's simulations with their turns and checks.", { projectId: z.string() }, ({ projectId }) => listSimulations(userId, projectId));
  tool(
    "save_simulation",
    "Create a simulation, or replace the turns of an existing one when id is given. Checks: contains/not_contains (reply text), field_exists/field_equals (path into the JSON response), list_contains (value inside a list at path).",
    { projectId: z.string(), id: z.string().optional(), name: z.string(), turns: z.array(turn).min(1).max(50) },
    ({ projectId, ...input }) => saveSimulation(userId, projectId, input),
    false,
  );
  tool(
    "run_simulations",
    "Start a batch: every chosen simulation runs `repetitions` times in parallel, each run with its own customer id. Returns batchId; runs finish asynchronously.",
    { projectId: z.string(), simulationIds: z.array(z.string()).min(1), environmentId: z.string(), repetitions: z.number().int().min(1).max(20).default(1), confirmProduction: z.boolean().optional() },
    async ({ projectId, ...input }) => {
      const { batchId, runs } = await startBatch(userId, projectId, input);
      return { batchId, runs: runs.map((r) => ({ id: r.id, simulation: r.simulationName, customerId: r.customerId })) };
    },
    false,
  );
  tool("list_schedules", "List a project's recurring schedules (cron, timezone, last run).", { projectId: z.string() }, ({ projectId }) => listSchedules(userId, projectId));
  tool(
    "save_schedule",
    "Create a recurring schedule that runs simulations as a batch, or update one when id is given. cron has 5 fields (minute hour day-of-month month day-of-week), evaluated in timezone (IANA, default UTC), at most once every 15 minutes; day-of-month and day-of-week cannot both be set. Runs execute as you.",
    {
      projectId: z.string(), id: z.string().optional(), name: z.string(), simulationIds: z.array(z.string()).min(1), environmentId: z.string(),
      repetitions: z.number().int().min(1).max(20).default(1), cron: z.string().describe("e.g. 0 9 * * 1-5"), timezone: z.string().default("UTC"),
      enabled: z.boolean().default(true), confirmProduction: z.boolean().optional(),
    },
    ({ projectId, ...input }) => saveSchedule(userId, projectId, input),
    false,
  );
  tool("delete_schedule", "Delete a schedule; its past runs stay.", { projectId: z.string(), scheduleId: z.string() }, async ({ projectId, scheduleId }) => {
    await deleteSchedule(userId, projectId, scheduleId);
    return { deleted: true };
  }, false);
  tool("get_batch", "Progress of a batch: one entry per run with its status and turn statuses.", { projectId: z.string(), batchId: z.string() }, ({ projectId, batchId }) => getBatch(userId, projectId, batchId));
  tool(
    "list_runs",
    "Recent runs of a project (newest first, max 60), optionally filtered by status.",
    { projectId: z.string(), status: z.enum(["queued", "running", "passed", "failed", "error", "canceled"]).optional() },
    async ({ projectId, status }) => (await listRuns(userId, projectId)).filter((r) => !status || r.status === status),
  );
  tool("get_run", "A run's turns, replies, failed checks and, for failed turns, the request and raw response.", { runId: z.string() }, ({ runId }) => briefRun(userId, runId));
  tool(
    "cancel",
    "Cancel a whole batch (give projectId and batchId) or one run (give runId). A running run stops after its current turn.",
    { projectId: z.string().optional(), batchId: z.string().optional(), runId: z.string().optional() },
    async ({ projectId, batchId, runId }) => {
      if (batchId && projectId) await cancelBatch(userId, projectId, batchId);
      else if (runId) await cancelRun(userId, runId);
      else throw new InvalidInputError("Give batchId with projectId, or runId");
      return { canceled: true };
    },
    false,
  );

  registerAppTool(
    server,
    "show_run",
    {
      description: "Show a run as a chat with per-turn results, inside the conversation.",
      inputSchema: z.object({ runId: z.string() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: UI } },
    },
    guard(async ({ runId }: { runId: string }) => briefRun(userId, runId)),
  );
  // ponytail: the ext-apps and server packages ship separate type copies of McpServer, hence the cast.
  registerAppResource(server as never, "Navbe Ghost run", UI, { description: "Chat view of a simulation run" }, async () => ({
    contents: [{ uri: UI, mimeType: RESOURCE_MIME_TYPE, text: runView }],
  }));
  return server;
}
