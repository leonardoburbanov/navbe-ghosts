import type { Check } from "./types.js";

/** Values at `a.b[0].c` or `a[*].b` (wildcard flattens lists). */
export function resolve(data: unknown, path: string): unknown[] {
  let cur: unknown[] = [data];
  for (const key of path.replace(/\[(\w+|\*)\]/g, ".$1").split(".").filter(Boolean)) {
    cur = cur.flatMap((v) => {
      if (key === "*") return Array.isArray(v) ? v : [];
      if (v === null || typeof v !== "object") return [];
      const next = (v as Record<string, unknown>)[key];
      return next === undefined ? [] : [next];
    });
  }
  return cur;
}

const str = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/** Returns one message per failed check. `body` is the parsed JSON response, if any. */
export function runChecks(checks: Check[], reply: string, body: unknown): string[] {
  const failures: string[] = [];
  for (const c of checks) {
    const found = c.path ? resolve(body, c.path).filter((v) => v !== null) : [];
    const value = c.value ?? "";
    const ok =
      c.type === "contains" ? reply.toLowerCase().includes(value.toLowerCase())
      : c.type === "not_contains" ? !reply.toLowerCase().includes(value.toLowerCase())
      : c.type === "field_exists" ? found.length > 0
      : c.type === "field_equals" ? found.some((v) => str(v) === value)
      : found.some((v) => str(v) === value); // list_contains: path usually ends in [*]
    if (!ok) {
      const label = { contains: "does not contain", not_contains: "contains", field_exists: "does not exist", field_equals: "is not equal to", list_contains: "does not include" }[c.type];
      failures.push(c.type === "contains" || c.type === "not_contains" ? `La respuesta ${label} "${value}"` : `${c.path} ${label}${c.type === "field_exists" ? "" : ` "${value}"`}`);
    }
  }
  return failures;
}
