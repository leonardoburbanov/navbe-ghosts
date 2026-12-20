export type AgentCfg = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  replyPath: string;
  timeoutMs: number;
};
