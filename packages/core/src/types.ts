export type AgentCfg = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  replyPath: string;
  timeoutMs: number;
};

export type Check = {
  type: "contains" | "not_contains" | "field_exists" | "field_equals" | "list_contains";
  path?: string;
  value?: string;
};
export type TurnSpec = { text: string; checks: Check[] };

/** Older runs and simulations stored plain strings. */
export const toTurns = (turns: (string | TurnSpec)[]): TurnSpec[] =>
  turns.map((t) => (typeof t === "string" ? { text: t, checks: [] } : { text: t.text, checks: t.checks ?? [] }));
