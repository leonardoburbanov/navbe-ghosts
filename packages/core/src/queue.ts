import { send } from "@vercel/queue";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "./db.js";
import { queuePing } from "./schema.js";

export const PING_TOPIC = "pings";
export type PingMessage = { pingId: string };

export async function consumePing({ pingId }: PingMessage) {
  // Idempotent: queues deliver at least once.
  await db()
    .update(queuePing)
    .set({ consumedAt: new Date() })
    .where(and(eq(queuePing.id, pingId), isNull(queuePing.consumedAt)));
}

export async function enqueuePing(userId: string) {
  const [row] = await db().insert(queuePing).values({ userId }).returning();
  const message: PingMessage = { pingId: row!.id };
  if (process.env.VERCEL) await send(PING_TOPIC, message, { idempotencyKey: message.pingId });
  // Local mode: consume in this process.
  else setImmediate(() => void consumePing(message).catch(console.error));
  return row!;
}

export async function getPing(userId: string, pingId: string) {
  const [row] = await db()
    .select()
    .from(queuePing)
    .where(and(eq(queuePing.id, pingId), eq(queuePing.userId, userId)));
  return row;
}

export const RUN_TOPIC = "runs";
export type RunMessage = { runId: string };

export async function enqueueRun(runId: string) {
  if (process.env.VERCEL) return void (await send(RUN_TOPIC, { runId }, { idempotencyKey: runId }));
  // Local mode: execute in this process.
  const { executeRun } = await import("@navbe/core/runner");
  setImmediate(() => void executeRun(runId).catch(console.error));
}
