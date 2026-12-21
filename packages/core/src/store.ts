import { and, desc, eq, inArray } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { decrypt, encrypt } from "./crypto.js";
import { db } from "./db.js";
import { callAgent } from "./http.js";
import { settle, settleBatch } from "./events.js";
import { ForbiddenError, InvalidInputError, requireMember } from "./projects.js";
import { enqueueRun } from "./queue.js";
import { agent, environment, project, run, runTurn, simulation } from "./schema.js";
import { toTurns, type AgentCfg, type Check, type TurnSpec } from "./types.js";

const KEY = /^[A-Z][A-Z0-9_]{0,63}$/;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const bad = (m: string): never => {
  throw new InvalidInputError(m);
};

/** Every function below goes through this: the user must belong to the project's organization. */
export async function projectAccess(userId: string, projectId: string) {
  const [row] = await db().select({ org: project.organizationId }).from(project).where(eq(project.id, projectId));
  if (!row) throw new ForbiddenError("Proyecto no encontrado");
  await requireMember(userId, row.org);
}

function stringMap(v: unknown, what: string, keyRule?: RegExp) {
  if (v === undefined) return {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return bad(`${what} inválido`);
  for (const [k, x] of Object.entries(v)) {
    if (keyRule && !keyRule.test(k)) bad(`${what}: nombre inválido "${k}" (usa MAYÚSCULAS_Y_GUIONES)`);
    if (typeof x !== "string" || x.length > 4000) bad(`${what}: valor inválido en ${k}`);
  }
  return v as Record<string, string>;
}

// Environments
export async function listEnvironments(userId: string, projectId: string) {
  await projectAccess(userId, projectId);
  const rows = await db().select().from(environment).where(eq(environment.projectId, projectId));
  return rows.map(({ secrets, ...e }) => ({ ...e, secretNames: Object.keys(secrets) }));
}

export async function saveEnvironment(
  userId: string,
  projectId: string,
  input: { name?: unknown; variables?: unknown; secrets?: unknown; isProduction?: unknown },
) {
  await projectAccess(userId, projectId);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 40) bad("El nombre del ambiente debe tener entre 1 y 40 caracteres");
  const variables = stringMap(input.variables, "Variables", KEY);
  const incoming = stringMap(input.secrets, "Secretos", KEY);
  const [cur] = await db().select().from(environment).where(and(eq(environment.projectId, projectId), eq(environment.name, name)));
  // ponytail: secrets are only added or replaced, never deleted. Empty values keep the stored one.
  const secrets = { ...(cur?.secrets ?? {}) };
  for (const [k, v] of Object.entries(incoming)) if (v) secrets[k] = encrypt(v);
  for (const k of Object.keys(variables)) if (k in secrets) bad(`${k} ya existe como secreto`);
  const values = { variables, secrets, isProduction: input.isProduction === true };
  const [row] = cur
    ? await db().update(environment).set(values).where(eq(environment.id, cur.id)).returning()
    : await db().insert(environment).values({ projectId, name, ...values }).returning();
  const { secrets: s, ...rest } = row!;
  return { ...rest, secretNames: Object.keys(s) };
}

// Agent (one per project for now)
export async function getAgent(userId: string, projectId: string) {
  await projectAccess(userId, projectId);
  const [row] = await db().select().from(agent).where(eq(agent.projectId, projectId));
  return row ?? null;
}

export function parseAgent(input: Record<string, unknown>): AgentCfg {
  const method = String(input.method ?? "POST").toUpperCase();
  if (!METHODS.includes(method)) bad("Método no permitido");
  if (typeof input.url !== "string" || !input.url.trim()) bad("Falta la URL");
  return {
    method,
    url: String(input.url).trim(),
    headers: stringMap(input.headers ?? {}, "Headers"),
    body: input.body ?? null,
    replyPath: typeof input.replyPath === "string" ? input.replyPath.trim() : "reply",
    timeoutMs: Math.min(60000, Math.max(1000, Number(input.timeoutMs) || 20000)),
  };
}

export async function saveAgent(userId: string, projectId: string, input: Record<string, unknown>) {
  await projectAccess(userId, projectId);
  const cfg = parseAgent(input);
  const [row] = await db()
    .insert(agent)
    .values({ projectId, ...cfg })
    .onConflictDoUpdate({ target: agent.projectId, set: { ...cfg, updatedAt: new Date() } })
    .returning();
  return row!;
}

async function envSecrets(env: typeof environment.$inferSelect) {
  const secrets = Object.fromEntries(Object.entries(env.secrets).map(([k, v]) => [k, decrypt(v)]));
  return { secrets, ctxEnv: { ...env.variables, ...secrets } };
}

/** "Probar petición": sends one message with the (possibly unsaved) agent config. Nothing is stored. */
export async function testAgent(userId: string, projectId: string, input: { agent?: unknown; environmentId?: unknown; text?: unknown }) {
  await projectAccess(userId, projectId);
  const cfg = parseAgent((input.agent ?? {}) as Record<string, unknown>);
  const [env] = await db().select().from(environment).where(and(eq(environment.id, String(input.environmentId)), eq(environment.projectId, projectId)));
  if (!env) return bad("Elige un ambiente");
  const { secrets, ctxEnv } = await envSecrets(env);
  const text = typeof input.text === "string" && input.text ? input.text : "Hola";
  return callAgent(cfg, { env: ctxEnv, run: { customer_id: `test_${randomBytes(4).toString("hex")}` }, turn: { text } }, Object.values(secrets));
}

// Simulations
export async function listSimulations(userId: string, projectId: string) {
  await projectAccess(userId, projectId);
  const rows = await db().select().from(simulation).where(eq(simulation.projectId, projectId)).orderBy(desc(simulation.createdAt));
  return rows.map((s) => ({ ...s, turns: toTurns(s.turns) }));
}

const CHECKS = ["contains", "not_contains", "field_exists", "field_equals", "list_contains"];

function parseTurn(t: unknown): TurnSpec {
  const o = typeof t === "string" ? { text: t, checks: [] } : (t as { text?: unknown; checks?: unknown });
  const text = typeof o?.text === "string" ? o.text.trim() : "";
  if (!text || text.length > 2000) bad("Cada turno necesita texto de hasta 2000 caracteres");
  const raw = Array.isArray(o.checks) ? o.checks : [];
  if (raw.length > 10) bad("Máximo 10 verificaciones por turno");
  const checks = raw.map((c: Check): Check => {
    if (!CHECKS.includes(c?.type)) bad("Tipo de verificación inválido");
    const needsPath = c.type.startsWith("field") || c.type === "list_contains";
    const path = typeof c.path === "string" ? c.path.trim() : "";
    const value = typeof c.value === "string" ? c.value : "";
    if (needsPath && !path) bad("La verificación necesita una ruta del campo");
    if (c.type !== "field_exists" && !value) bad("La verificación necesita un valor");
    return { type: c.type, ...(needsPath ? { path } : {}), ...(c.type !== "field_exists" ? { value } : {}) };
  });
  return { text, checks };
}

export async function saveSimulation(userId: string, projectId: string, input: { id?: unknown; name?: unknown; turns?: unknown }) {
  await projectAccess(userId, projectId);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) bad("El nombre debe tener entre 1 y 80 caracteres");
  if (!Array.isArray(input.turns) || !input.turns.length || input.turns.length > 50) bad("Escribe entre 1 y 50 turnos");
  const turns = (input.turns as unknown[]).map(parseTurn);
  if (typeof input.id === "string") {
    const [row] = await db().update(simulation).set({ name, turns }).where(and(eq(simulation.id, input.id), eq(simulation.projectId, projectId))).returning();
    return row ?? bad("Simulación no encontrada");
  }
  const [row] = await db().insert(simulation).values({ projectId, name, turns }).returning();
  return row!;
}

export async function deleteSimulation(userId: string, projectId: string, simulationId: string) {
  await projectAccess(userId, projectId);
  await db().delete(simulation).where(and(eq(simulation.id, simulationId), eq(simulation.projectId, projectId)));
}

// Runs
export async function startBatch(
  userId: string,
  projectId: string,
  input: { simulationIds?: unknown; environmentId?: unknown; repetitions?: unknown; confirmProduction?: unknown },
) {
  await projectAccess(userId, projectId);
  const ids = Array.isArray(input.simulationIds) ? [...new Set(input.simulationIds.map(String))] : [];
  const reps = Math.min(20, Math.max(1, Math.floor(Number(input.repetitions) || 1)));
  if (!ids.length) bad("Elige al menos una simulación");
  if (ids.length * reps > 50) bad("Un lote admite como máximo 50 corridas");
  const sims = await db().select().from(simulation).where(and(eq(simulation.projectId, projectId), inArray(simulation.id, ids)));
  if (sims.length !== ids.length) bad("Simulación no encontrada");
  const [env] = await db().select().from(environment).where(and(eq(environment.id, String(input.environmentId)), eq(environment.projectId, projectId)));
  if (!env) return bad("Elige un ambiente");
  if (env.isProduction && input.confirmProduction !== true) return bad("Este ambiente es de producción: confirma para correr");
  const [ag] = await db().select().from(agent).where(eq(agent.projectId, projectId));
  if (!ag) return bad("Configura el agente primero");
  const cfg: AgentCfg = { method: ag.method, url: ag.url, headers: ag.headers, body: ag.body, replyPath: ag.replyPath, timeoutMs: ag.timeoutMs };
  const batchId = randomUUID();
  const rows = sims.flatMap((sim) =>
    Array.from({ length: reps }, () => ({
      projectId, batchId, simulationId: sim.id, environmentId: env.id,
      simulationName: sim.name, environmentName: env.name,
      customerId: `sim_${randomBytes(6).toString("hex")}`, // one id per run, reused by all its turns
      agent: cfg, turns: toTurns(sim.turns),
    })),
  );
  const runs = await db().insert(run).values(rows).returning();
  await Promise.all(runs.map((r) => enqueueRun(r.id)));
  return { batchId, runs };
}

export async function getBatch(userId: string, projectId: string, batchId: string) {
  await projectAccess(userId, projectId);
  const runs = await db().select().from(run).where(and(eq(run.projectId, projectId), eq(run.batchId, batchId))).orderBy(run.createdAt);
  const turns = runs.length ? await db().select({ runId: runTurn.runId, idx: runTurn.idx, status: runTurn.status }).from(runTurn).where(inArray(runTurn.runId, runs.map((r) => r.id))) : [];
  return runs.map((r) => ({
    id: r.id, simulationName: r.simulationName, status: r.status, customerId: r.customerId, error: r.error,
    total: r.turns.length, turns: turns.filter((t) => t.runId === r.id).map(({ idx, status }) => ({ idx, status })),
  }));
}

/** Stops runs that have not finished. A running run stops after its current turn. */
export async function cancelBatch(userId: string, projectId: string, batchId: string) {
  await projectAccess(userId, projectId);
  await db().update(run).set({ status: "canceled", finishedAt: new Date() })
    .where(and(eq(run.projectId, projectId), eq(run.batchId, batchId), inArray(run.status, ["queued", "running"])));
  await settleBatch(batchId);
}

export async function cancelRun(userId: string, runId: string) {
  const [r] = await db().select({ projectId: run.projectId }).from(run).where(eq(run.id, runId));
  if (!r) throw new ForbiddenError("Corrida no encontrada");
  await projectAccess(userId, r.projectId);
  await db().update(run).set({ status: "canceled", finishedAt: new Date() }).where(and(eq(run.id, runId), inArray(run.status, ["queued", "running"])));
  await settle(runId);
}

export async function startRun(userId: string, simulationId: string, input: { environmentId?: unknown; confirmProduction?: unknown }) {
  const [sim] = await db().select().from(simulation).where(eq(simulation.id, simulationId));
  if (!sim) throw new ForbiddenError("Simulación no encontrada");
  const { runs } = await startBatch(userId, sim.projectId, { ...input, simulationIds: [sim.id] });
  return runs[0]!;
}

export async function listRuns(userId: string, projectId: string) {
  await projectAccess(userId, projectId);
  return db()
    .select({ id: run.id, batchId: run.batchId, simulationName: run.simulationName, environmentName: run.environmentName, status: run.status, createdAt: run.createdAt, finishedAt: run.finishedAt })
    .from(run).where(eq(run.projectId, projectId)).orderBy(desc(run.createdAt)).limit(60);
}

export async function getRun(userId: string, runId: string) {
  const [r] = await db().select().from(run).where(eq(run.id, runId));
  if (!r) throw new ForbiddenError("Corrida no encontrada");
  await projectAccess(userId, r.projectId);
  const done = await db().select().from(runTurn).where(eq(runTurn.runId, runId)).orderBy(runTurn.idx);
  const { agent: _snapshot, ...rest } = r;
  return { ...rest, turns: toTurns(r.turns), done };
}

// Demo: an environment, agent and simulation pointing at the built-in demo agent.
export async function seedDemo(userId: string, projectId: string) {
  await projectAccess(userId, projectId);
  const token = process.env.DEMO_AGENT_TOKEN;
  if (!token) return bad("El agente demo no está configurado en este servidor");
  const base = process.env.BETTER_AUTH_URL ?? `https://${process.env.VERCEL_URL}`;
  await saveEnvironment(userId, projectId, { name: "demo", variables: { AGENT_URL: `${base}/demo-agent` }, secrets: { AGENT_TOKEN: token } });
  await saveAgent(userId, projectId, {
    method: "POST", url: "{{env.AGENT_URL}}", replyPath: "reply",
    headers: { "Content-Type": "application/json", Authorization: "Bearer {{env.AGENT_TOKEN}}" },
    body: { customer_id: "{{run.customer_id}}", message: "{{turn.text}}" },
  });
  const existing = (await listSimulations(userId, projectId)).find((s) => s.name === "Compra básica");
  if (!existing)
    await saveSimulation(userId, projectId, {
      name: "Compra básica",
      turns: [
        { text: "Hola, busco un auto familiar", checks: [] },
        { text: "¿Qué te dije que buscaba?", checks: [{ type: "contains", value: "familiar" }] },
        { text: "Quiero ver el precio", checks: [] },
      ],
    });
}
