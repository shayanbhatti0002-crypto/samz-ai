"use client";

import { useEffect, useState } from "react";
import { clearLogs, getLogs, type ModelLog } from "@/lib/client/modelLog";

export function ModelDiagnostics() {
  const [logs, setLogs] = useState<ModelLog[]>([]);
  useEffect(() => setLogs(getLogs()), []);

  return (
    <div className="field">
      <span>Model Diagnostics</span>
      {logs.length === 0 ? (
        <small>No model errors or cancelled requests yet.</small>
      ) : (
        <>
          <div style={{ maxHeight: 280, overflowY: "auto" }}>
            {logs.map((l, i) => (
              <div key={`${l.time}-${i}`} style={{ padding: "8px 0", borderBottom: "1px solid rgba(128,128,128,.25)", wordBreak: "break-word" }}>
                <b>{l.title}</b>: {l.provider} ({l.model})
                <small style={{ display: "block" }}>{l.reason}</small>
                <small style={{ display: "block", opacity: 0.7 }}>
                  {new Date(l.time).toLocaleString()}
                  {l.code ? `, code ${l.code}` : ""}
                  {l.switchedTo ? `, switched to ${l.switchedTo}` : ""}
                </small>
              </div>
            ))}
          </div>
          <button className="btn" type="button" onClick={() => { clearLogs(); setLogs([]); }}>
            Clear history
          </button>
        </>
      )}
    </div>
  );
}
