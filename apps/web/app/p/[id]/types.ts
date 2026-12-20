export type Check = { type: "contains" | "not_contains" | "field_exists" | "field_equals" | "list_contains"; path?: string; value?: string };
export type TurnSpec = { text: string; checks: Check[] };
export type Env = { id: string; name: string; variables: Record<string, string>; secretNames: string[]; isProduction: boolean };
export type Sim = { id: string; name: string; turns: TurnSpec[] };
export type RunRow = { id: string; batchId: string | null; simulationName: string; environmentName: string; status: string; createdAt: string };
export type Turn = { idx: number; userText: string; status: string; reply: string | null; httpStatus: number | null; latencyMs: number | null; failures: string[]; error: string | null; request: string | null; response: string | null };
export type RunFull = RunRow & { turns: TurnSpec[]; customerId: string; error: string | null; done: Turn[] };
export type Lane = { id: string; simulationName: string; status: string; customerId: string; error: string | null; total: number; turns: { idx: number; status: string }[] };
export const finished = (s: string) => !["queued", "running"].includes(s);
