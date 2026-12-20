"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { call, parseLines, post } from "../../api-client";

type Env = { id: string; name: string; variables: Record<string, string>; secretNames: string[]; isProduction: boolean };
type Sim = { id: string; name: string; turns: string[] };
type RunRow = { id: string; simulationName: string; environmentName: string; status: string };
type Turn = { idx: number; userText: string; status: string; reply: string | null; httpStatus: number | null; latencyMs: number | null; failures: string[]; error: string | null; request: string | null; response: string | null };
type RunFull = RunRow & { turns: string[]; customerId: string; error: string | null; done: Turn[] };
type TestResult = { status?: number; reply?: string; ms: number; request: string; response?: string; error?: string };

const form = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};
const DEFAULT_AGENT = { method: "POST", url: "{{env.AGENT_URL}}", replyPath: "reply", headers: { "Content-Type": "application/json", Authorization: "Bearer {{env.AGENT_TOKEN}}" }, body: { customer_id: "{{run.customer_id}}", message: "{{turn.text}}" } };

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const [envs, setEnvs] = useState<Env[]>([]);
  const [sims, setSims] = useState<Sim[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [agent, setAgent] = useState<Record<string, unknown>>(DEFAULT_AGENT);
  const [envId, setEnvId] = useState("");
  const [open, setOpen] = useState<RunFull | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [test, setTest] = useState<TestResult | null>(null);

  const guard = (task: () => Promise<unknown>) => {
    setError("");
    task().catch((e: Error) => setError(e.message));
  };

  const load = useCallback(async () => {
    const [e, s, r, a] = await Promise.all([
      call<Env[]>(`/api/projects/${id}/environments`),
      call<Sim[]>(`/api/projects/${id}/simulations`),
      call<RunRow[]>(`/api/projects/${id}/runs`),
      call<Record<string, unknown>>(`/api/projects/${id}/agent`),
    ]);
    setEnvs(e); setSims(s); setRuns(r);
    if (a.url) setAgent(a);
    setEnvId((cur) => cur || e[0]?.id || "");
  }, [id]);

  useEffect(() => { guard(load); }, [load]);

  // Live view: poll the open run every second until it finishes.
  const openId = open?.id;
  const running = open && (open.status === "queued" || open.status === "running");
  useEffect(() => {
    if (!openId || !running) return;
    const t = setInterval(() => {
      call<RunFull>(`/api/runs/${openId}`).then((r) => {
        setOpen(r);
        if (r.status !== "queued" && r.status !== "running") guard(load);
      }).catch(() => {});
    }, 1000);
    return () => clearInterval(t);
  }, [openId, running, load]);

  const seed = () => guard(async () => { await post(`/api/projects/${id}/seed-demo`); await load(); setNote("Demo creada: ambiente, agente y una simulación."); });

  const addEnv = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e); const el = e.currentTarget;
    guard(async () => {
      await post(`/api/projects/${id}/environments`, { name: f.name, variables: parseLines(f.variables ?? ""), secrets: parseLines(f.secrets ?? ""), isProduction: f.prod === "on" });
      el.reset(); await load();
    });
  };

  const field = (k: string) => (typeof agent[k] === "string" ? (agent[k] as string) : "");
  const agentPayload = (f: Record<string, string>) => {
    try { return { method: f.method, url: f.url, replyPath: f.replyPath, headers: JSON.parse(f.headers || "{}"), body: f.body ? JSON.parse(f.body) : null }; }
    catch { throw new Error("Headers y body deben ser JSON válido"); }
  };
  const saveAgent = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e);
    guard(async () => { setAgent(await post(`/api/projects/${id}/agent`, agentPayload(f), "PUT")); setNote("Agente guardado."); });
  };
  const testAgent = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(document.getElementById("agent-form") as HTMLFormElement)) as Record<string, string>;
    const t = form(e);
    guard(async () => { setTest(null); setTest(await post<TestResult>(`/api/projects/${id}/agent/test`, { agent: agentPayload(f), environmentId: envId, text: t.text })); });
  };

  const addSim = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e); const el = e.currentTarget;
    guard(async () => {
      await post(`/api/projects/${id}/simulations`, { name: f.name, turns: f.turns.split("\n").map((t) => t.trim()).filter(Boolean) });
      el.reset(); await load();
    });
  };

  const runSim = (sim: Sim) => guard(async () => {
    const env = envs.find((x) => x.id === envId);
    if (!env) throw new Error("Crea un ambiente primero");
    const confirmProduction = env.isProduction ? window.confirm(`"${env.name}" es un ambiente de producción. ¿Correr de todos modos?`) : false;
    if (env.isProduction && !confirmProduction) return;
    const r = await post<RunRow>(`/api/simulations/${sim.id}/runs`, { environmentId: envId, confirmProduction });
    setOpen(await call<RunFull>(`/api/runs/${r.id}`));
    await load();
  });

  return (
    <main className="wide">
      <div className="row"><Link href="/">← Proyectos</Link></div>
      <h1>Proyecto</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {note && <p className="ok" role="status">{note}</p>}

      {!envs.length && !sims.length && (
        <section>
          <h2>Empieza con la demo</h2>
          <p>Crea un ambiente, un agente de ventas de prueba y una simulación de 3 turnos, listos para correr.</p>
          <button className="primary" onClick={seed}>Crear demo</button>
        </section>
      )}

      <section>
        <h2>Ambientes</h2>
        <ul>{envs.map((e) => (
          <li key={e.id}><b>{e.name}</b> {e.isProduction && <span className="badge failed">producción</span>}
            <div className="mono">{Object.keys(e.variables).join(", ") || "sin variables"} · secretos: {e.secretNames.join(", ") || "ninguno"}</div></li>
        ))}</ul>
        <form onSubmit={addEnv} className="grid2">
          <label>Nombre<input name="name" required maxLength={40} placeholder="staging" /></label>
          <label className="check"><input name="prod" type="checkbox" /> Es producción (pide confirmar al correr)</label>
          <label>Variables (una por línea)<textarea name="variables" rows={3} placeholder="AGENT_URL=https://mi-agente.com/chat" /></label>
          <label>Secretos (se guardan cifrados, no se vuelven a mostrar)<textarea name="secrets" rows={3} placeholder="AGENT_TOKEN=..." /></label>
          <button>Guardar ambiente</button>
        </form>
      </section>

      <section>
        <h2>Agente</h2>
        <p>Usa <code>{"{{env.X}}"}</code>, <code>{"{{run.customer_id}}"}</code> y <code>{"{{turn.text}}"}</code>.</p>
        <form id="agent-form" onSubmit={saveAgent} key={JSON.stringify(agent)}>
          <div className="row">
            <select name="method" defaultValue={field("method") || "POST"} aria-label="Método">{["POST", "GET", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select>
            <input name="url" required defaultValue={field("url")} placeholder="https://..." aria-label="URL" />
          </div>
          <label style={{ flex: 1 }}>Headers (JSON)<textarea name="headers" rows={4} defaultValue={JSON.stringify(agent.headers ?? {}, null, 2)} /></label>
          <label style={{ flex: 1 }}>Body (JSON)<textarea name="body" rows={4} defaultValue={agent.body ? JSON.stringify(agent.body, null, 2) : ""} /></label>
          <label>Ruta de la respuesta en el JSON<input name="replyPath" defaultValue={field("replyPath")} placeholder="reply" /></label>
          <button className="primary">Guardar agente</button>
        </form>
        <form onSubmit={testAgent} className="row">
          <select value={envId} onChange={(e) => setEnvId(e.target.value)} aria-label="Ambiente">{envs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
          <input name="text" placeholder="Mensaje de prueba" defaultValue="Hola" />
          <button>Probar petición</button>
        </form>
        {test && (
          <div style={{ display: "grid", gap: 8 }}>
            <p className={test.error || !test.status || test.status >= 300 ? "error" : "ok"}>{test.error ?? `HTTP ${test.status} · ${test.ms} ms`}</p>
            {test.reply && <div className="msg agent" style={{ justifySelf: "start" }}><div className="bubble">{test.reply}</div></div>}
            <details><summary>Petición enviada (secretos ocultos)</summary><pre>{test.request}</pre></details>
            {test.response && <details><summary>Respuesta</summary><pre>{test.response}</pre></details>}
          </div>
        )}
      </section>

      <section>
        <h2>Simulaciones</h2>
        <div className="row"><span>Correr en</span>
          <select value={envId} onChange={(e) => setEnvId(e.target.value)} aria-label="Ambiente para correr">{envs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div>
        <ul>{sims.map((s) => (
          <li key={s.id} className="row"><b>{s.name}</b><span className="mono">{s.turns.length} turnos</span><button onClick={() => runSim(s)}>Correr</button></li>
        ))}</ul>
        <form onSubmit={addSim}>
          <input name="name" required maxLength={80} placeholder="Nombre de la simulación" aria-label="Nombre" />
          <label style={{ flex: 1, minWidth: "100%" }}>Turnos del cliente (uno por línea)<textarea name="turns" required rows={4} placeholder={"Hola, busco un auto\nCuánto cuesta?"} /></label>
          <button>Crear simulación</button>
        </form>
      </section>

      <section className="runs">
        <h2>Corridas</h2>
        {!runs.length && <p>Aún no hay corridas.</p>}
        {runs.map((r) => (
          <button key={r.id} onClick={() => guard(async () => setOpen(await call<RunFull>(`/api/runs/${r.id}`)))} aria-pressed={open?.id === r.id}>
            <span>{r.simulationName} · {r.environmentName}</span><span className={`badge ${r.status}`}>{r.status}</span>
          </button>
        ))}
      </section>

      {open && <Chat run={open} />}
    </main>
  );
}

function Chat({ run }: { run: RunFull }) {
  return (
    <section>
      <div className="row"><h2>{run.simulationName}</h2><span className={`badge ${run.status}`}>{run.status}</span><span className="mono">cliente {run.customerId}</span></div>
      <div className="pbar" aria-label="Progreso">{run.turns.map((_, i) => <i key={i} className={run.done.find((t) => t.idx === i)?.status} />)}</div>
      {run.error && <p className="error">{run.error}</p>}
      <div className="chat" aria-live="polite">
        {run.turns.map((text, i) => {
          const t = run.done.find((x) => x.idx === i);
          return (
            <div key={i} style={{ display: "grid", gap: 10 }}>
              <div className="msg ghost"><div className="bubble">{text}</div></div>
              {t && (
                <div className="msg agent">
                  {t.reply ? <div className="bubble">{t.reply}</div> : t.status === "sending" || t.status === "sent" ? <div className="bubble">…</div> : null}
                  <div className="meta">
                    <span className={`badge ${t.status}`}>{t.status}</span>
                    {t.httpStatus && <span className="badge">HTTP {t.httpStatus}</span>}
                    {t.latencyMs != null && <span className="badge">{t.latencyMs} ms</span>}
                    {t.failures.map((f) => <span key={f} className="badge failed">{f}</span>)}
                    {t.error && <span className="badge error">{t.error}</span>}
                  </div>
                  {t.request && <details><summary className="meta">Detalle</summary><pre>{t.request}</pre>{t.response && <pre>{t.response}</pre>}</details>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
