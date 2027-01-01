"use client";

import type { ChatMode } from "@/lib/ai/types";
import { IconChat, IconSoul } from "../Icons";

/** Normal <-> SoulTalk switch in the top bar. */
export function ModeToggle({ mode, onChange }: { mode: ChatMode; onChange: (m: ChatMode) => void }) {
  return (
    <div className="mode-toggle" role="radiogroup" aria-label="Conversation mode" data-mode={mode}>
      <span className="mode-thumb" aria-hidden />
      <button role="radio" aria-checked={mode === "normal"} className={mode === "normal" ? "on" : ""} onClick={() => onChange("normal")} title="Normal mode">
        <IconChat size={15} /> <span className="mode-label">Normal</span>
      </button>
      <button role="radio" aria-checked={mode === "soultalk"} className={mode === "soultalk" ? "on" : ""} onClick={() => onChange("soultalk")} title="SoulTalk: your AI companion">
        <IconSoul size={15} /> <span className="mode-label">SoulTalk</span>
      </button>
    </div>
  );
}
