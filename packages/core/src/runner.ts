import { settle } from "./events.js";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { and, eq } from "drizzle-orm";
import { runChecks } from "./checks.js";
import { decrypt } from "./crypto.js";
import { db } from "./db.js";
import { callAgent } from "./http.js";
import { environment, run, runTurn } from "./schema.js";
import { toTurns } from "./types.js";

let saver: PostgresSaver | undefined;
const checkpoints = () => (saver ??= PostgresSaver.fromConnString(process.env.DATABASE_URL!));
export const setupCheckpoints = () => checkpoints().setup();

const State = Annotation.Root({ idx: Annotation<number>(), stop: Annotation<boolean>() });

const where = (runId: string, idx: number) => and(eq(runTurn.runId, runId), eq(runTurn.idx, idx));

/**
 * Runs one conversation: sendTurn → checkTurn → (next turn | end).
 * Safe against duplicate deliveries: only one worker can claim a queued run, and a turn
 * that was marked `sending` is never sent twice.
 */
export async function executeRun(runId: string) {
  const [r] = await db().update(run).set({ status: "running", startedAt: new Date() }).where(and(eq(run.id, runId), eq(run.status, "queued"))).returning();
  if (!r) return;
  try {
    const [env] = r.environmentId ? await db().select().from(environment).where(eq(environment.id, r.environmentId)) : [];
    if (!env) throw new Error("The environment no longer exists");
    const turns = toTurns(r.turns);
    const secrets = Object.fromEntries(Object.entries(env.secrets).map(([k, v]) => [k, decrypt(v)]));
    const ctx = { env: { ...env.variables, ...secrets }, run: { customer_id: r.customerId } };

    const sendTurn = async (s: typeof State.State) => {
      const text = turns[s.idx]!.text;
      const [row] = await db().insert(runTurn).values({ runId, idx: s.idx, userText: text }).onConflictDoNothing().returning();
      if (!row) {
        const [old] = await db().select().from(runTurn).where(where(runId, s.idx));
        if (old?.status === "sending")
          await db().update(runTurn).set({ status: "error", error: "This turn was already sent and is not resent, to avoid duplicating actions." }).where(where(runId, s.idx));
        return {};
      }
      const res = await callAgent(r.agent, { ...ctx, turn: { text } }, Object.values(secrets));
      await db().update(runTurn).set({
        status: res.error ? "error" : "sent", httpStatus: res.status, reply: res.reply, latencyMs: res.ms,
        request: res.request, response: res.response, error: res.error,
      }).where(where(runId, s.idx));
      return {};
    };

    const checkTurn = async (s: typeof State.State) => {
      const [t] = await db().select().from(runTurn).where(where(runId, s.idx));
      let status = t!.status;
      if (status === "sent") {
        const failures: string[] = [];
        if (!t!.httpStatus || t!.httpStatus < 200 || t!.httpStatus > 299) failures.push(`HTTP ${t!.httpStatus}`);
        if (!t!.reply?.trim()) failures.push("Empty reply");
        let body: unknown;
        try { body = JSON.parse(t!.response ?? ""); } catch { /* not JSON: only text checks apply */ }
        failures.push(...runChecks(turns[s.idx]!.checks, t!.reply ?? "", body));
        status = failures.length ? "failed" : "ok";
        await db().update(runTurn).set({ status, failures }).where(where(runId, s.idx));
      }
      const next = s.idx + 1;
      const [cur] = await db().select({ status: run.status }).from(run).where(eq(run.id, runId));
      return { idx: next, stop: status === "error" || cur?.status === "canceled" || next >= turns.length };
    };

    // ponytail: whole conversation in one invocation. Resume per turn (interruptAfter) when runs exceed the function limit.
    const graph = new StateGraph(State)
      .addNode("sendTurn", sendTurn)
      .addNode("checkTurn", checkTurn)
      .addEdge(START, "sendTurn")
      .addEdge("sendTurn", "checkTurn")
      .addConditionalEdges("checkTurn", (s) => (s.stop ? END : "sendTurn"))
      .compile({ checkpointer: checkpoints() });
    await graph.invoke({ idx: 0, stop: false }, { configurable: { thread_id: runId }, recursionLimit: turns.length * 2 + 10 });

    const done = await db().select().from(runTurn).where(eq(runTurn.runId, runId));
    const failedTurn = done.find((t) => t.status === "error");
    const status = failedTurn ? "error" : done.some((t) => t.status === "failed") ? "failed" : "passed";
    // Only a running run is finalized: a canceled one keeps its status.
    await db().update(run).set({ status, error: failedTurn?.error ?? null, finishedAt: new Date() }).where(and(eq(run.id, runId), eq(run.status, "running")));
  } catch (e) {
    await db().update(run).set({ status: "error", error: (e as Error).message.slice(0, 500), finishedAt: new Date() }).where(and(eq(run.id, runId), eq(run.status, "running")));
  }
  await settle(runId).catch(() => {}); // events are best-effort: a failed insert must not fail the run
}
