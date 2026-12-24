import { db, schema } from "@navbe/core";
import { asc, eq } from "drizzle-orm";

// A tiny sales agent used to try the product. Replies via OpenRouter when a key is set,
// otherwise with fixed rules. Remembers the conversation by customer_id.
const SYSTEM =
  "You are Valerie, a salesperson at a fictional car dealership. Answer in the customer's language, in at most 2 sentences. " +
  "Remember what the customer told you before. If asked about prices, make up reasonable figures in dollars.";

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
    reply = /what did i (say|tell)|remember|te dije|recuerdas/i.test(message) && firstUser ? `You told me: "${firstUser}".`
      : /price|how much|cost|precio|cu[aá]nto|cuesta/i.test(message) ? "That model starts at 24,900 dollars."
      : history.length === 0 ? "Hi! I am Valerie. What kind of car are you looking for?"
      : "Sure, tell me more about what you need.";
  }
  await db().insert(demoMessage).values({ customerId: customer_id, role: "assistant", content: reply });
  return Response.json({ reply, turn: history.length / 2 + 1 });
}
