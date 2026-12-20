export type Ctx = Record<string, unknown>;

const get = (o: unknown, path: string) =>
  path.split(".").reduce<unknown>((a, k) => (a as Record<string, unknown> | undefined)?.[k], o);
const WHOLE = /^\{\{\s*([\w.]+)\s*\}\}$/;
const INLINE = /\{\{\s*([\w.]+)\s*\}\}/g;

function lookup(ctx: Ctx, path: string) {
  const v = get(ctx, path);
  if (v === undefined) throw new Error(`Variable no definida: ${path}`);
  return v;
}

/** Substitutes {{path}} over parsed JSON, so quotes in values can never break the structure. */
export function render(value: unknown, ctx: Ctx): unknown {
  if (typeof value === "string") {
    const whole = WHOLE.exec(value);
    if (whole) return lookup(ctx, whole[1]!);
    return value.replace(INLINE, (_, p: string) => {
      const v = lookup(ctx, p);
      return typeof v === "string" ? v : JSON.stringify(v);
    });
  }
  if (Array.isArray(value)) return value.map((v) => render(v, ctx));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, render(v, ctx)]));
  return value;
}

export const pick = (data: unknown, path: string) => (path ? get(data, path) : data);
