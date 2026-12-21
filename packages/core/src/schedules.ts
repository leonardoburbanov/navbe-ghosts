import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "./db.js";
import { InvalidInputError } from "./projects.js";
import { environment, schedule, simulation } from "./schema.js";
import { projectAccess, startBatch } from "./store.js";

const NS = "navbe";
export const SCHEDULES_TOPIC = "schedules";
export type ScheduleMessage = { scheduleId: string; executionId?: string; payload?: { scheduleId?: string } };

const bad = (m: string): never => {
  throw new InvalidInputError(m);
};

/** Five fields like Vercel's: no names, and day-of-month and day-of-week cannot both be set. */
export function parseCron(expr: unknown) {
  const cron = typeof expr === "string" ? expr.trim().replace(/\s+/g, " ") : "";
  const f = cron.split(" ");
  if (f.length !== 5 || !f.every((x) => /^[0-9*/,-]+$/.test(x))) bad("Cron inválido: usa 5 campos, p. ej. 0 9 * * 1-5");
  if (f[2] !== "*" && f[4] !== "*") bad("Cron inválido: día del mes y día de la semana no pueden usarse a la vez");
  // ponytail: Hobby allows one run per 15 minutes at most; Vercel enforces it and its error is passed through.
  if (f[0] === "*" || /^\*\/([1-9]|1[0-4])$/.test(f[0]!)) bad("Mínimo una ejecución cada 15 minutos");
  return cron;
}

function parseZone(tz: unknown) {
  const timezone = typeof tz === "string" && tz ? tz : "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    bad(`Zona horaria inválida: ${timezone}`);
  }
  return timezone;
}

type Row = typeof schedule.$inferSelect;

async function mirror(op: "save" | "delete", row: Row) {
  if (!process.env.VERCEL) return; // locally there is no Vercel to fire it; "run now" still works
  const { Schedules, SchedulesApiError } = await import("@vercel/schedules");
  const key = { name: row.id, namespace: NS };
  try {
    if (op === "delete") return await Schedules.delete(key);
    const body = { expression: { type: "cron" as const, cron: row.cron }, timezone: row.timezone, target: { topic: SCHEDULES_TOPIC }, payload: { scheduleId: row.id } };
    const exists = await Schedules.get(key).then(() => true, (e: unknown) => (e instanceof SchedulesApiError && e.code === "not_found" ? false : Promise.reject(e)));
    if (exists) await Schedules.update({ ...key, ...body });
    else await Schedules.create({ ...key, ...body });
    await (row.enabled ? Schedules.enable(key) : Schedules.disable(key)).catch((e: unknown) => {
      if (!(e instanceof SchedulesApiError && /already/.test(e.code ?? ""))) throw e;
    });
  } catch (e) {
    if (op === "delete" && e instanceof SchedulesApiError && e.code === "not_found") return;
    throw e instanceof SchedulesApiError ? new InvalidInputError(`Vercel Schedules: ${e.message}`) : e;
  }
}

export async function listSchedules(userId: string, projectId: string) {
  await projectAccess(userId, projectId);
  return db().select().from(schedule).where(eq(schedule.projectId, projectId)).orderBy(desc(schedule.createdAt));
}

export async function saveSchedule(
  userId: string,
  projectId: string,
  input: { id?: unknown; name?: unknown; simulationIds?: unknown; environmentId?: unknown; repetitions?: unknown; cron?: unknown; timezone?: unknown; enabled?: unknown; confirmProduction?: unknown },
) {
  await projectAccess(userId, projectId);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) bad("El nombre debe tener entre 1 y 80 caracteres");
  const simulationIds = Array.isArray(input.simulationIds) ? [...new Set(input.simulationIds.map(String))] : [];
  const repetitions = Math.min(20, Math.max(1, Math.floor(Number(input.repetitions) || 1)));
  const values = {
    projectId, name, simulationIds, repetitions, cron: parseCron(input.cron), timezone: parseZone(input.timezone),
    environmentId: String(input.environmentId), enabled: input.enabled !== false, confirmProduction: input.confirmProduction === true,
  };
  // Validate selection, environment and the production rule now, so a bad schedule never fires: a dry check by reusing startBatch's rules.
  await checkBatch(projectId, values);
  let row: Row | undefined;
  if (typeof input.id === "string") {
    [row] = await db().update(schedule).set(values).where(and(eq(schedule.id, input.id), eq(schedule.projectId, projectId))).returning();
    if (!row) bad("Programación no encontrada");
  } else {
    try {
      [row] = await db().insert(schedule).values({ ...values, createdBy: userId }).returning();
    } catch {
      bad("Ya existe una programación con ese nombre");
    }
  }
  try {
    await mirror("save", row!);
  } catch (e) {
    if (typeof input.id !== "string") await db().delete(schedule).where(eq(schedule.id, row!.id)); // do not keep a schedule Vercel refused
    throw e;
  }
  return row!;
}

async function checkBatch(projectId: string, v: { simulationIds: string[]; environmentId: string; repetitions: number; confirmProduction: boolean }) {
  if (!v.simulationIds.length) bad("Elige al menos una simulación");
  if (v.simulationIds.length * v.repetitions > 50) bad("Un lote admite como máximo 50 corridas");
  const sims = await db().select({ id: simulation.id }).from(simulation).where(and(eq(simulation.projectId, projectId), inArray(simulation.id, v.simulationIds)));
  if (sims.length !== v.simulationIds.length) bad("Simulación no encontrada");
  const [env] = await db().select().from(environment).where(and(eq(environment.id, v.environmentId), eq(environment.projectId, projectId)));
  if (!env) bad("Elige un ambiente");
  if (env!.isProduction && !v.confirmProduction) bad("Este ambiente es de producción: confirma para programar");
}

export async function deleteSchedule(userId: string, projectId: string, scheduleId: string) {
  await projectAccess(userId, projectId);
  const [row] = await db().select().from(schedule).where(and(eq(schedule.id, scheduleId), eq(schedule.projectId, projectId)));
  if (!row) return;
  await mirror("delete", row);
  await db().delete(schedule).where(eq(schedule.id, scheduleId));
}

/** Starts the schedule's batch as the user who created it. Called by the queue consumer and by "run now". */
export async function fireSchedule(scheduleId: string, executionId?: string) {
  const [row] = await db().select().from(schedule).where(eq(schedule.id, scheduleId));
  if (!row || (executionId && row.lastExecutionId === executionId)) return null;
  if (executionId && !row.enabled) return null;
  try {
    const { batchId } = await startBatch(row.createdBy, row.projectId, {
      simulationIds: row.simulationIds, environmentId: row.environmentId, repetitions: row.repetitions, confirmProduction: row.confirmProduction,
    });
    await db().update(schedule).set({ lastRunAt: new Date(), lastBatchId: batchId, lastExecutionId: executionId ?? row.lastExecutionId, lastError: null }).where(eq(schedule.id, scheduleId));
    return batchId;
  } catch (e) {
    await db().update(schedule).set({ lastRunAt: new Date(), lastExecutionId: executionId ?? row.lastExecutionId, lastError: (e as Error).message.slice(0, 300) }).where(eq(schedule.id, scheduleId));
    return null;
  }
}

export async function runScheduleNow(userId: string, projectId: string, scheduleId: string) {
  await projectAccess(userId, projectId);
  const [row] = await db().select().from(schedule).where(and(eq(schedule.id, scheduleId), eq(schedule.projectId, projectId)));
  if (!row) bad("Programación no encontrada");
  const batchId = await fireSchedule(scheduleId);
  if (!batchId) bad((await db().select().from(schedule).where(eq(schedule.id, scheduleId)))[0]?.lastError ?? "No se pudo iniciar");
  return { batchId };
}
