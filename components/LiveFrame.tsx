"use client";

import { useRef, useState } from "react";
import { livePage } from "@/lib/client/live-page";

/**
 * Runs a page or game inside the chat. The frame is sandboxed without "allow-same-origin",
 * so code running in it cannot reach the app, its saved chats or its cookies.
 */
export default function LiveFrame({ code, title }: { code: string; title: string }) {
  const [round, setRound] = useState(0);
  const [big, setBig] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div className={`live${big ? " live-big" : ""}`}>
      <div className="live-bar">
        <span>● Live</span>
        <button type="button" className="icon-btn small" onClick={() => setRound((r) => r + 1)}>↻ Restart</button>
        <button type="button" className="icon-btn small" onClick={() => setBig((b) => !b)}>{big ? "✕ Close" : "⛶ Full screen"}</button>
      </div>
      <iframe key={round} ref={frame} title={title} srcDoc={livePage(code)} sandbox="allow-scripts allow-modals allow-pointer-lock" allow="fullscreen" onLoad={() => frame.current?.focus()} />
    </div>
  );
}
