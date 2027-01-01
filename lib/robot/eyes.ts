/**
 * Draws the robot's glowing eyes onto a 2D canvas (the canvas becomes the visor's emissive texture).
 * Pure Canvas2D - no Three.js - so it can be tested and previewed on its own.
 *
 * Resting look (like the reference): thick glowing "^ ^" smile arcs with a bright core and a soft blue halo.
 * Other expressions use glossy oval eyes with a sparkle. Blink = lids close / arcs flatten.
 * Cross-fading between the two shapes (eyeSmile) gives smooth expression changes.
 *
 * Feelings add to that:
 *  - colour mood: the whole eye turns pink (love / shy), RED (anger), green (jealousy), violet, gold or dusk-blue (sadness)
 *  - eyeHeart: the eyes become beating hearts            - eyeStar: twinkling stars (excitement / awe)
 *  - eyeTear: tears well up and run down                  - blush: glowing blush marks under the eyes
 *  - angry / worried brow bars when the eyes are strongly tilted; anger also cuts sharp slanted upper lids
 *  - a glowing MOUTH under the eyes: smile, frown, shout, "O", clenched teeth - and it lip-syncs while SAMZ speaks
 */
import { heartbeat, heartbeatHz, resolveTones, rgbCss, type PaletteInput } from "./palette";
import type { Pose } from "./pose";

export type EyeParams = Pick<Pose, "eyeOpen" | "blink" | "eyeSmile" | "eyeLower" | "eyeWide" | "eyeTilt" | "eyeAsym" | "eyeWarm" | "wink" | "gazeX" | "gazeY" | "glow"> &
  PaletteInput &
  Pick<Pose, "eyeHeart" | "eyeStar" | "eyeTear" | "blush" | "pulse" | "shake" | "mouthShow" | "mouthCurve" | "mouthOpen" | "mouthGrit" | "voice">;

export const EYE_CANVAS_W = 512;
export const EYE_CANVAS_H = 224; // matches the visor's aspect ratio so eyes are not stretched

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Linear mix of two #rrggbb colours (t = 0 -> a, t = 1 -> b). */
export function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const c = (i: number) => Math.round(x[i] + (y[i] - x[i]) * clamp(t, 0, 1));
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}

/** True when the eyes contain motion of their own (beating hearts, twinkling stars, running tears, angry flicker). */
export function eyesAnimated(p: EyeParams): boolean {
  return p.eyeHeart > 0.02 || p.eyeStar > 0.02 || p.eyeTear > 0.02 || p.fxRed > 0.3 || p.voice > 0.02;
}

/** Cache key: the canvas is only repainted when this changes. Animated eyes repaint ~15 times a second. */
export function eyeKey(p: EyeParams, t = 0): string {
  const f = (n: number) => n.toFixed(3);
  const base = [p.eyeOpen, p.blink, p.eyeSmile, p.eyeLower, p.eyeWide, p.eyeTilt, p.eyeAsym, p.eyeWarm, p.wink, p.gazeX, p.gazeY, p.glow, p.fxRed, p.fxGreen, p.fxViolet, p.fxGold, p.fxDusk, p.eyeHeart, p.eyeStar, p.eyeTear, p.blush, p.pulse, p.mouthShow, p.mouthCurve, p.mouthOpen, p.mouthGrit, Math.round(p.voice * 10) / 10].map(f).join("|");
  return eyesAnimated(p) ? `${base}|${Math.floor(t * 15)}` : base;
}

// ---------------------------------------------------------------------------------------------------------------
// shapes
// ---------------------------------------------------------------------------------------------------------------

/** A heart centred on (0,0), roughly 2.2 s wide and 1.9 s tall. */
function heartPath(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.95);
  ctx.bezierCurveTo(-s * 1.55, s * 0.1, -s * 1.2, -s * 1.0, 0, -s * 0.38);
  ctx.bezierCurveTo(s * 1.2, -s * 1.0, s * 1.55, s * 0.1, 0, s * 0.95);
  ctx.closePath();
}

/** A 5-point star centred on (0,0). */
function starPath(ctx: CanvasRenderingContext2D, r: number, inner = 0.46, rot = -Math.PI / 2): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * inner;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** A teardrop hanging from (0,0): round bottom, pointed top. */
function dropPath(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.5);
  ctx.bezierCurveTo(s * 0.2, -s * 0.8, s * 0.95, -s * 0.1, s * 0.95, s * 0.35);
  ctx.arc(0, s * 0.35, s * 0.95, 0, Math.PI, false);
  ctx.bezierCurveTo(-s * 0.95, -s * 0.1, -s * 0.2, -s * 0.8, 0, -s * 1.5);
  ctx.closePath();
}

export function drawEyes(ctx: CanvasRenderingContext2D, w: number, h: number, p: EyeParams, t = 0): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";

  // dark glass with a faint blue depth gradient (black = no emission)
  const bg = ctx.createRadialGradient(w / 2, h * 0.45, h * 0.05, w / 2, h / 2, w * 0.6);
  bg.addColorStop(0, "#07142e");
  bg.addColorStop(1, "#000000");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // faint glass sheen across the top-left, like a reflection on the visor
  const sheen = ctx.createLinearGradient(0, 0, w * 0.55, h * 0.9);
  sheen.addColorStop(0, "rgba(160,200,255,0.10)");
  sheen.addColorStop(0.45, "rgba(160,200,255,0.02)");
  sheen.addColorStop(1, "rgba(160,200,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // colours: blue neon by default, pulled toward pink / red / green / violet / gold / dusk by the feeling
  const tones = resolveTones(p);
  const cCore = rgbCss(tones.core);
  const cLight = rgbCss(tones.light);
  const cMain = rgbCss(tones.main);
  const cBlue = rgbCss(tones.deep);
  const cHalo = rgbCss(tones.halo);
  const cArcGlow = rgbCss(tones.neon);
  const winkAmt = clamp(p.wink, 0, 1);

  const spacing = w * 0.2;
  const baseRx = w * 0.068;
  const baseRy = h * 0.26;
  const glow = clamp(p.glow, 0.4, 1.8);
  const bright = clamp(0.6 + 0.4 * glow, 0.5, 1);
  // ONE eye style at a time: the normal eye is fully gone before heart / star eyes start to appear (and the other way round),
  // so two shapes are never drawn on top of each other.
  const sm = (a0: number, a1: number, v: number) => {
    const x = clamp((v - a0) / (a1 - a0), 0, 1);
    return x * x * (3 - 2 * x);
  };
  const special = Math.max(p.eyeHeart, p.eyeStar);
  const heart = sm(0.42, 0.75, p.eyeHeart);
  const star = sm(0.42, 0.75, p.eyeStar) * (p.eyeHeart >= p.eyeStar ? 0 : 1);
  const shapeFade = 1 - sm(0.06, 0.38, special);
  const smile = clamp(p.eyeSmile, 0, 1);
  const ovalA = (1 - sm(0.1, 0.35, smile)) * shapeFade;
  const arcA = sm(0.4, 0.65, smile) * shapeFade;
  const wide = 1 + 0.3 * clamp(p.eyeWide, 0, 1);
  const blink = clamp(p.blink, 0, 1);
  const beat = heartbeat(t, heartbeatHz(p)) * clamp(p.pulse, 0, 1);
  // the mouth fades in under the eyes (it also appears while speaking); the eyes lift a little to make room for it
  const mouthVis = clamp(p.mouthShow + p.voice * 1.8, 0, 1);
  const eyeLift = -h * 0.065 * mouthVis;

  // ---------- blush marks (behind the eyes) ----------
  const blush = clamp(p.blush, 0, 1);
  if (blush > 0.02) {
    for (const side of [-1, 1]) {
      const bx = w / 2 + side * spacing * 1.25;
      const by = h * 0.5 + baseRy * 1.08 + eyeLift * 0.4;
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(1, 0.5);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, baseRx * 1.6);
      g.addColorStop(0, `rgba(255,110,160,${0.7 * blush})`);
      g.addColorStop(0.55, `rgba(255,90,150,${0.38 * blush})`);
      g.addColorStop(1, "rgba(255,90,150,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, baseRx * 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // three little anime "///" strokes
      ctx.save();
      ctx.translate(bx, by);
      ctx.lineCap = "round";
      ctx.strokeStyle = `rgba(255,205,225,${0.85 * blush})`;
      ctx.lineWidth = Math.max(2, h * 0.016);
      ctx.shadowColor = "rgba(255,90,150,0.9)";
      ctx.shadowBlur = 8;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * baseRx * 0.5 - baseRx * 0.14, baseRy * 0.1);
        ctx.lineTo(i * baseRx * 0.5 + baseRx * 0.14, -baseRy * 0.1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  for (const side of [-1, 1]) {
    const jitter = p.fxRed > 0.3 ? Math.sin(t * 61 + side) * 1.2 * clamp(p.shake, 0, 1) : 0; // rage: the eyes tremble
    const cx = w / 2 + side * spacing + p.gazeX * w * 0.03 + jitter;
    const cy = h * 0.5 - p.gazeY * h * 0.07 + eyeLift;
    const asymScale = 1 + 0.32 * p.eyeAsym * side; // asym > 0 -> right eye larger
    const angle = side * p.eyeTilt * 0.34; // worried: inner ends up / focused: inner ends down
    const lid = side === 1 ? Math.max(blink, winkAmt) : blink; // a wink closes only the viewer's right eye
    const openAmt = clamp(p.eyeOpen, 0.08, 1) * (1 - lid);
    const rx = baseRx * (1 + 0.1 * clamp(p.eyeWide, 0, 1)) * (1 + 0.12 * (asymScale - 1));
    const ry = Math.max(h * 0.012, baseRy * openAmt * wide * asymScale);

    // ---------- brow bars: angry (inner ends down) or worried (inner ends up) ----------
    const browAmt = clamp((Math.abs(p.eyeTilt) - 0.3) / 0.5, 0, 1) * clamp(0.35 + 1.0 * Math.max(p.fxRed, p.fxDusk * 0.6, 0.3), 0, 1);
    if (browAmt > 0.02 && shapeFade > 0.2) {
      const angry = p.eyeTilt < 0;
      const inner = -side; // x direction toward the nose
      const outerX = -inner * baseRx * 1.75;
      const innerX = inner * baseRx * 1.35;
      const outerY = angry ? -baseRy * 1.2 : -baseRy * 0.78;
      const innerY = angry ? -baseRy * 0.64 : -baseRy * 1.3;
      ctx.save();
      ctx.translate(cx, h * 0.5 - p.gazeY * h * 0.04 + eyeLift);
      ctx.lineCap = "round";
      ctx.globalAlpha = browAmt * bright * shapeFade;
      ctx.shadowColor = cHalo;
      ctx.shadowBlur = 20 * glow;
      ctx.strokeStyle = cBlue;
      ctx.lineWidth = h * (angry ? 0.085 : 0.06);
      ctx.beginPath();
      ctx.moveTo(outerX, outerY);
      ctx.lineTo(innerX, innerY);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = cLight;
      ctx.lineWidth = h * (angry ? 0.04 : 0.028);
      ctx.beginPath();
      ctx.moveTo(outerX, outerY);
      ctx.lineTo(innerX, innerY);
      ctx.stroke();
      ctx.restore();
    }

    // ---------- glossy oval ----------
    if (ovalA > 0.003) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      const lidY = ry * (1 - 2 * clamp(p.eyeLower + smile * 0.5, 0, 0.6));

      // halo (unclipped)
      ctx.globalAlpha = ovalA * bright * 0.85;
      ctx.shadowColor = cHalo;
      ctx.shadowBlur = 34 * glow;
      ctx.fillStyle = cBlue;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.95, ry * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";

      // crisp body, clipped by the lower lid
      ctx.globalAlpha = ovalA * bright;
      ctx.beginPath();
      ctx.rect(-rx * 2, -ry * 2, rx * 4, ry * 2 + lidY);
      ctx.clip();
      // anger: a hard slanted upper lid (high at the outer corner, low toward the nose) - the classic furious glare
      const glare = clamp((p.fxRed - 0.25) / 0.6, 0, 1) * (p.eyeTilt < 0 ? 1 : 0.5);
      if (glare > 0.02) {
        const inner = -side;
        const yIn = -ry + ry * 1.25 * glare;
        const yOut = -ry * 0.95;
        const slope = (yIn - yOut) / (2 * rx * inner);
        const yAt = (x: number) => yOut + slope * (x + inner * rx);
        ctx.beginPath();
        ctx.moveTo(-rx * 2.2, yAt(-rx * 2.2));
        ctx.lineTo(rx * 2.2, yAt(rx * 2.2));
        ctx.lineTo(rx * 2.2, ry * 2);
        ctx.lineTo(-rx * 2.2, ry * 2);
        ctx.closePath();
        ctx.clip();
      }
      const g = ctx.createLinearGradient(0, -ry, 0, ry);
      g.addColorStop(0, cLight);
      g.addColorStop(0.5, cMain);
      g.addColorStop(1, cBlue);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // bright inner rim + sparkle highlights
      ctx.strokeStyle = "rgba(230,254,255,0.55)";
      ctx.lineWidth = Math.max(1.5, rx * 0.1);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.86, ry * 0.9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.ellipse(-rx * 0.3, -ry * 0.45, rx * 0.26, Math.max(1, ry * 0.16), -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.arc(rx * 0.32, ry * 0.42, Math.max(1, rx * 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ---------- happy arc "^" (the resting look) ----------
    if (arcA > 0.003) {
      ctx.save();
      ctx.translate(cx, cy + h * 0.05);
      ctx.rotate(angle * 0.6);
      const aw = baseRx * 1.55 * wide;
      const rise = baseRy * (0.62 + 0.22 * clamp((smile - 0.6) / 0.4, 0, 1)) * wide * (1 - lid * 0.88);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(-aw, rise * 0.55);
        ctx.quadraticCurveTo(0, -rise * 1.35, aw, rise * 0.55);
      };
      // 1) wide soft halo
      ctx.globalAlpha = arcA * bright * 0.55;
      ctx.strokeStyle = cHalo;
      ctx.shadowColor = cHalo;
      ctx.shadowBlur = 38 * glow;
      ctx.lineWidth = h * 0.13;
      path();
      ctx.stroke();
      // 2) main gradient stroke
      ctx.shadowBlur = 22 * glow;
      ctx.shadowColor = cArcGlow;
      ctx.globalAlpha = arcA * bright;
      const g = ctx.createLinearGradient(0, -rise, 0, rise * 0.6);
      g.addColorStop(0, cLight);
      g.addColorStop(1, cBlue);
      ctx.strokeStyle = g;
      ctx.lineWidth = h * 0.082;
      path();
      ctx.stroke();
      // 3) bright core line for that "neon tube" look
      ctx.shadowBlur = 0;
      ctx.globalAlpha = arcA * bright * 0.85;
      ctx.strokeStyle = cCore;
      ctx.lineWidth = h * 0.028;
      ctx.translate(0, -h * 0.012);
      path();
      ctx.stroke();
      ctx.restore();
    }

    // ---------- heart eyes (love): glossy rose hearts that beat with the chest core ----------
    if (heart > 0.01) {
      const lidK = 1 - lid * 0.9;
      const s = clamp(baseRy * 0.72 * (1 + 0.16 * beat + 0.05 * Math.sin(t * 2.4 + side)) * (1 + 0.1 * clamp(p.eyeWide, 0, 1)), 4, 80);
      ctx.save();
      ctx.translate(cx, cy + s * 0.06);
      ctx.scale(1, lidK);
      ctx.globalAlpha = heart * bright;
      ctx.shadowColor = "#ff2f78";
      ctx.shadowBlur = (30 + 18 * beat) * glow;
      heartPath(ctx, s);
      const hg = ctx.createLinearGradient(0, -s, 0, s);
      hg.addColorStop(0, "#ffc2d6");
      hg.addColorStop(0.45, "#ff5c92");
      hg.addColorStop(1, "#e0245f");
      ctx.fillStyle = hg;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1.5, s * 0.08);
      ctx.strokeStyle = "rgba(255,235,242,0.6)";
      ctx.stroke();
      // glossy highlights
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.ellipse(-s * 0.55, -s * 0.38, s * 0.26, s * 0.14, -0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.arc(s * 0.5, -s * 0.2, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ---------- star eyes (excitement / awe): twinkling gold stars ----------
    if (star > 0.01) {
      const lidK = 1 - lid * 0.9;
      const tw = 1 + 0.1 * Math.sin(t * 7 + side * 1.7);
      const r = clamp(baseRy * 0.78 * tw * (1 + 0.08 * clamp(p.eyeWide, 0, 1)), 4, 90);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, lidK);
      ctx.rotate(Math.sin(t * 1.6 + side) * 0.12);
      ctx.globalAlpha = star * bright;
      ctx.shadowColor = "#ffb62e";
      ctx.shadowBlur = 32 * glow;
      starPath(ctx, r);
      const sg = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
      sg.addColorStop(0, "#fffbe0");
      sg.addColorStop(0.55, "#ffd84a");
      sg.addColorStop(1, "#ff9d1a");
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(1.5, r * 0.07);
      ctx.strokeStyle = "rgba(255,248,210,0.7)";
      ctx.stroke();
      // tiny extra twinkle crosses
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      const tx = r * 0.82;
      const ty = -r * 0.7;
      const ts = r * 0.2 * (0.6 + 0.4 * Math.sin(t * 9 + side));
      ctx.beginPath();
      ctx.moveTo(tx, ty - ts * 1.6);
      ctx.quadraticCurveTo(tx, ty, tx + ts * 1.6, ty);
      ctx.quadraticCurveTo(tx, ty, tx, ty + ts * 1.6);
      ctx.quadraticCurveTo(tx, ty, tx - ts * 1.6, ty);
      ctx.quadraticCurveTo(tx, ty, tx, ty - ts * 1.6);
      ctx.fill();
      ctx.restore();
    }

    // ---------- tears welling up and running down ----------
    const tear = clamp(p.eyeTear, 0, 1);
    if (tear > 0.02) {
      const eyeBottom = cy + Math.max(ry, baseRy * 0.45) * 0.85;
      // a wet shine along the lower lid
      ctx.save();
      ctx.globalAlpha = tear * 0.65;
      ctx.shadowColor = "#bfe8ff";
      ctx.shadowBlur = 14;
      ctx.strokeStyle = "rgba(200,238,255,0.9)";
      ctx.lineWidth = Math.max(2, h * 0.02);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.ellipse(cx, eyeBottom - ry * 0.18, rx * 0.8, ry * 0.3, 0, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.restore();
      // droplets sliding down, out of step with each other
      const travel = h * 0.3;
      for (let i = 0; i < 3; i++) {
        const ph = (t * (0.55 + 0.2 * tear) + i / 3 + (side === 1 ? 0.19 : 0)) % 1;
        const a = Math.sin(Math.PI * Math.min(1, ph * 1.15)) * tear;
        const dx = cx + (i - 1) * rx * 0.28 * side;
        const dy = eyeBottom + ph * ph * travel;
        const s = h * (0.032 + 0.012 * (i % 2));
        ctx.save();
        ctx.translate(dx, dy);
        ctx.globalAlpha = clamp(a, 0, 1);
        const redTear = clamp(p.fxRed * 1.4, 0, 1); // pain: the tears run red-tinged
        ctx.shadowColor = mixHex("#7fd4ff", "#ff5a5a", redTear);
        ctx.shadowBlur = 14;
        dropPath(ctx, s);
        const tg = ctx.createLinearGradient(0, -s, 0, s * 1.3);
        tg.addColorStop(0, mixHex("#e6f8ff", "#ffd9d4", redTear));
        tg.addColorStop(1, mixHex("#4fb6ff", "#ff3b3b", redTear));
        ctx.fillStyle = tg;
        ctx.fill();
        ctx.restore();
      }
    }
  }
  // ---------- mouth ----------
  if (mouthVis > 0.03) drawMouth(ctx, w, h, p, mouthVis, bright, glow, t, { cMain, cLight, cBlue, cHalo, cCore });
  ctx.globalAlpha = 1;
}

interface MouthColors {
  cMain: string;
  cLight: string;
  cBlue: string;
  cHalo: string;
  cCore: string;
}

/**
 * The glowing mouth on the visor. curve: -1 frown .. +1 smile, open: 0 line .. 1 wide ("O" when the curve is flat),
 * grit: clenched teeth (anger / pain). While SAMZ speaks the voice energy opens the mouth, so it lip-syncs.
 */
function drawMouth(ctx: CanvasRenderingContext2D, w: number, h: number, p: EyeParams, vis: number, bright: number, glow: number, t: number, c: MouthColors): void {
  const curve = clamp(p.mouthCurve, -1, 1);
  const talk = clamp(p.voice, 0, 1);
  const open = clamp(Math.max(p.mouthOpen, talk * 0.85), 0, 1);
  const grit = clamp(p.mouthGrit, 0, 1) * (1 - clamp(talk * 1.2, 0, 0.7)); // speaking loosens clenched teeth a little
  const tremble = p.shake > 0.05 ? Math.sin(t * 47) * 1.1 * p.shake : 0;
  const cx = w / 2 + tremble;
  const my = h * 0.79;
  const a = w * 0.092 * (1 - 0.42 * open * (1 - Math.abs(curve) * 0.6)); // half width: an open "O" is narrower
  const cornerY = my - curve * h * 0.05;
  const ctrlY = my + curve * h * 0.09;
  ctx.save();
  ctx.globalAlpha = vis * bright;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const lip = (depth: number) => {
    ctx.beginPath();
    ctx.moveTo(cx - a, cornerY);
    ctx.quadraticCurveTo(cx, ctrlY + depth, cx + a, cornerY);
  };
  const stroke = (width: number, color: string, blur: number) => {
    ctx.shadowColor = c.cHalo;
    ctx.shadowBlur = blur;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };

  if (grit > 0.25) {
    // clenched teeth: a bright band with tooth gaps, red-hot rim
    const bw = a * 1.25;
    const bh = h * (0.075 + 0.03 * open);
    ctx.save();
    ctx.globalAlpha = vis * bright * clamp(grit * 1.3, 0, 1);
    ctx.beginPath();
    ctx.roundRect(cx - bw, my - bh * 0.5 + curve * h * 0.02, bw * 2, bh, bh * 0.35);
    ctx.shadowColor = c.cHalo;
    ctx.shadowBlur = 22 * glow;
    ctx.fillStyle = "#1a0a0c";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.clip();
    const g = ctx.createLinearGradient(0, my - bh, 0, my + bh);
    g.addColorStop(0, "#fff6f0");
    g.addColorStop(1, c.cLight);
    ctx.fillStyle = g;
    ctx.fillRect(cx - bw, my - bh * 0.5 + curve * h * 0.02, bw * 2, bh);
    ctx.fillStyle = "rgba(20,4,6,0.85)";
    for (let i = -3; i <= 3; i++) ctx.fillRect(cx + (i * bw) / 3.5 - 0.9, my - bh * 0.5 + curve * h * 0.02, 1.8, bh);
    ctx.fillStyle = "rgba(20,4,6,0.55)";
    ctx.fillRect(cx - bw, my + curve * h * 0.02 - 0.8, bw * 2, 1.6);
    ctx.restore();
    ctx.beginPath();
    ctx.roundRect(cx - bw, my - bh * 0.5 + curve * h * 0.02, bw * 2, bh, bh * 0.35);
    stroke(Math.max(2, h * 0.018), c.cMain, 16 * glow);
  } else if (open > 0.55 && Math.abs(curve) < 0.35) {
    // a round "O" (surprise, awe, a shout): dark oval with a glowing rim
    const rx = a * (0.62 + 0.3 * open);
    const ry = h * (0.05 + 0.06 * open);
    ctx.beginPath();
    ctx.ellipse(cx, my + ry * 0.2, rx, ry, 0, 0, Math.PI * 2);
    ctx.shadowColor = c.cHalo;
    ctx.shadowBlur = 22 * glow;
    ctx.fillStyle = "#06060f";
    ctx.fill();
    stroke(Math.max(2.5, h * 0.03), c.cMain, 20 * glow);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = c.cCore;
    ctx.lineWidth = Math.max(1, h * 0.01);
    ctx.stroke();
  } else if (open > 0.08) {
    // open mouth: dark cavity between an upper and a lower lip line, glowing outline, a tongue when it is wide
    const drop = open * h * 0.12;
    ctx.beginPath();
    ctx.moveTo(cx - a, cornerY);
    ctx.quadraticCurveTo(cx, ctrlY, cx + a, cornerY);
    ctx.quadraticCurveTo(cx, ctrlY + drop * 1.9, cx - a, cornerY);
    ctx.closePath();
    ctx.shadowColor = c.cHalo;
    ctx.shadowBlur = 22 * glow;
    ctx.fillStyle = "#06060f";
    ctx.fill();
    ctx.shadowBlur = 0;
    if (open > 0.45 && curve > -0.4) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = "rgba(255,110,150,0.75)";
      ctx.beginPath();
      ctx.ellipse(cx, cornerY + drop * 1.15, a * 0.55, drop * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(cx - a, cornerY);
    ctx.quadraticCurveTo(cx, ctrlY, cx + a, cornerY);
    ctx.quadraticCurveTo(cx, ctrlY + drop * 1.9, cx - a, cornerY);
    ctx.closePath();
    stroke(Math.max(2.5, h * 0.03), c.cMain, 20 * glow);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = c.cCore;
    ctx.lineWidth = Math.max(1, h * 0.01);
    ctx.stroke();
  } else {
    // closed mouth: a neon line (smile or frown), same tube look as the happy eyes
    lip(0);
    stroke(h * 0.062, c.cBlue, 26 * glow);
    lip(0);
    stroke(h * 0.04, c.cMain, 12 * glow);
    ctx.shadowBlur = 0;
    lip(0);
    ctx.strokeStyle = c.cCore;
    ctx.lineWidth = h * 0.014;
    ctx.stroke();
  }
  ctx.restore();
}
