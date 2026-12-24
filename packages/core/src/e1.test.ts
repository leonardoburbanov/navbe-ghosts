import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { auth } from "./auth.js";
import { db } from "./db.js";
import { callAgent, isPrivateIp } from "./http.js";
import { ForbiddenError } from "./projects.js";
import { createProject } from "./projects.js";
import { executeRun, setupCheckpoints } from "./runner.js";
import { run } from "./schema.js";
import { getRun, saveAgent, saveEnvironment, saveSimulation, startRun, listEnvironments } from "./store.js";
import { render } from "./template.js";

const PORT = 5498;
let pg: PGlite, sock: PGLiteSocketServer, agent: Server, agentUrl: string;
const memory = new Map<string, string[]>(); // the fake agent's memory, by customer id
const seen: string[] = [];

before(async () => {
  pg = await PGlite.create();
  sock = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1", maxConnections: 20 });
  await sock.start();
  Object.assign(process.env, {
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    BETTER_AUTH_URL: "http://localhost:3000",
    ENABLE_PASSWORD_LOGIN: "1",
    ALLOWED_EMAILS: "ana@example.test,beto@example.test",
    SECRETS_KEY: Buffer.alloc(32, 7).toString("base64"),
    ALLOW_PRIVATE_HOSTS: "1",
  });
  delete process.env.VERCEL;
  await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await setupCheckpoints();
  agent = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const { customer_id, message } = JSON.parse(raw);
      seen.push(customer_id);
      if (req.headers.authorization !== "Bearer s3cret-token") return void res.writeHead(401).end("{}");
      const hist = memory.get(customer_id) ?? [];
      hist.push(message);
      memory.set(customer_id, hist);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ reply: `#${hist.length} first="${hist[0]}"` }));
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

async function user(email: string) {
  const { headers, response } = await auth().api.signUpEmail({ body: { email, name: email, password: "local-test-password" }, returnHeaders: true });
  const cookie = headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const org = await auth().api.createOrganization({ body: { name: email, slug: email.split("@")[0]! }, headers: new Headers({ cookie }) });
  const project = await createProject(response.user.id, org!.id, "P");
  return { id: response.user.id, pid: project.id };
}

test("templates keep types and survive quotes", () => {
  const out = render({ a: "{{x.y}}", b: "hi {{n}}", c: ['"{{q}}"'] }, { x: { y: 5 }, n: "Ana", q: 'say "hi"' });
  assert.deepEqual(out, { a: 5, b: "hi Ana", c: ['"say "hi""'] });
  assert.throws(() => render("{{nope}}", {}), /no definida/);
});

test("private addresses are detected and blocked", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1"]) assert.ok(!isPrivateIp(ip), ip);
  process.env.ALLOW_PRIVATE_HOSTS = "0";
  const r = await callAgent({ method: "GET", url: "http://169.254.169.254/", headers: {}, body: null, replyPath: "", timeoutMs: 2000 }, {}, []);
  process.env.ALLOW_PRIVATE_HOSTS = "1";
  assert.match(r.error ?? "", /private/);
});

test("a run keeps one customer id, hides secrets, survives duplicate delivery and is isolated", async () => {
  const ana = await user("ana@example.test");
  const beto = await user("beto@example.test");
  await saveEnvironment(ana.id, ana.pid, { name: "stg", variables: { AGENT_URL: agentUrl }, secrets: { AGENT_TOKEN: "s3cret-token" } });
  const [env] = await listEnvironments(ana.id, ana.pid);
  assert.deepEqual(env!.secretNames, ["AGENT_TOKEN"]);
  assert.ok(!JSON.stringify(env).includes("s3cret"));
  await saveAgent(ana.id, ana.pid, {
    url: "{{env.AGENT_URL}}", replyPath: "reply",
    headers: { Authorization: "Bearer {{env.AGENT_TOKEN}}", "Content-Type": "application/json" },
    body: { customer_id: "{{run.customer_id}}", message: "{{turn.text}}" },
  });
  const sim = await saveSimulation(ana.id, ana.pid, { name: "s", turns: ["uno", "dos", "tres"] });

  const r = await startRun(ana.id, sim.id, { environmentId: env!.id });
  await executeRun(r.id); // duplicate delivery of the same message
  const deadline = Date.now() + 15000;
  let got = await getRun(ana.id, r.id);
  while (!["passed", "failed", "error"].includes(got.status) && Date.now() < deadline) {
    await new Promise((x) => setTimeout(x, 200));
    got = await getRun(ana.id, r.id);
  }
  assert.equal(got.status, "passed", got.error ?? "");
  assert.deepEqual(got.done.map((t) => t.reply), ['#1 first="uno"', '#2 first="uno"', '#3 first="uno"']);
  assert.equal(new Set(seen).size, 1, "the same customer id for every turn");
  assert.equal(seen.length, 3, "no turn was sent twice");
  assert.ok(!got.done.some((t) => t.request?.includes("s3cret")), "token is redacted");

  // A turn left in `sending` is never resent.
  const [stuck] = await db().insert(run).values({ ...(await db().select().from(run).where(eq(run.id, r.id)))[0]!, id: undefined, status: "queued", turns: ["x"] }).returning();
  await db().execute(`insert into run_turn (run_id, idx, user_text, status) values ('${stuck!.id}', 0, 'x', 'sending')`);
  await executeRun(stuck!.id);
  const after = await getRun(ana.id, stuck!.id);
  assert.equal(after.status, "error");
  assert.equal(seen.length, 3);

  await assert.rejects(getRun(beto.id, r.id), ForbiddenError);
  await assert.rejects(startRun(beto.id, sim.id, { environmentId: env!.id }), ForbiddenError);
  await assert.rejects(listEnvironments(beto.id, ana.pid), ForbiddenError);
});
