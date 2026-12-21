"use client";

import { useCallback, useEffect, useState } from "react";
import { call, post } from "../../api-client";
import type { Env, Schedule, Sim } from "./types";

const PRESETS = [["0 * * * *", "Cada hora"], ["0 9 * * *", "Todos los días 9:00"], ["0 9 * * 1-5", "Lunes a viernes 9:00"], ["0 3 * * 0", "Domingos 3:00"]] as const;

/** Recurring batches. They use the simulations ticked above, the environment and the repetitions chosen there. */
export function Schedules({ projectId, envs, sims, picked, envId, reps, onBatch }: {
  projectId: string; envs: Env[]; sims: Sim[]; picked: string[]; envId: string; reps: number; onBatch: (batchId: string) => void;
}) {
  const [list, setList] = useState<Schedule[]>([]);
  const [form, setForm] = useState({ name: "", cron: PRESETS[1][0] as string, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
  const [error, setError] = useState("");
  const base = `/api/projects/${projectId}/schedules`;
  const load = useCallback(() => call<Schedule[]>(base).then(setList).catch((e: Error) => setError(e.message)), [base]);
  useEffect(() => { void load(); }, [load]);

  const act = (task: () => Promise<unknown>) => {
    setError("");
    task().then(load).catch((e: Error) => setError(e.message));
  };
  const ids = picked.length ? picked : sims.slice(0, 1).map((s) => s.id);
  const env = envs.find((e) => e.id === envId);
  const create = () => act(async () => {
    const confirmProduction = env?.isProduction ? window.confirm(`"${env.name}" es un ambiente de producción. ¿Programar corridas allí?`) : false;
    if (env?.isProduction && !confirmProduction) return;
    await post(base, { ...form, simulationIds: ids, environmentId: envId, repetitions: reps, confirmProduction });
    setForm((f) => ({ ...f, name: "" }));
  });
  const simNames = (s: Schedule) => s.simulationIds.map((i) => sims.find((x) => x.id === i)?.name ?? "?").join(", ");

  return (
    <section>
      <h2>Programaciones</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!list.length && <p>Aún no hay programaciones. Marca simulaciones arriba, elige ambiente y repeticiones, y prográmalas aquí.</p>}
      <ul className="sims">{list.map((s) => (
        <li key={s.id}>
          <span><strong>{s.name}</strong> <code>{s.cron}</code> <span className="mono">{s.timezone}</span><br />
            <span className="mono">{simNames(s)} × {s.repetitions} · {envs.find((e) => e.id === s.environmentId)?.name ?? "?"}
              {s.lastRunAt ? ` · última: ${new Date(s.lastRunAt).toLocaleString()}` : " · aún no corre"}</span>
            {s.lastError && <span className="error"> · {s.lastError}</span>}</span>
          <button onClick={() => act(() => post(base, { ...s, enabled: !s.enabled }))}>{s.enabled ? "Pausar" : "Reanudar"}</button>
          <button onClick={() => act(async () => onBatch((await post<{ batchId: string }>(`${base}/${s.id}/run`, {})).batchId))}>Correr ahora</button>
          <button onClick={() => window.confirm(`¿Borrar "${s.name}"?`) && act(() => call(`${base}/${s.id}`, { method: "DELETE" }))}>Borrar</button>
        </li>
      ))}</ul>
      <div className="row">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nombre (p. ej. Noche)" aria-label="Nombre de la programación" />
        <select value={PRESETS.some(([c]) => c === form.cron) ? form.cron : ""} onChange={(e) => e.target.value && setForm({ ...form, cron: e.target.value })} aria-label="Frecuencia">
          {PRESETS.map(([c, l]) => <option key={c} value={c}>{l}</option>)}<option value="">Personalizada</option>
        </select>
        <input value={form.cron} onChange={(e) => setForm({ ...form, cron: e.target.value })} aria-label="Expresión cron" style={{ maxWidth: 140 }} />
        <input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} aria-label="Zona horaria" style={{ maxWidth: 190 }} />
        <button className="primary" disabled={!form.name || !ids.length || !envId} onClick={create}>Programar ({ids.length} sim. × {reps})</button>
      </div>
      <p className="mono">Cron de 5 campos en tu zona horaria, mínimo cada 15 minutos. Se ejecuta con tu usuario. Solo dispara en Vercel; en local usa "Correr ahora".</p>
    </section>
  );
}
