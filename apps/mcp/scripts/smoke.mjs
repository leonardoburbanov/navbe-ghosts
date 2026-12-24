// Smoke test of a running MCP server: node scripts/smoke.mjs <mcp-url> <access-token> [projectId]
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const [url, token, projectId] = process.argv.slice(2);
const client = new Client({ name: "smoke", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url), { authProvider: { token: async () => token } }));
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
};
console.log("tools:", (await client.listTools()).tools.map((t) => t.name).join(", "));
const projects = await call("list_projects");
console.log("projects:", JSON.stringify(projects));
const pid = projectId ?? projects[0]?.id;
if (pid) {
  console.log("envs:", JSON.stringify((await call("list_environments", { projectId: pid })).map((e) => e.name)));
  console.log("sims:", JSON.stringify((await call("list_simulations", { projectId: pid })).map((s) => s.name)));
  console.log("forbidden project:", JSON.stringify(await call("list_simulations", { projectId: "00000000-0000-0000-0000-000000000000" })));
}
if (pid) {
  const [env] = await call("list_environments", { projectId: pid });
  const sim = await call("save_simulation", { projectId: pid, name: "MCP smoke", turns: [{ text: "Hi, I am looking for a family car" }, { text: "What did I say?", checks: [{ type: "contains", value: "zzz-never" }] }] });
  const { batchId, runs } = await call("run_simulations", { projectId: pid, simulationIds: [sim.id], environmentId: env.id, repetitions: 3 });
  let lanes;
  for (let i = 0; i < 40; i++) {
    lanes = await call("get_batch", { projectId: pid, batchId });
    if (lanes.every((l) => !["queued", "running"].includes(l.status))) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log("batch:", lanes.map((l) => l.status).join(","), "unique customers:", new Set(runs.map((r) => r.customerId)).size);
  const run = await call("get_run", { runId: runs[0].id });
  console.log("failed turn:", JSON.stringify(run.turns.filter((t) => t.failures?.length).map((t) => [t.n, t.failures])));
  const view = await client.callTool({ name: "show_run", arguments: { runId: runs[0].id } });
  console.log("show_run ui:", JSON.stringify(view._meta ?? null), "has data:", !!view.structuredContent?.data);
  const ui = await client.readResource({ uri: "ui://navbe-ghost/run" });
  console.log("ui resource:", ui.contents[0].mimeType, ui.contents[0].text.length, "bytes");
}
await client.close();
