import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "./db.js";
import { projectAccess } from "./store.js";
import { eventLog, run, runTurn } from "./schema.js";

const DONE = ["passed", "failed", "error", "canceled"];

/** Records run.failed for a failed run and batch.finished once every run of its batch is done. Idempotent. */
export async function settle(runId: string) {
  const [r] = await db().select().from(run).where(eq(run.id, runId));
  if (!r || !DONE.includes(r.status)) return;
  if (r.status === "failed" || r.status === "error") {
    const bad = (await db().select().from(runTurn).where(eq(runTurn.runId, runId)).orderBy(asc(runTurn.idx))).find((t) => t.status === "failed" || t.status === "error");
    await db().insert(eventLog).values({
      eventId: `run.failed:${runId}`, projectId: r.projectId, name: "run.failed",
      data: { runId, batchId: r.batchId, projectId: r.projectId, simulation: r.simulationName, status: r.status, failedTurn: bad ? bad.idx + 1 : null, reason: (bad?.failures[0] ?? bad?.error ?? r.error ?? "").slice(0, 200) },
    }).onConflictDoNothing();
  }
  if (!r.batchId) return;
  const runs = await db().select({ status: run.status }).from(run).where(eq(run.batchId, r.batchId));
  if (!runs.every((x) => DONE.includes(x.status))) return;
  const count = (s: string) => runs.filter((x) => x.status === s).length;
  await db().insert(eventLog).values({
    eventId: `batch.finished:${r.batchId}`, projectId: r.projectId, name: "batch.finished",
    data: { batchId: r.batchId, projectId: r.projectId, total: runs.length, passed: count("passed"), failed: count("failed"), error: count("error"), canceled: count("canceled") },
  }).onConflictDoNothing();
}

export async function settleBatch(batchId: string) {
  const rows = await db().select({ id: run.id }).from(run).where(eq(run.batchId, batchId)).limit(1);
  if (rows[0]) await settle(rows[0].id);
}

/**
 * Events of a project after a cursor (the last seq seen). A null cursor means "from now": nothing is replayed.
 * ponytail: seq is assigned at insert, so a transaction that commits late could be skipped; at-least-once is not guaranteed under heavy concurrency.
 */
export async function eventsSince(userId: string, projectId: string, names: string[], cursor: string | null, limit = 100) {
  await projectAccess(userId, projectId);
  if (cursor === null) {
    const [m] = await db().select({ seq: sql<number>`coalesce(max(${eventLog.seq}), 0)` }).from(eventLog).where(eq(eventLog.projectId, projectId));
    return { events: [], cursor: String(m?.seq ?? 0), hasMore: false };
  }
  const rows = await db().select().from(eventLog)
    .where(and(eq(eventLog.projectId, projectId), inArray(eventLog.name, names), gt(eventLog.seq, Number(cursor) || 0)))
    .orderBy(asc(eventLog.seq)).limit(limit + 1);
  const page = rows.slice(0, limit);
  return { events: page, cursor: String(page.at(-1)?.seq ?? cursor), hasMore: rows.length > limit };
}
