export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(Array.isArray(body.message) ? body.message.join(", ") : (body.message ?? `Error ${res.status}`));
  return body as T;
}

export const post = <T,>(path: string, data?: unknown, method = "POST") =>
  call<T>(path, { method, body: data === undefined ? undefined : JSON.stringify(data) });

/** "KEY=value" lines → object. */
export function parseLines(text: string) {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}
