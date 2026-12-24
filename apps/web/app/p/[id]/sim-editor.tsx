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
      <b>Turn {data.index + 1}</b>
      <span>{data.text.slice(0, 70) || "(empty)"}</span>
      {data.checks > 0 && <i className="badge ok">{data.checks} checks</i>}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const nodeTypes = { turn: TurnNode } as never; // ponytail: React Flow generics fight custom node data types

const CHECK_LABEL: Record<Check["type"], string> = {
  contains: "Reply contains", not_contains: "Reply does not contain", field_exists: "Field exists",
  field_equals: "Field equals", list_contains: "List includes",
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
        <input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} placeholder="Simulation name" aria-label="Name" maxLength={80} />
        <button className="primary" onClick={onSave}>Save</button>
        {onDelete && <button onClick={() => window.confirm("Delete this simulation?") && onDelete()}>Delete</button>}
        <button onClick={onClose}>Close</button>
      </div>
      <div className="editor-body">
        <div className="flow" aria-label="Turn flow">
          <ReactFlow className="dark" nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ maxZoom: 1, padding: 0.3 }}
            nodesDraggable={false} nodesConnectable={false} onNodeClick={(_, n) => setSel(Number(n.id))} proOptions={{ hideAttribution: true }}>
            <Background color="#1f2229" /><Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <div className="inspector">
          {turn && (
            <>
              <h3>Turn {i + 1}</h3>
              <label>Customer message<textarea rows={3} value={turn.text} onChange={(e) => setTurn(i, { ...turn, text: e.target.value })} /></label>
              <div className="row">
                <button onClick={() => move(i - 1)} disabled={i === 0}>↑ Up</button>
                <button onClick={() => move(i + 1)} disabled={i === draft.turns.length - 1}>↓ Down</button>
                <button disabled={draft.turns.length === 1} onClick={() => { onChange({ ...draft, turns: draft.turns.filter((_, k) => k !== i) }); setSel(Math.max(0, i - 1)); }}>Remove turn</button>
              </div>
              <h3>Checks</h3>
              <p className="mono">Always checked: HTTP 2xx and a non-empty reply.</p>
              {turn.checks.map((c, k) => (
                <div key={k} className="check-row">
                  <select value={c.type} onChange={(e) => setCheck(k, { ...c, type: e.target.value as Check["type"] })} aria-label="Type">
                    {Object.entries(CHECK_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {c.type !== "contains" && c.type !== "not_contains" && <input value={c.path ?? ""} onChange={(e) => setCheck(k, { ...c, path: e.target.value })} placeholder="path: flag or tool_executions[*].tool" aria-label="Path" />}
                  {c.type !== "field_exists" && <input value={c.value ?? ""} onChange={(e) => setCheck(k, { ...c, value: e.target.value })} placeholder="value" aria-label="Value" />}
                  <button aria-label="Remove check" onClick={() => setTurn(i, { ...turn, checks: turn.checks.filter((_, j) => j !== k) })}>✕</button>
                </div>
              ))}
              <button onClick={() => setTurn(i, { ...turn, checks: [...turn.checks, { type: "contains", value: "" }] })}>+ Check</button>
            </>
          )}
          <button onClick={() => { onChange({ ...draft, turns: [...draft.turns, { text: "", checks: [] }] }); setSel(draft.turns.length); }}>+ Add turn</button>
        </div>
      </div>
    </div>
  );
}
