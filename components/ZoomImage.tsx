"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A picture in the chat that opens full screen when tapped. There, a second tap shows it at its real size
 * (scroll to look around); the close button, a tap outside, Escape or the phone's Back button closes it.
 */
export default function ZoomImage({ src, alt, className, name, save }: { src: string; alt: string; className?: string; name: string; save?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [actual, setActual] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActual(false);
    history.pushState({ samzPicture: true }, "");
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && history.back();
    window.addEventListener("popstate", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("popstate", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <>
      <button type="button" className="zoom-open" onClick={() => setOpen(true)} aria-label={`Open full size: ${alt}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          className={className}
          loading="lazy"
          // the frame takes the picture's shape, so there is no empty space around it
          onLoad={(e) => e.currentTarget.closest("figure")?.style.setProperty("--r", String(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight))}
        />
      </button>
      {open &&
        createPortal(
          <div className={`viewer${actual ? " actual" : ""}`} role="dialog" aria-modal="true" aria-label={alt} onClick={() => history.back()}>
            <div className="viewer-bar" onClick={(e) => e.stopPropagation()}>
              {save ?? <a className="viewer-btn" href={src} download={name}>Download</a>}
              <button type="button" className="viewer-btn" onClick={() => history.back()} aria-label="Close">✕</button>
            </div>
            <div className="viewer-scroll">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={alt} onClick={(e) => { e.stopPropagation(); setActual((a) => !a); }} />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
