import { consumePing, type PingMessage } from "@navbe/core";
import { handleCallback } from "@vercel/queue";

// Private: only Vercel Queues can invoke it (see vercel.json).
export const POST = handleCallback<PingMessage>(consumePing);
