import { fireSchedule } from "@navbe/core";
import { handleCallback } from "@vercel/queue";

export const maxDuration = 60;

type Msg = { executionId: string; payload?: { scheduleId?: string } };

// Private: Vercel Schedules publish here (see vercel.json). Starting the batch only enqueues runs, so this stays short.
export const POST = handleCallback<Msg>(async ({ executionId, payload }) => {
  if (payload?.scheduleId) await fireSchedule(payload.scheduleId, executionId);
});
