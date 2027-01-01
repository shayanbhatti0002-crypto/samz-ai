"use client";

import { useEffect, useRef, useState } from "react";
import type { ProviderStatus } from "@/lib/ai/provider-manager";
import type { ProviderId, RoutingSettings } from "@/lib/ai/types";

const MODEL_ID = /^[\w./:@+\-]{1,200}$/;
const MAX_SHOWN = 60;

export function ModelSelector({
  providers,
  loading,
  routing,
  onChange,
  onRefresh,
}: {
  providers: ProviderStatus[];
  loading: boolean;
  routing: RoutingSettings;
  onChange: (r: RoutingSettings) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [custom, setCustom] = useState<Partial<Record<ProviderId, string>>>({});
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const manual = routing.mode === "manual" && !!routing.provider;
  const activeProvider = providers.find((p) => p.id === routing.provider);
  const label = !manual ? "Auto" : routing.model || activeProvider?.defaultModel || activeProvider?.label || "Model";
  const q = query.trim().toLowerCase();

  const choose = (provider: ProviderId, model?: string) => {
    onChange({ ...routing, mode: "manual", provider, model, fallback: routing.fallback !== false });
    setOpen(false);
  };

  return (
    <div className="model-selector" ref={root}>
      <button className="model-btn glass-soft" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}>
        <span className={`orb ${manual ? "manual" : ""}`} />
        <span className="model-label">{label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>

      {open && (
        <>
          <div className="sheet-scrim" onClick={() => setOpen(false)} />
          <div className="model-pop glass" role="dialog" aria-label="Choose model">
            <div className="seg">
              <button className={!manual ? "on" : ""} onClick={() => { onChange({ ...routing, mode: "auto" }); }}>
                Auto
              </button>
              <button
                className={manual ? "on" : ""}
                onClick={() => {
                  const first = providers.find((p) => p.configured);
                  if (first && !manual) onChange({ ...routing, mode: "manual", provider: first.id, model: undefined, fallback: routing.fallback !== false });
                }}
              >
                Manual
              </button>
            </div>

            {!manual ? (
              <p className="pop-note">
                Auto mode uses the best available provider in your priority order and switches automatically if one is unavailable.
              </p>
            ) : (
              <label className="toggle-row">
                <input type="checkbox" checked={routing.fallback !== false} onChange={(e) => onChange({ ...routing, fallback: e.target.checked })} />
                <span>
                  Allow automatic fallback
                  <small>
                    {routing.fallback !== false
                      ? "If this provider is unavailable, another one answers instead."
                      : "Fallback is off: only the selected provider is used. If it is unavailable you'll be asked to retry."}
                  </small>
                </span>
              </label>
            )}

            <input className="pop-search" placeholder="Search models..." value={query} onChange={(e) => setQuery(e.target.value)} />

            <div className="pop-scroll">
              {providers.map((p) => {
                const list = p.models.filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
                return (
                  <section key={p.id} className="prov">
                    <header>
                      <span className={`dot ${p.health}`} title={p.health === "unconfigured" ? "No API key configured on the server" : p.health === "degraded" ? "Recently unavailable" : "Ready"} />
                      <strong>{p.label.toUpperCase()}</strong>
                      <span className="prov-state">{p.health === "unconfigured" ? "Not configured" : p.health === "degraded" ? "Recovering" : "Ready"}</span>
                    </header>
                    {p.configured && (
                      <>
                        <button
                          className={`model-row ${manual && routing.provider === p.id && !routing.model ? "sel" : ""}`}
                          onClick={() => choose(p.id)}
                        >
                          <span>Default model</span>
                          <code>{p.defaultModel}</code>
                        </button>
                        {list.slice(0, MAX_SHOWN).map((m) => (
                          <button key={m.id} className={`model-row ${manual && routing.provider === p.id && routing.model === m.id ? "sel" : ""}`} onClick={() => choose(p.id, m.id)}>
                            <span>
                              {m.name}
                              {m.free && <em className="free">free</em>}
                            </span>
                            <code>{m.id}</code>
                          </button>
                        ))}
                        {list.length > MAX_SHOWN && <div className="more">+{list.length - MAX_SHOWN} more — refine your search</div>}
                        {p.models.length === 0 && !loading && <div className="more">Model list unavailable. You can still enter a model ID below.</div>}
                        <form
                          className="custom"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const v = (custom[p.id] ?? "").trim();
                            if (MODEL_ID.test(v)) choose(p.id, v);
                          }}
                        >
                          <input placeholder="Custom model ID" value={custom[p.id] ?? ""} onChange={(e) => setCustom((c) => ({ ...c, [p.id]: e.target.value }))} />
                          <button className="btn ghost" disabled={!MODEL_ID.test((custom[p.id] ?? "").trim())}>
                            Use
                          </button>
                        </form>
                      </>
                    )}
                  </section>
                );
              })}
              {loading && <div className="more">Loading models...</div>}
            </div>
            <button className="btn ghost wide" onClick={onRefresh}>
              Refresh model lists
            </button>
          </div>
        </>
      )}
    </div>
  );
}
