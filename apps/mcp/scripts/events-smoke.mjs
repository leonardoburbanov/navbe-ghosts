// Subscribes to run.failed and batch.finished, starts a failing batch and waits for both events.
// node scripts/events-smoke.mjs <mcp-url> <access-token> <projectId>
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { EventsClientExtension } from "@modelcontextprotocol/client/ext/events";

const [url, token, projectId] = process.argv.slice(2);
const events = new EventsClientExtension({ pollIntervalFloorMs: 500 });
const client = new Client({ name: "events-smoke", version: "1.0.0" }, { extensions: [events], versionNegotiation: { mode: { pin: "2026-07-28" } } });
await client.connect(new StreamableHTTPClientTransport(new URL(url), { authProvider: { token: async () => token } }));
console.log("events supported:", events.supported, "types:", (await events.list()).events.map((e) => `${e.name}[${e.delivery}]`).join(" "));

const got = [];
for (const name of ["run.failed", "batch.finished"]) {
  const sub = await events.subscribe({ name, arguments: { projectId } });
  (async () => { for await (const e of sub) got.push(e); })();
}
const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
const [env] = await call("list_environments", { projectId });
const sims = await call("list_simulations", { projectId });
const sim = sims.find((s) => s.name === "MCP smoke") ?? bail("run mcp smoke.mjs first");
const { batchId } = await call("run_simulations", { projectId, simulationIds: [sim.id], environmentId: env.id, repetitions: 2 });
for (let i = 0; i < 60 && !(got.some((e) => e.name === "batch.finished")); i++) await new Promise((r) => setTimeout(r, 1000));
console.log("received:", got.map((e) => `${e.name} ${JSON.stringify(e.data)}`).join("\n          "));
const ok = got.filter((e) => e.name === "run.failed").length === 2 && got.filter((e) => e.name === "batch.finished").some((e) => e.data.batchId === batchId);
console.log(ok ? "OK" : "MISSING EVENTS");
process.exit(ok ? 0 : 1);
function bail(m) { throw new Error(m); }
