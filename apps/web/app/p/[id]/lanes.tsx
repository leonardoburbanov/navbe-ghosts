"use client";

import { useEffect, useState } from "react";
import { call, post } from "../../api-client";
import { Ghost, moodFor } from "../../ghost";
import { finished, type Lane } from "./types";

/** One lane per run of the batch, refreshed every second until all finish. */
export function Lanes({ projectId, batchId, onOpen, onDone }: { projectId: string; batchId: string; onOpen: (runId: string) => void; onDone: () => void }) {
  const [lanes, setLanes] = useState<Lane[]>([]);
  const pending = lanes.length === 0 || lanes.some((l) => !finished(l.status));

  useEffect(() => {
    let live = true;
    const tick = () => call<Lane[]>(`/api/projects/${projectId}/batches/${batchId}`).then((l) => live && setLanes(l)).catch(() => {});
    tick();
    if (!pending) { onDone(); return; }
    const t = setInterval(tick, 1000);
    return () => { live = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, batchId, pending]);

  const count = (s: string) => lanes.filter((l) => l.status === s).length;
  return (
    <section>
      <div className="row">
        <h2>Lote</h2>
        <span className="badge passed">{count("passed")} pasaron</span>
        <span className="badge failed">{count("failed")} fallaron</span>
        {count("error") > 0 && <span className="badge error">{count("error")} con error</span>}
        {count("canceled") > 0 && <span className="badge">{count("canceled")} canceladas</span>}
        {pending && <button onClick={() => post(`/api/projects/${projectId}/batches/${batchId}/cancel`)}>Cancelar lote</button>}
      </div>
      <div className="lanes">
        {lanes.map((l) => (
          <button key={l.id} className="lane" onClick={() => onOpen(l.id)} title={l.error ?? l.customerId}>
            <Ghost mood={moodFor(l.status)} size={32} label={l.status} />
            <span className="lane-name">{l.simulationName}</span>
            <span className="pbar">{Array.from({ length: l.total }, (_, i) => <i key={i} className={l.turns.find((t) => t.idx === i)?.status} />)}</span>
            <span className={`badge ${l.status}`}>{l.status}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
