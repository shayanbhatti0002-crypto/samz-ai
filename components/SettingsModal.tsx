"use client";

import { useCallback, useEffect, useState } from "react";
import { ModelDiagnostics } from "./ModelDiagnostics";
import type { Settings } from "@/lib/client/store";
import { THEMES } from "@/lib/client/themes";
import { SHOW_PROVIDER_INFO } from "@/lib/ai/public";
import type { ProviderId } from "@/lib/ai/types";

const LABEL: Record<ProviderId, string> = { horde: "AI Horde", gemini: "Google Gemini", openrouter: "OpenRouter", groq: "Groq" };

/** One tap: runs the server's picture test and says in plain words which service worked or why Cloudflare did not (no secrets shown). */
function PictureTest() {
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const run = async () => {
    setBusy(true);
    setLines(["Testing... this takes up to a minute."]);
    try {
      const [v, d] = await Promise.all([
        fetch("/api/version", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
        fetch("/api/image/diag", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      ]);
      const out: string[] = [];
      if (v) out.push(`Build: ${v.version}`, `Picture services the server can see: ${v.pictureServices?.length ? v.pictureServices.join(", ") : "none"}`);
      if (!d) out.push("The test page did not answer.");
      else {
        out.push(d.ok ? `WORKING: a picture was made by ${d.usedSource}` : "NOT WORKING: no AI service made a picture.");
        if (d.problem) out.push(d.problem);
        for (const h of d.hints ?? []) out.push(`Fix: ${h}`);
        for (const e of d.errors ?? []) out.push(`Detail: ${e}`);
        if (d.present) out.push(`Keys seen: ${Object.entries(d.present).map(([k, x]) => `${k}=${x ? "yes" : "no"}`).join(", ")}`);
      }
      setLines(out);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field">
      <span>Picture test</span>
      <button className="btn" onClick={run} disabled={busy}>
        {busy ? "Testing..." : "Test picture service"}
      </button>
      {lines.length > 0 && (
        <small style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", display: "block", marginTop: 8 }}>{lines.join("\n")}</small>
      )}
    </div>
  );
}

type MicState = "granted" | "denied" | "prompt" | "unknown" | "unsupported";

/** Microphone access: shows the current state and lets the person grant it from here. */
function MicAccess() {
  const [state, setState] = useState<MicState>("unknown");
  const [note, setNote] = useState("");
  const refresh = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return setState("unsupported");
    const perms = (navigator as any).permissions;
    if (!perms?.query) return setState("unknown");
    perms
      .query({ name: "microphone" })
      .then((r: any) => {
        setState(r.state as MicState);
        r.onchange = () => setState(r.state as MicState);
      })
      .catch(() => setState("unknown"));
  }, []);
  useEffect(refresh, [refresh]);

  const allow = async () => {
    setNote("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setState("granted");
      setNote("Microphone is on. You can talk to SAMZ now.");
    } catch {
      setState("denied");
      setNote("Still blocked. Allow Microphone in the site permissions (lock icon next to the address), then tap Reload page.");
    }
  };

  const label = state === "granted" ? "Allowed" : state === "denied" ? "Blocked" : state === "unsupported" ? "Not supported" : "Not asked yet";
  return (
    <div className="field">
      <span>
        Microphone <b>{label}</b>
      </span>
      {state !== "unsupported" && state !== "granted" && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn" type="button" onClick={allow}>
            {state === "denied" ? "Check again" : "Allow microphone"}
          </button>
          {state === "denied" && (
            <button className="btn" type="button" onClick={() => location.reload()}>
              Reload page
            </button>
          )}
        </div>
      )}
      {state === "denied" && (
        <small>
          Your browser remembers &ldquo;Block&rdquo; and will not show the permission pop-up again; a website cannot override that. Fix it once: tap the lock / settings icon left of the address &rarr; Permissions &rarr; Microphone &rarr; Allow. Then tap &ldquo;Reload page&rdquo; here.
        </small>
      )}
      {note && <small>{note}</small>}
      <small>Needed for voice typing in chat and for talking to SAMZ in SoulTalk.</small>
    </div>
  );
}

export function SettingsModal({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  const priority = (settings.routing.priority ?? ["groq", "openrouter", "horde"]) as ProviderId[];
  const move = (i: number, d: -1 | 1) => {
    const next = [...priority];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange({ ...settings, routing: { ...settings.routing, priority: next } });
  };

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal glass" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Settings</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings">✕</button>
        </header>

        <div className="modal-body">
          <div className="field">
            <span>Theme</span>
            <div className="theme-grid">
              {THEMES.map((t) => (
                <button key={t.id} type="button" className={`theme-card ${settings.skin === t.id ? "on" : ""}`} aria-pressed={settings.skin === t.id} onClick={() => onChange({ ...settings, skin: t.id, theme: t.mode })}>
                  <i className={`theme-swatch skin-${t.id}`} aria-hidden />
                  <b>{t.name}</b>
                </button>
              ))}
            </div>
          </div>

          <MicAccess />

          <label className="field">
            <span>System prompt</span>
            <textarea
              rows={4}
              maxLength={8000}
              placeholder="Optional. Tell SAMZ AI how to behave (applied to every provider)."
              value={settings.systemPrompt}
              onChange={(e) => onChange({ ...settings, systemPrompt: e.target.value })}
            />
          </label>

          <label className="field">
            <span>
              Temperature <b>{settings.temperature.toFixed(1)}</b>
            </span>
            <input type="range" min={0} max={2} step={0.1} value={settings.temperature} onChange={(e) => onChange({ ...settings, temperature: Number(e.target.value) })} />
            <small>Lower = focused, higher = creative.</small>
          </label>

          <label className="field">
            <span>Max output tokens</span>
            <input
              type="number"
              min={16}
              max={32768}
              value={settings.maxTokens}
              onChange={(e) => onChange({ ...settings, maxTokens: Math.max(16, Math.min(32768, Math.floor(Number(e.target.value) || 4096))) })}
            />
            <small>Each provider caps this at its own limit.</small>
          </label>

          {SHOW_PROVIDER_INFO && (
          <div className="field">
            <span>Provider priority (Auto mode)</span>
            <ol className="prio">
              {priority.map((p, i) => (
                <li key={p}>
                  <span>
                    {i + 1}. {LABEL[p]}
                  </span>
                  <span>
                    <button className="icon-btn small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                    <button className="icon-btn small" disabled={i === priority.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          )}

          <PictureTest />

          <ModelDiagnostics />

          <div className="field">
            <span>Keyboard shortcuts</span>
            <ul className="keys">
              <li><kbd>Enter</kbd> send · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line</li>
              <li><kbd>Ctrl/⌘</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> new chat</li>
              <li><kbd>Ctrl/⌘</kbd>+<kbd>K</kbd> search chats</li>
              <li><kbd>Ctrl/⌘</kbd>+<kbd>,</kbd> settings</li>
              <li><kbd>Esc</kbd> stop generating / close</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
