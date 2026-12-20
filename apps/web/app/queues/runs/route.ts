import { type RunMessage } from "@navbe/core";
import { executeRun } from "@navbe/core/runner";
import { handleCallback } from "@vercel/queue";

export const maxDuration = 300;

// Private: only Vercel Queues can invoke it (see vercel.json).
export const POST = handleCallback<RunMessage>(({ runId }) => executeRun(runId));
