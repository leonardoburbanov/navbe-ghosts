import { App } from "@modelcontextprotocol/ext-apps";

// Mini app shown inside Claude: one run as a chat with per-turn results.
const BODY = "M12 52C12 24 29 8 50 8s38 16 38 44v44c-4 7-9 7-13 0s-9-7-13 0-9 7-13 0-9-7-12 0-9 7-13 0-9-7-12 0z";
const TINT: Record<string, string> = { passed: "#58c08a", failed: "#e39a74", error: "#6b7280", canceled: "#6b7280" };
type Turn = { n: number; user: string; status: string; http?: number; ms?: number; reply?: string; failures?: string[]; error?: string };
type Run = { id: string; simulation: string; environment: string; status: string; customerId: string; error?: string; turns: Turn[] };

const esc = (s = "") => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const root = document.getElementById("root")!;
const app = new App({ name: "Navbe Ghost run", version: "1.0.0" });
let timer: ReturnType<typeof setTimeout> | undefined;

function render(r: Run) {
  const tint = TINT[r.status] ?? "#9fb4ff";
  const mouth = r.status === "passed" ? "M40 64q10 11 20 0" : r.status === "failed" ? "M40 72q10-11 20 0" : "M42 68h16";
  root.innerHTML = `
    <header>
      <svg viewBox="0 0 100 100" width="44" height="44" aria-hidden="true"><path d="${BODY}" fill="${tint}"/><g fill="#0c0e13"><circle cx="38" cy="48" r="5"/><circle cx="62" cy="48" r="5"/></g><path d="${mouth}" fill="none" stroke="#0c0e13" stroke-width="4" stroke-linecap="round"/></svg>
      <div><h1>${esc(r.simulation)} <span class="badge ${r.status}">${r.status}</span></h1>
      <p>${esc(r.environment)} · cliente <code>${esc(r.customerId)}</code></p></div>
    </header>
    ${r.error ? `<p class="err">${esc(r.error)}</p>` : ""}
    ${r.turns.map((t) => `
      <div class="u">${esc(t.user)}</div>
      ${t.status === "pending" ? `<div class="a pending">…</div>` : `<div class="a ${t.status}">${esc(t.reply || t.error || "Respuesta vacía")}
        <small><span class="badge ${t.status}">${t.status}</span> ${t.http ? `HTTP ${t.http}` : ""} ${t.ms ? `${t.ms} ms` : ""}</small>
        ${(t.failures ?? []).map((f) => `<small class="fail">✗ ${esc(f)}</small>`).join("")}</div>`}`).join("")}`;
  clearTimeout(timer);
  if (r.status === "queued" || r.status === "running") {
    timer = setTimeout(async () => {
      const res = await app.callServerTool({ name: "get_run", arguments: { runId: r.id } });
      const next = (res.structuredContent as { data?: Run } | undefined)?.data;
      if (next) render(next);
    }, 2000);
  }
}

app.ontoolresult = (result) => {
  const run = (result.structuredContent as { data?: Run } | undefined)?.data;
  if (run) render(run);
  else root.textContent = result.content?.map((c) => ("text" in c ? c.text : "")).join("") ?? "";
};
void app.connect();
