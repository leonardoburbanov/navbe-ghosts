import { db, schema } from "@navbe/core";
import { asc, eq } from "drizzle-orm";

// A tiny sales agent used to try the product. Replies via OpenRouter when a key is set,
// otherwise with fixed rules. Remembers the conversation by customer_id.
const SYSTEM =
  "Eres Valeria, vendedora de una agencia ficticia de autos. Responde en español, en máximo 2 frases. " +
  "Recuerda lo que el cliente te dijo antes. Si pregunta por precios inventa cifras razonables en dólares.";

export async function POST(req: Request) {
  const token = process.env.DEMO_AGENT_TOKEN;
  if (!token || req.headers.get("authorization") !== `Bearer ${token}`) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { customer_id, message } = await req.json().catch(() => ({}));
  if (typeof customer_id !== "string" || typeof message !== "string" || !customer_id || !message || message.length > 2000)
    return Response.json({ error: "customer_id and message are required" }, { status: 400 });

  const { demoMessage } = schema;
  const history = (await db().select().from(demoMessage).where(eq(demoMessage.customerId, customer_id)).orderBy(asc(demoMessage.createdAt))).slice(-20);
  await db().insert(demoMessage).values({ customerId: customer_id, role: "user", content: message });

  let reply: string;
  if (process.env.OPENROUTER_API_KEY) {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.DEMO_MODEL ?? "openai/gpt-4o-mini",
        max_tokens: 200,
        messages: [{ role: "system", content: SYSTEM }, ...history.map((m) => ({ role: m.role, content: m.content })), { role: "user", content: message }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return Response.json({ error: "model unavailable" }, { status: 502 });
    reply = (await res.json()).choices?.[0]?.message?.content?.trim() ?? "";
  } else {
    // ponytail: rule-based fallback so the demo works without a model key.
    const firstUser = history.find((m) => m.role === "user")?.content;
    reply = /qu[eé] te dije|recuerdas/i.test(message) && firstUser ? `Me dijiste: "${firstUser}".`
      : /precio|cu[aá]nto|cuesta/i.test(message) ? "Ese modelo parte desde 24.900 dólares."
      : history.length === 0 ? "¡Hola! Soy Valeria. ¿Qué tipo de auto buscas?"
      : "Claro, cuéntame más sobre lo que necesitas.";
  }
  await db().insert(demoMessage).values({ customerId: customer_id, role: "assistant", content: reply });
  return Response.json({ reply, turn: history.length / 2 + 1 });
}
