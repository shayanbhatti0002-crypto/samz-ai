"use client";

/**
 * Connects the 3D robot to the chat UI without changing the chat layout.
 *
 *  <RobotProvider brain={brain}>   wraps the app once. It owns ONE persistent canvas (rendered through a portal
 *                                  into a detached <div> host), so switching messages never recreates WebGL.
 *  <RobotSlot live />              sits where the old "S" avatar was. The live slot (newest assistant message)
 *                                  receives the host element; older slots show a still portrait of the robot.
 *
 * No WebGL (or very old browser)? The slot falls back to the original gradient avatar, so nothing breaks.
 */
import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { RobotBrain } from "@/lib/robot/brain";
import { getRobotSnapshot, subscribeRobotSnapshot } from "@/lib/robot/snapshot";

const RobotCanvas = dynamic(() => import("./RobotCanvas"), { ssr: false });

interface RobotCtx {
  host: HTMLDivElement | null;
  supported: boolean | null; // null = not checked yet
  activate: () => void;
}
const Ctx = createContext<RobotCtx | null>(null);

function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

/** The live 3D mascot appears beside assistant replies. Set NEXT_PUBLIC_SAMZ_ROBOT_3D=0 to switch it off (the round SAMZ logo is used instead). */
export const ROBOT_3D = process.env.NEXT_PUBLIC_SAMZ_ROBOT_3D !== "0";

export function RobotProvider({ brain, children }: { brain: RobotBrain; children: ReactNode }) {
  return ROBOT_3D ? <RobotProviderImpl brain={brain}>{children}</RobotProviderImpl> : <>{children}</>;
}

function RobotProviderImpl({ brain, children }: { brain: RobotBrain; children: ReactNode }) {
  const [host] = useState<HTMLDivElement | null>(() => {
    if (typeof document === "undefined") return null;
    const el = document.createElement("div");
    el.className = "robot-host";
    el.setAttribute("aria-hidden", "true");
    return el;
  });
  const [supported, setSupported] = useState<boolean | null>(null);
  const [active, setActive] = useState(false);
  const activate = useCallback(() => setActive(true), []);

  useEffect(() => {
    const ok = webglAvailable();
    setSupported(ok);
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const apply = () => brain.setReducedMotion(!!mq?.matches);
    apply();
    mq?.addEventListener?.("change", apply);
    // warm the three.js chunk while the browser is idle so the first reply doesn't wait for it
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    if (ok) {
      const warm = () => void import("./RobotCanvas");
      if ("requestIdleCallback" in window) idleId = window.requestIdleCallback(warm, { timeout: 4000 });
      else timeoutId = setTimeout(warm, 1500);
    }
    return () => {
      mq?.removeEventListener?.("change", apply);
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [brain]);

  const value = useMemo<RobotCtx>(() => ({ host, supported, activate }), [host, supported, activate]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {host && active && supported ? createPortal(<RobotCanvas brain={brain} host={host} />, host) : null}
    </Ctx.Provider>
  );
}

export function RobotSlot({ live, variant }: { live: boolean; variant?: "stage" }) {
  const ctx = useContext(Ctx);
  const slotRef = useRef<HTMLDivElement>(null);
  const snapshot = useSyncExternalStore(subscribeRobotSnapshot, getRobotSnapshot, () => null);
  const host = ctx?.host ?? null;
  const activate = ctx?.activate;
  const attach = live && !!host && ctx?.supported === true;

  // Move the persistent canvas host into the live message's slot (and out again when it is no longer live).
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!attach || !slot || !host) return;
    slot.appendChild(host);
    activate?.();
    return () => {
      if (host.parentNode === slot) slot.removeChild(host);
    };
  }, [attach, host, activate]);

  if (!ctx || ctx.supported === false) {
    // original avatar: used when WebGL is unavailable
    return (
      <div className="avatar" aria-hidden>
        <span>S</span>
      </div>
    );
  }
  return (
    <div className={variant === "stage" ? "robot-slot robot-stage-slot" : "robot-slot"} ref={slotRef} aria-hidden>
      {!live && snapshot ? <img className="robot-snap" src={snapshot} alt="" draggable={false} /> : null}
    </div>
  );
}
