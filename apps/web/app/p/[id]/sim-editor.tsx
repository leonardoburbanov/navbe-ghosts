"use client";

import { Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useState } from "react";
import type { Check, TurnSpec } from "./types";

export type Draft = { id?: string; name: string; turns: TurnSpec[] };

type TurnData = { index: number; text: string; checks: number; selected: boolean };
function TurnNode({ data }: NodeProps<Node<TurnData>>) {
  return (
    <div className={`turn-node${data.selected ? " sel" : ""}`}>
      <Handle type="target" position={Position.Top} />
      <b>Turno {data.index + 1}</b>
      <span>{data.text.slice(0, 70) || "(vacío)"}</span>
      {data.checks > 0 && <i className="badge ok">{data.checks} verif.</i>}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const nodeTypes = { turn: TurnNode } as never; // ponytail: React Flow generics fight custom node data types

const CHECK_LABEL: Record<Check["type"], string> = {
  contains: "La respuesta contiene", not_contains: "La respuesta no contiene", field_exists: "El campo existe",
  field_equals: "El campo es igual a", list_contains: "La lista incluye",
};

/** Turns are saved as an ordered list; the graph is just a view of it (branches come later). */
export function SimEditor({ draft, onChange, onSave, onDelete, onClose }: {
  draft: Draft; onChange: (d: Draft) => void; onSave: () => void; onDelete?: () => void; onClose: () => void;
}) {
  const [sel, setSel] = useState(0);
  const i = Math.min(sel, draft.turns.length - 1);
  const turn = draft.turns[i];

  const nodes = useMemo<Node<TurnData>[]>(() => draft.turns.map((t, k) => ({
    id: String(k), type: "turn", position: { x: 0, y: k * 110 },
    data: { index: k, text: t.text, checks: t.checks.length, selected: k === i },
  })), [draft.turns, i]);
  const edges = useMemo(() => draft.turns.slice(1).map((_, k) => ({ id: `e${k}`, source: String(k), target: String(k + 1), animated: true })), [draft.turns]);

  const setTurn = (k: number, t: TurnSpec) => onChange({ ...draft, turns: draft.turns.map((x, j) => (j === k ? t : x)) });
  const move = (to: number) => {
    if (to < 0 || to >= draft.turns.length) return;
    const turns = [...draft.turns];
    [turns[i], turns[to]] = [turns[to]!, turns[i]!];
    onChange({ ...draft, turns });
    setSel(to);
  };
  const setCheck = (k: number, c: Check) => setTurn(i, { ...turn!, checks: turn!.checks.map((x, j) => (j === k ? c : x)) });

  return (
    <div className="editor">
      <div className="row">
        <input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} placeholder="Nombre de la simulación" aria-label="Nombre" maxLength={80} />
        <button className="primary" onClick={onSave}>Guardar</button>
        {onDelete && <button onClick={() => window.confirm("¿Eliminar esta simulación?") && onDelete()}>Eliminar</button>}
        <button onClick={onClose}>Cerrar</button>
      </div>
      <div className="editor-body">
        <div className="flow" aria-label="Flujo de turnos">
          <ReactFlow className="dark" nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ maxZoom: 1, padding: 0.3 }}
            nodesDraggable={false} nodesConnectable={false} onNodeClick={(_, n) => setSel(Number(n.id))} proOptions={{ hideAttribution: true }}>
            <Background color="#1f2229" /><Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <div className="inspector">
          {turn && (
            <>
              <h3>Turno {i + 1}</h3>
              <label>Mensaje del cliente<textarea rows={3} value={turn.text} onChange={(e) => setTurn(i, { ...turn, text: e.target.value })} /></label>
              <div className="row">
                <button onClick={() => move(i - 1)} disabled={i === 0}>↑ Subir</button>
                <button onClick={() => move(i + 1)} disabled={i === draft.turns.length - 1}>↓ Bajar</button>
                <button disabled={draft.turns.length === 1} onClick={() => { onChange({ ...draft, turns: draft.turns.filter((_, k) => k !== i) }); setSel(Math.max(0, i - 1)); }}>Quitar turno</button>
              </div>
              <h3>Verificaciones</h3>
              <p className="mono">Siempre se revisa: HTTP 2xx y respuesta no vacía.</p>
              {turn.checks.map((c, k) => (
                <div key={k} className="check-row">
                  <select value={c.type} onChange={(e) => setCheck(k, { ...c, type: e.target.value as Check["type"] })} aria-label="Tipo">
                    {Object.entries(CHECK_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {c.type !== "contains" && c.type !== "not_contains" && <input value={c.path ?? ""} onChange={(e) => setCheck(k, { ...c, path: e.target.value })} placeholder="ruta: flag o tool_executions[*].tool" aria-label="Ruta" />}
                  {c.type !== "field_exists" && <input value={c.value ?? ""} onChange={(e) => setCheck(k, { ...c, value: e.target.value })} placeholder="valor" aria-label="Valor" />}
                  <button aria-label="Quitar verificación" onClick={() => setTurn(i, { ...turn, checks: turn.checks.filter((_, j) => j !== k) })}>✕</button>
                </div>
              ))}
              <button onClick={() => setTurn(i, { ...turn, checks: [...turn.checks, { type: "contains", value: "" }] })}>+ Verificación</button>
            </>
          )}
          <button onClick={() => { onChange({ ...draft, turns: [...draft.turns, { text: "", checks: [] }] }); setSel(draft.turns.length); }}>+ Añadir turno</button>
        </div>
      </div>
    </div>
  );
}
