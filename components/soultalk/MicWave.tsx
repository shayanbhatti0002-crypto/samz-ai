"use client";

import { useEffect, useRef, type RefObject } from "react";
import { barHeight, drawWave } from "@/lib/client/wave";

/** Live waveform of the microphone only; SAMZ's own voice and music never move it. */
export function MicWave({ level }: { level: RefObject<number> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const bars: number[] = [];
    const tick = () => {
      const { clientWidth: w, clientHeight: h } = canvas;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
      }
      g.setTransform(scale, 0, 0, scale, 0, 0);
      bars.push(barHeight(level.current ?? 0));
      if (bars.length > 200) bars.shift();
      drawWave(g, w, h, bars, document.documentElement.dataset.theme === "light");
    };
    tick();
    const timer = setInterval(tick, 50);
    return () => clearInterval(timer);
  }, [level]);
  return <canvas ref={ref} className="sp-micwave" aria-hidden />;
}
