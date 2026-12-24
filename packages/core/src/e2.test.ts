import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { auth } from "./auth.js";
import { resolve, runChecks } from "./checks.js";
import { db } from "./db.js";
import { eventsSince } from "./events.js";
import { deleteSchedule, fireSchedule, listSchedules, parseCron, runScheduleNow, saveSchedule } from "./schedules.js";
import { createProject } from "./projects.js";
import { setupCheckpoints } from "./runner.js";
import { cancelBatch, getBatch, getRun, listEnvironments, saveAgent, saveEnvironment, saveSimulation, startBatch } from "./store.js";

const PORT = 5497;
let pg: PGlite, sock: PGLiteSocketServer, agent: Server, agentUrl: string;
const seen: string[] = [];

before(async () => {
  pg = await PGlite.create();
  sock = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1", maxConnections: 30 });
  await sock.start();
  Object.assign(process.env, {
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    BETTER_AUTH_URL: "http://localhost:3000",
    ENABLE_PASSWORD_LOGIN: "1",
    ALLOWED_EMAILS: "ana@example.test",
    SECRETS_KEY: Buffer.alloc(32, 9).toString("base64"),
    ALLOW_PRIVATE_HOSTS: "1",
  });
  delete process.env.VERCEL;
  await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await setupCheckpoints();
  agent = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const { customer_id, message } = JSON.parse(raw);
      seen.push(`${customer_id}|${message}`);
      if (message.startsWith("slow")) await new Promise((r) => setTimeout(r, 150));
      res.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({ reply: `eco: ${message}`, flag: message.includes("comprar") ? "buy" : "none", tool_executions: [{ tool: "retrieve_products" }] }),
      );
    });
  }).listen(0);
  await new Promise((r) => agent.once("listening", r));
  agentUrl = `http://127.0.0.1:${(agent.address() as { port: number }).port}`;
});

after(async () => {
  agent.close();
  await db().$client.end();
  await sock.stop();
  await pg.close();
});

const finished = async (userId: string, pid: string, batchId: string, timeout = 30000) => {
  const end = Date.now() + timeout;
  for (;;) {
    const runs = await getBatch(userId, pid, batchId);
    if (runs.every((r) => !["queued", "running"].includes(r.status)) || Date.now() > end) return runs;
    await new Promise((r) => setTimeout(r, 150));
  }
};

test("checks read text, fields and wildcard lists", () => {
  const body = { flag: "buy", tool_executions: [{ tool: "a" }, { tool: "retrieve_products" }], n: { x: 1 } };
  assert.deepEqual(resolve(body, "tool_executions[*].tool"), ["a", "retrieve_products"]);
  assert.deepEqual(runChecks([
    { type: "contains", value: "HOLA" }, { type: "not_contains", value: "adiós" }, { type: "field_exists", path: "n.x" },
    { type: "field_equals", path: "flag", value: "buy" }, { type: "list_contains", path: "tool_executions[*].tool", value: "retrieve_products" },
  ], "hola mundo", body), []);
  assert.deepEqual(runChecks([{ type: "field_equals", path: "flag", value: "none" }, { type: "list_contains", path: "tool_executions[*].tool", value: "zzz" }], "", body), [
    'flag is not equal to "none"', 'tool_executions[*].tool does not include "zzz"',
  ]);
});

test("20 parallel runs keep their own customer id and a seeded failure lands on the exact turn", async () => {
  const response = await auth().api.signUpEmail({ body: { email: "ana@example.test", name: "Ana", password: "local-test-password" } });
  const { headers } = await auth().api.signInEmail({ body: { email: "ana@example.test", password: "local-test-password" }, returnHeaders: true });
  const org = await auth().api.createOrganization({ body: { name: "A", slug: "a" }, headers: new Headers({ cookie: headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") }) });
  const u = response.user.id;
  const pid = (await createProject(u, org!.id, "P")).id;
  await saveEnvironment(u, pid, { name: "stg", variables: { AGENT_URL: agentUrl } });
  const [env] = await listEnvironments(u, pid);
  await saveAgent(u, pid, { url: "{{env.AGENT_URL}}", replyPath: "reply", headers: { "Content-Type": "application/json" }, body: { customer_id: "{{run.customer_id}}", message: "{{turn.text}}" } });
  const sim = await saveSimulation(u, pid, {
    name: "seeded",
    turns: [
      { text: "hola", checks: [{ type: "contains", value: "eco: hola" }] },
      { text: "cuánto", checks: [{ type: "field_equals", path: "flag", value: "buy" }] }, // fails here
      { text: "quiero comprar", checks: [{ type: "field_equals", path: "flag", value: "buy" }, { type: "list_contains", path: "tool_executions[*].tool", value: "retrieve_products" }] },
    ],
  });

  const { batchId, runs } = await startBatch(u, pid, { simulationIds: [sim.id], environmentId: env!.id, repetitions: 20 });
  assert.equal(runs.length, 20);
  const done = await finished(u, pid, batchId);
  assert.ok(done.every((r) => r.status === "failed"), done.map((r) => r.status + (r.error ?? "")).join());
  assert.equal(new Set(done.map((r) => r.customerId)).size, 20);

  for (const r of runs.slice(0, 3)) {
    const full = await getRun(u, r.id);
    assert.deepEqual(full.done.map((t) => t.status), ["ok", "failed", "ok"]);
    assert.deepEqual(full.done[1]!.failures, ['flag is not equal to "buy"']);
  }
  assert.equal(seen.filter((s) => s.endsWith("|hola")).length, 20);

  // Events: one run.failed per failed run and a single batch.finished, none replayed from "now".
  let ev = await eventsSince(u, pid, ["run.failed", "batch.finished"], "0", 100);
  for (let i = 0; i < 50 && !ev.events.some((e) => e.name === "batch.finished"); i++) {
    await new Promise((r) => setTimeout(r, 100));
    ev = await eventsSince(u, pid, ["run.failed", "batch.finished"], "0", 100);
  }
  assert.equal(ev.events.filter((e) => e.name === "run.failed").length, 20);
  const fin = ev.events.filter((e) => e.name === "batch.finished");
  assert.equal(fin.length, 1);
  assert.deepEqual([fin[0]!.data.total, fin[0]!.data.failed], [20, 20]);
  assert.equal((await eventsSince(u, pid, ["run.failed"], null)).events.length, 0);

  // Cancel: a long run stops after its current turn.
  const slow = await saveSimulation(u, pid, { name: "slow", turns: Array.from({ length: 10 }, (_, i) => `slow${i}`) });
  const b = await startBatch(u, pid, { simulationIds: [slow.id], environmentId: env!.id });
  await new Promise((r) => setTimeout(r, 400));
  await cancelBatch(u, pid, b.batchId);
  const [after] = await finished(u, pid, b.batchId);
  await new Promise((r) => setTimeout(r, 400));
  const sent = seen.filter((s) => s.includes("|slow")).length;
  assert.equal(after!.status, "canceled");
  assert.ok(sent < 10, `sent ${sent} of 10`);

  // Schedules: validation, one batch per execution (redeliveries are ignored), run now, and a disabled one does not fire.
  assert.throws(() => parseCron("* * * * *"), /15 minutes/);
  assert.throws(() => parseCron("0 9 1 * 1"), /both be set/);
  assert.throws(() => parseCron("0 9 * * MON"), /Invalid cron/);
  const sch = await saveSchedule(u, pid, { name: "nightly", simulationIds: [sim.id], environmentId: env!.id, repetitions: 2, cron: "0 3 * * *", timezone: "America/Bogota" });
  await assert.rejects(saveSchedule(u, pid, { name: "bad", simulationIds: [sim.id], environmentId: env!.id, cron: "0 3 * * *", timezone: "Nowhere/Land" }), /time zone/);
  await assert.rejects(saveSchedule(u, pid, { name: "nightly", simulationIds: [sim.id], environmentId: env!.id, cron: "0 4 * * *" }), /already exists/);
  const first = await fireSchedule(sch.id, "exec-1");
  assert.ok(first);
  assert.equal(await fireSchedule(sch.id, "exec-1"), null);
  assert.equal((await finished(u, pid, first!)).length, 2);
  await saveSchedule(u, pid, { id: sch.id, name: "nightly", simulationIds: [sim.id], environmentId: env!.id, cron: "0 3 * * *", enabled: false });
  assert.equal(await fireSchedule(sch.id, "exec-2"), null);
  assert.ok((await runScheduleNow(u, pid, sch.id)).batchId);
  await deleteSchedule(u, pid, sch.id);
  assert.equal((await listSchedules(u, pid)).length, 0);
});
