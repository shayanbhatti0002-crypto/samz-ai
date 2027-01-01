"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { themeOf } from "@/lib/client/doc-theme";
import type { Pictures } from "@/lib/client/doc-theme";
import { parseBlocks, sheetsOf, slidesOf } from "@/lib/client/make-file";

const src = (p: { data: Uint8Array }) => {
  let s = "";
  for (let i = 0; i < p.data.length; i += 0x8000) s += String.fromCharCode(...p.data.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(s)}`;
};

function Pic({ pictures, prompt }: { pictures: Pictures; prompt?: string }) {
  const p = prompt ? pictures[prompt] : undefined;
  // eslint-disable-next-line @next/next/no-img-element
  return p ? <img src={src(p)} alt={prompt} /> : null;
}

/** A look at a file before saving it. Same words, colours and pictures; the saved file's page breaks may differ. */
export default function FileView({ name, ext, content, pictures, onClose }: { name: string; ext: string; content: string; pictures: Pictures; onClose: () => void }) {
  useEffect(() => {
    history.pushState({ samzFile: true }, "");
    const close = () => onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && history.back();
    window.addEventListener("popstate", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("popstate", close);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const th = themeOf(content);
  const sheet = /^(xlsx|xls|csv)$/.test(ext);
  const slides = /^pptx?$/.test(ext);
  const doc = /^(pdf|docx?|md)$/.test(ext);
  const paper = sheet || slides || doc;
  return createPortal(
    <div className="fileview" role="dialog" aria-modal="true" aria-label={name}>
      <div className="fileview-bar">
        <b>{name}</b>
        <button type="button" className="viewer-btn" onClick={() => history.back()} aria-label="Close">✕</button>
      </div>
      <div className="fileview-scroll" dir="auto">
        {!paper ? (
          <pre className="fileview-code">{content}</pre>
        ) : (
          <div className="fileview-page" style={{ background: `#${th.page}`, color: `#${th.text}`, ["--p" as string]: `#${th.primary}`, ["--h" as string]: `#${th.heading}`, ["--l" as string]: `#${th.line}`, ["--s" as string]: `#${th.soft}`, ["--on" as string]: `#${th.onPrimary}` }}>
            {sheet
              ? sheetsOf(content).map((rows, i) => <Table key={i} rows={rows} />)
              : slides
                ? slidesOf(content).map((s, i) => (
                    <section className="fileview-slide" key={i}>
                      <h2>{s.title}</h2>
                      <ul>{s.lines.map((l, j) => <li key={j}>{l}</li>)}</ul>
                      <Pic pictures={pictures} prompt={s.picture} />
                    </section>
                  ))
                : parseBlocks(content).map((b, i) => {
                    if (b.type === "heading") return b.level === 1 ? <h1 key={i}>{b.text}</h1> : <h2 key={i}>{b.text}</h2>;
                    if (b.type === "bullet") return <p key={i} className="fileview-bullet"><span>{b.mark}</span>{b.text}</p>;
                    if (b.type === "table") return <Table key={i} rows={b.rows} />;
                    if (b.type === "code") return <pre key={i}>{b.text}</pre>;
                    if (b.type === "image") return <Pic key={i} pictures={pictures} prompt={b.prompt} />;
                    return <p key={i}>{b.text}</p>;
                  })}
            {sheet && Object.keys(pictures).map((p) => <Pic key={p} pictures={pictures} prompt={p} />)}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Table({ rows }: { rows: string[][] }) {
  return (
    <div className="fileview-table">
      <table>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => (i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
