import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { pick, render, type Ctx } from "./template.js";
import type { AgentCfg } from "./types.js";

export function isPrivateIp(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPrivateIp(mapped[1]!);
  if (isIP(ip) === 6) return /^(::1?|f[cd]|fe[89ab])/i.test(ip);
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

// ponytail: resolves before fetch, so DNS rebinding between both calls is not covered.
async function assertPublic(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Solo http o https");
  if (process.env.ALLOW_PRIVATE_HOSTS === "1") return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (ips.some(isPrivateIp)) throw new Error("La URL apunta a una red privada");
}

export type AgentResult = {
  status?: number;
  reply?: string;
  ms: number;
  request: string;
  response?: string;
  error?: string;
};

const redactor = (secrets: string[]) => (s: string) =>
  secrets.filter((x) => x.length >= 4).reduce((acc, x) => acc.split(x).join("••••"), s);

/** Sends one request to the agent. Never throws: failures come back in `error`. */
export async function callAgent(cfg: AgentCfg, ctx: Ctx, secrets: string[]): Promise<AgentResult> {
  const t0 = Date.now();
  const redact = redactor(secrets);
  let request = "";
  try {
    const url = new URL(String(render(cfg.url, ctx)));
    const headers = render(cfg.headers, ctx) as Record<string, string>;
    const hasBody = cfg.method !== "GET" && cfg.body !== null && cfg.body !== undefined;
    const body = hasBody ? JSON.stringify(render(cfg.body, ctx)) : undefined;
    request = redact(JSON.stringify({ method: cfg.method, url: url.href, headers, body: body && JSON.parse(body) }, null, 2));
    await assertPublic(url);
    const res = await fetch(url, {
      method: cfg.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const text = (await res.text()).slice(0, 100_000);
    let reply: string | undefined;
    try {
      const v = pick(JSON.parse(text), cfg.replyPath);
      reply = typeof v === "string" ? v : undefined;
    } catch {
      if (!cfg.replyPath) reply = text;
    }
    return { status: res.status, reply, ms: Date.now() - t0, request, response: redact(text).slice(0, 20_000) };
  } catch (e) {
    const err = e as Error;
    const msg = err.name === "TimeoutError" ? "Tiempo de espera agotado" : err.message;
    return { ms: Date.now() - t0, request, error: redact(msg) };
  }
}
