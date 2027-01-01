/** The microphone waveform under "Listening…": newest sound appears in the middle and ripples out to both sides. */
export const BAR = 3;
export const GAP = 3;

/** Microphone level (RMS, about 0 to 0.3) to bar height from 0 to 1. Room noise stays flat. */
export const barHeight = (level: number): number => Math.min(1, Math.sqrt(Math.max(0, level - 0.003) / 0.06));

export function drawWave(g: CanvasRenderingContext2D, width: number, height: number, bars: number[], light = false): void {
  g.clearRect(0, 0, width, height);
  const paint = g.createLinearGradient(0, 0, width, 0);
  const [edge, mid] = light ? ["#6a4ff0", "#0a6cf0"] : ["#7b7bff", "#3fe6ff"];
  paint.addColorStop(0, edge);
  paint.addColorStop(0.5, mid);
  paint.addColorStop(1, edge);
  g.fillStyle = paint;
  const count = Math.floor((width + GAP) / (BAR + GAP)) | 1; // odd, so there is one bar exactly in the middle
  const half = (count - 1) / 2;
  const left = (width - (count * (BAR + GAP) - GAP)) / 2;
  const r = BAR / 2;
  for (let i = 0; i < count; i++) {
    const out = Math.abs(i - half);
    const fade = 1 - (out / (half + 1)) ** 2; // smaller and softer towards the ends
    const h = BAR + (bars[bars.length - 1 - out] ?? 0) * fade * (height - BAR);
    const x = left + i * (BAR + GAP);
    const y = (height - h) / 2;
    g.globalAlpha = 0.35 + 0.65 * fade;
    g.beginPath();
    g.arc(x + r, y + r, r, Math.PI, 0);
    g.arc(x + r, y + h - r, r, 0, Math.PI);
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;
}
