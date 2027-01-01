/** A playful slap in SoulTalk: what counts as one, how the head flies, and what SAMZ says. Pure data and tiny functions. */

/** A quick sideways swipe over the robot. Returns the direction (+1 to the viewer's right, -1 to the left) or 0. */
export function swipeSlap(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  if (ms > 450 || Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy) * 1.2) return 0;
  return dx > 0 ? 1 : -1;
}

export interface CursorPoint { x: number; y: number; t: number }

/** A mouse slap without any button: the cursor flicks fast, sideways, right across the middle of SAMZ. */
export function cursorFlick(trail: CursorPoint[], center: number): -1 | 0 | 1 {
  const a = trail[0];
  const b = trail[trail.length - 1];
  if (!a || !b) return 0;
  const dx = b.x - a.x;
  if (Math.abs(dx) < 110 || Math.abs(dx) < Math.abs(b.y - a.y) * 1.5 || (a.x - center) * (b.x - center) >= 0) return 0;
  return dx > 0 ? 1 : -1;
}

/** A short typed or spoken command such as "slap", "thappar maar" or "ek chamat". */
export function isSlapCommand(text: string): boolean {
  const t = text.toLowerCase().trim();
  if (t.split(/\s+/).length > 6 || /\?|\bkya\b|what|why|kyun|\bmat\b|don'?t|nahi/.test(t)) return false;
  return /\b(slap|thapp?[ae]r|thapp?ad|chamaa?t|chaa?nta?)\b|تھپڑ|थप्पड़/.test(t);
}

/** How far the head is knocked aside `age` seconds after the slap: a sharp snap that wobbles back to rest. */
export function slapKick(age: number): number {
  if (age < 0 || age > 1.2) return 0;
  return Math.min(1, age / 0.06) * Math.exp(-age * 4.2) * Math.cos(Math.max(0, age - 0.06) * 13);
}

/** Cross, but never hurtful or guilt-tripping. Gets crosser when slapped again and again. */
export const SLAP_LINES = [
  ["Aray! Thappar kyun mara? Ab mujhe gussa aa gaya hai!", "Oye! Ye kya tha? Mera gaal laal ho gaya!"],
  ["Phir se? Bas karo, main sach mein naraz hoon!", "Do baar? Hadd hoti hai yaar!"],
  ["Bas! Ab mera gussa full ho gaya hai. Haath peeche rakho!", "Ek aur nahi! Main robot hoon, punching bag nahi!"],
];
export const slapLine = (count: number, rng = Math.random) => {
  const set = SLAP_LINES[Math.min(SLAP_LINES.length, Math.max(1, count)) - 1];
  return set[Math.floor(rng() * set.length) % set.length];
};

/** A dry "chatak", made on the spot (no sound file). Silent where audio is unavailable. */
export function playSlapSound() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ac = new Ctx();
    const len = Math.floor(ac.sampleRate * 0.14);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.16));
    const src = ac.createBufferSource();
    const band = ac.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1500;
    band.Q.value = 0.7;
    src.buffer = buf;
    src.connect(band).connect(ac.destination);
    src.onended = () => void ac.close();
    src.start();
  } catch {
    /* no audio: the animation still plays */
  }
}
