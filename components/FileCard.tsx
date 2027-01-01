"use client";

import { useCallback, useContext, useState } from "react";
import FileView from "./FileView";
import LiveFrame from "./LiveFrame";
import type { Pictures } from "@/lib/client/doc-theme";
import { isRunnable } from "@/lib/client/live-page";
import { ChatPictures } from "@/lib/client/chat-pictures";
import { makePictures } from "@/lib/client/doc-pictures";
import { extension, safeName, saveFile } from "@/lib/client/make-file";

const KINDS: Record<string, [string, string]> = { pdf: ["PDF document", "#ef4461"], docx: ["Word document", "#3b7bff"], doc: ["Word document", "#3b7bff"], xlsx: ["Excel sheet", "#1fbf7a"], xls: ["Excel sheet", "#1fbf7a"], csv: ["CSV sheet", "#1fbf7a"], pptx: ["PowerPoint slides", "#ff8a3d"], ppt: ["PowerPoint slides", "#ff8a3d"] };

/** A file SAMZ made, shown like any attached file: tap it to open or save it. */
export function FileCard({ name, content, ready }: { name: string; content: string; ready: boolean }) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const inChat = useContext(ChatPictures);
  const file = safeName(name);
  const ext = extension(file);
  const [label, color] = KINDS[ext] ?? [`${ext.toUpperCase()} file`, "#8b7bff"];
  const runs = isRunnable(ext, content);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState<Pictures | null>(null);
  const closeView = useCallback(() => setView(null), []);
  const look = async () => {
    if (runs) return setRunning((r) => !r);
    try {
      setFailed(false);
      setBusy("Opening…");
      setView((await makePictures(content, (done, total) => total && setBusy(`Adding pictures ${done}/${total}…`), inChat())).pictures);
    } catch {
      setFailed(true);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="file-wrap">
    <button
      type="button"
      className="file-card"
      style={{ ["--file" as string]: color }}
      disabled={!ready || !!busy}
      onClick={async () => {
        try {
          setFailed(false);
          setNote("");
          setBusy("Designing file…");
          const { pictures, missing, web } = await makePictures(content, (done, total) => total && setBusy(`Adding pictures ${done}/${total}…`), inChat());
          await saveFile(file, content, pictures);
          if (missing) setNote(`${label} saved without ${missing} picture(s). Tap to try again.`);
          else if (web) setNote(`${label} · 📷 ${web} web photo(s)`);
        } catch {
          setFailed(true);
        } finally {
          setBusy("");
        }
      }}
    >
      <span className="file-badge" aria-hidden>{ext.slice(0, 4).toUpperCase()}</span>
      <span className="file-info">
        <b>{file}</b>
        <small>{failed ? "Could not create this file" : busy || note || (ready ? label : "Preparing file…")}</small>
      </span>
    </button>
    <button type="button" className="file-view-btn" disabled={!ready || !!busy} onClick={look}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={runs ? (running ? "M7 7h10v10H7z" : "M8 5l11 7-11 7z") : "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"} />
      </svg>
      <span>{runs ? (running ? "Stop" : "Play live view") : "View file"}</span>
    </button>
    {running && ready && <LiveFrame code={content} title={file} />}
    {view && <FileView name={file} ext={ext} content={content} pictures={view} onClose={closeView} />}
    </div>
  );
}
