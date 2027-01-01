"use client";

import { useEffect, useRef } from "react";

const N = 460;
const STEPS = ["Idea", "Sketch", "Colors", "Final"];

/** Where particle i belongs in the picture being "painted": a frame, a sun and two mountains (0..1 square). */
function target(i: number): [number, number] {
  const t = (i * 0.6180339887) % 1;
  if (i % 10 < 3) {
    // the frame
    const s = t * 4;
    const e = s % 1;
    return s < 1 ? [0.2 + 0.6 * e, 0.25] : s < 2 ? [0.8, 0.25 + 0.5 * e] : s < 3 ? [0.8 - 0.6 * e, 0.75] : [0.2, 0.75 - 0.5 * e];
  }
  if (i % 10 < 5) {
    // the sun, filled
    const r = 0.065 * Math.sqrt(((i * 0.7548776662) % 1));
    return [0.36 + r * Math.cos(t * 6.283), 0.39 + r * Math.sin(t * 6.283)];
  }
  // mountains, filled
  const x = 0.23 + 0.54 * t;
  const top = Math.min(0.71, 0.48 + Math.abs(x - 0.61) * 1.25, 0.57 + Math.abs(x - 0.38) * 1.15);
  return [x, top + (0.72 - top) * ((i * 0.7548776662) % 1)];
}

/** A slowly turning 3D globe: [x, y, depth 0..1]. */
function globe(i: number, t: number): [number, number, number] {
  const y = 1 - (2 * (i + 0.5)) / N;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.39996 + t * 0.9;
  const z = Math.sin(a) * r;
  const k = 0.31 * (1 + z * 0.18); // nearer points spread a little: perspective
  return [0.5 + Math.cos(a) * r * k, 0.5 + (y + z * 0.22) * k, (z + 1) / 2];
}

/** A five-pointed star that turns, outline and glittering inside. */
function star(i: number, t: number): [number, number, number] {
  const u = ((i * 0.6180339887) % 1) * 10;
  const k = Math.floor(u);
  const point = (n: number) => {
    const a = (n * Math.PI) / 5 - Math.PI / 2 + Math.sin(t * 0.8) * 0.35;
    const r = n % 2 ? 0.14 : 0.33;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const [ax, ay] = point(k);
  const [bx, by] = point(k + 1);
  const fill = i % 4 === 0 ? Math.sqrt((i * 0.7548776662) % 1) : 1;
  return [0.5 + (ax + (bx - ax) * (u - k)) * fill, 0.52 + (ay + (by - ay) * (u - k)) * fill, fill];
}

/** globe -> picture -> star -> globe ..., one shape every few seconds */
const SHAPE_SECONDS = 3.2;
function shape(n: number, i: number, t: number): [number, number, number] {
  if (n % 3 === 0) return globe(i, t);
  if (n % 3 === 2) return star(i, t);
  const [x, y] = target(i);
  return [x, y, 0.8];
}

/** The "making your picture" animation: a particle hologram that morphs from shape to shape inside turning rings. */
export default function PicLoader({ percent }: { percent: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let colors = ["#2f7bff", "#19d3ff"];
    let light = false;
    let frame = 0;

    const draw = (ms: number) => {
      const t = ms / 1000;
      const size = Math.round(el.clientWidth * Math.min(2, window.devicePixelRatio || 1));
      if (size && el.width !== size) el.width = el.height = size;
      if (frame++ % 30 === 0) {
        // the theme's two colours (they can change while a picture is being made)
        const css = getComputedStyle(el);
        colors = [css.getPropertyValue("--a").trim() || colors[0], css.getPropertyValue("--b").trim() || colors[1]];
        light = document.documentElement.dataset.theme === "light";
      }
      const S = el.width;
      // fade the last frame instead of wiping it, so everything leaves a short trail of light
      g.globalCompositeOperation = "destination-out";
      g.globalAlpha = 1;
      g.fillStyle = still ? "#000" : "rgba(0, 0, 0, 0.42)";
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = light ? "source-over" : "lighter";

      // two tilted rings turning around the picture
      for (let k = 0; k < 3; k++) {
        g.save();
        g.translate(S / 2, S / 2);
        g.rotate((k % 2 ? -1 : 1) * t * (0.35 + k * 0.1) + k * 1.05);
        g.strokeStyle = colors[k % 2];
        g.lineWidth = S * 0.004;
        g.globalAlpha = 0.45;
        g.beginPath();
        g.ellipse(0, 0, S * 0.45, S * (0.17 + 0.05 * Math.sin(t + k * 2)), 0, 0, 6.283);
        g.stroke();
        const a = t * (k % 2 ? -1.9 : 1.6 + k * 0.4);
        g.globalAlpha = 1;
        g.fillStyle = light ? colors[k % 2] : "#fff";
        g.beginPath();
        g.arc(Math.cos(a) * S * 0.45, Math.sin(a) * S * (0.17 + 0.05 * Math.sin(t + k * 2)), S * 0.014, 0, 6.283);
        g.fill();
        g.restore();
      }

      // particles fly from shape to shape, swirling on the way
      const clock = still ? SHAPE_SECONDS * 1.9 : t + SHAPE_SECONDS * 0.6;
      const n = Math.floor(clock / SHAPE_SECONDS);
      const local = (clock % SHAPE_SECONDS) / SHAPE_SECONDS;
      const beam = 0.16 + 0.68 * (0.5 - 0.5 * Math.cos(t * 1.9));
      const points: Array<[number, number]> = [];
      for (let i = 0; i < N; i++) {
        const rank = (i * 0.3819660113) % 1;
        const m = Math.min(1, Math.max(0, (local - rank * 0.14) / 0.3));
        const ease = m * m * (3 - 2 * m);
        const from = shape(n + 2, i, t);
        const to = shape(n, i, t);
        const fly = Math.sin(Math.PI * ease) * (0.06 + 0.12 * ((i * 0.5698402909) % 1));
        const angle = i * 2.39996 + t * 2;
        const x = from[0] + (to[0] - from[0]) * ease + Math.cos(angle) * fly;
        const y = from[1] + (to[1] - from[1]) * ease + Math.sin(angle) * fly;
        const depth = from[2] + (to[2] - from[2]) * ease;
        const lit = Math.max(0, 1 - Math.abs(y - beam) / 0.05);
        const twinkle = i % 23 === 0 ? Math.max(0, Math.sin(t * 5 + i)) : 0;
        g.globalAlpha = Math.min(1, 0.3 + 0.55 * depth + 0.3 * lit + twinkle);
        g.fillStyle = (lit > 0.55 || twinkle > 0.8) && !light ? "#ffffff" : colors[i % 3 === 0 ? 1 : 0];
        g.beginPath();
        g.arc(x * S, y * S, S * (0.004 + 0.0036 * depth + 0.0035 * lit + 0.008 * twinkle), 0, 6.283);
        g.fill();
        if (i % 4 === 0) points.push([x * S, y * S]);
      }

      // constellation lines between neighbours
      g.strokeStyle = colors[1];
      g.lineWidth = Math.max(1, S * 0.0018);
      g.globalAlpha = 0.22;
      g.beginPath();
      for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
          if (Math.abs(points[i][0] - points[j][0]) < S * 0.075 && Math.abs(points[i][1] - points[j][1]) < S * 0.075) {
            g.moveTo(points[i][0], points[i][1]);
            g.lineTo(points[j][0], points[j][1]);
          }
        }
      }
      g.stroke();

      // a ring of energy bursts out whenever a new shape starts
      if (!still && local < 0.35) {
        g.globalAlpha = (1 - local / 0.35) * 0.55;
        g.lineWidth = S * 0.008;
        g.strokeStyle = colors[1];
        g.beginPath();
        g.arc(S / 2, S / 2, S * (0.08 + local * 1.3), 0, 6.283);
        g.stroke();
      }

      // the scanning beam
      const grad = g.createLinearGradient(S * 0.14, 0, S * 0.86, 0);
      grad.addColorStop(0, "transparent");
      grad.addColorStop(0.5, colors[1]);
      grad.addColorStop(1, "transparent");
      g.globalAlpha = 0.9;
      g.fillStyle = grad;
      g.fillRect(S * 0.14, beam * S, S * 0.72, Math.max(1, S * 0.005));
      g.globalAlpha = 1;
      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const step = percent >= 90 ? 3 : percent >= 55 ? 2 : percent >= 20 ? 1 : 0;
  return (
    <>
      <div className="pic-canvas" aria-hidden>
        <span className="pic-orb a" />
        <span className="pic-orb b" />
        <span className="pic-orb c" />
        <span className="pic-floor" />
        <span className="pic-grid" />
        <canvas ref={canvas} />
        <span className="pic-aurora" />
        <span className="pic-corner tl" />
        <span className="pic-corner tr" />
        <span className="pic-corner bl" />
        <span className="pic-corner br" />
        <span className="pic-live"><i />AI creating</span>
      </div>
      <ol className="pic-steps" aria-hidden>
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>{s}</li>
        ))}
      </ol>
    </>
  );
}
