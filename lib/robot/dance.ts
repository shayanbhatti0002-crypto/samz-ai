/**
 * Dance playback. The clips in /public/dances/*.json were converted from Mixamo FBX dances: for every frame they hold
 * the hip offset, the torso and head orientation and the direction of each arm / leg bone. Directions (not joint
 * angles) make the clip independent of the robot's proportions: the rig simply points its limbs the same way.
 *
 * Frame layout (stride 35, values are integers = real value * 1000):
 *   0-2   hip offset x,y,z (metres, root travel removed)      3-6   torso quaternion (x,y,z,w)
 *   7-10  head quaternion (x,y,z,w)
 *   11-13 L upper arm dir   14-16 L forearm dir   17-19 R upper arm dir   20-22 R forearm dir
 *   23-25 L thigh dir       26-28 L shin dir      29-31 R thigh dir       32-34 R shin dir
 * ("Left" is the character's left, i.e. the robot's +x side, which is the viewer's right.)
 */

export interface DanceClip {
  name: string;
  /** "neutral" clips (e.g. thinking) do not make the robot smile. */
  mood?: "happy" | "neutral";
  fps: number;
  frames: number;
  stride: number;
  data: number[];
}

export interface DanceInfo {
  id: string;
  label: string;
  /** Words (Roman Urdu / English) that ask for this dance. */
  words: string[];
}

export const DANCES: DanceInfo[] = [
  { id: "hiphop", label: "Hip Hop", words: ["hip hop", "hiphop", "hip-hop"] },
  { id: "chicken", label: "Chicken Dance", words: ["chicken", "murgi", "murghi"] },
  { id: "cart", label: "Shopping Cart", words: ["shopping", "cart"] },
  { id: "wave", label: "Wave Hip Hop", words: ["wave", "lehar"] },
];

/** Reusable output of sampleDance(). */
export interface DanceFrame {
  hip: [number, number, number];
  torso: [number, number, number, number];
  head: [number, number, number, number];
  /** 8 unit vectors: L upper arm, L forearm, R upper arm, R forearm, L thigh, L shin, R thigh, R shin. */
  dirs: Array<[number, number, number]>;
}

export const makeDanceFrame = (): DanceFrame => ({
  hip: [0, 0, 0],
  torso: [0, 0, 0, 1],
  head: [0, 0, 0, 1],
  dirs: Array.from({ length: 8 }, () => [0, -1, 0] as [number, number, number]),
});

export function isDanceClip(v: unknown): v is DanceClip {
  const c = v as DanceClip;
  return !!c && typeof c.fps === "number" && c.fps > 0 && c.stride === 35 && c.frames >= 2 && Array.isArray(c.data) && c.data.length >= c.frames * c.stride;
}

const norm3 = (v: [number, number, number]) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
};

/** Samples the clip at `time` seconds (it loops) into `out`, interpolating between neighbouring frames. */
export function sampleDance(clip: DanceClip, time: number, out: DanceFrame): DanceFrame {
  const f = (((time * clip.fps) % clip.frames) + clip.frames) % clip.frames;
  const i0 = Math.floor(f);
  const i1 = (i0 + 1) % clip.frames;
  const a = f - i0;
  const S = clip.stride;
  const d = clip.data;
  const v = (i: number, k: number) => (d[i * S + k] * (1 - a) + d[i1 * S + k] * a) / 1000;
  for (let k = 0; k < 3; k++) out.hip[k] = v(i0, k);
  for (const [q, o] of [[out.torso, 3], [out.head, 7]] as Array<[number[], number]>) {
    // nlerp with a sign fix so the shorter way round is taken
    let dot = 0;
    for (let k = 0; k < 4; k++) dot += d[i0 * S + o + k] * d[i1 * S + o + k];
    const sg = dot < 0 ? -1 : 1;
    let l = 0;
    for (let k = 0; k < 4; k++) {
      q[k] = (d[i0 * S + o + k] * (1 - a) + sg * d[i1 * S + o + k] * a) / 1000;
      l += q[k] * q[k];
    }
    l = Math.sqrt(l) || 1;
    for (let k = 0; k < 4; k++) q[k] /= l;
  }
  for (let j = 0; j < 8; j++) {
    const dir = out.dirs[j];
    for (let k = 0; k < 3; k++) dir[k] = v(i0, 11 + j * 3 + k);
    norm3(dir);
  }
  return out;
}

/** Picks the dance named in a request ("chicken dance karo"); null = surprise me. */
export function pickDance(text: string, rnd: () => number = Math.random): string {
  const t = text.toLowerCase();
  for (const d of DANCES) if (d.words.some((w) => t.includes(w))) return d.id;
  return DANCES[Math.floor(rnd() * DANCES.length)].id;
}

/** The dance a request names, or null when it just says "dance". */
export const namedDance = (text: string): string | null => DANCES.find((d) => d.words.some((w) => text.toLowerCase().includes(w)))?.id ?? null;

/** Standing straight and facing the front, in the clip's frame layout. */
export const STAND: number[] = [0, 0, 0, 0, 0, 0, 1000, 0, 0, 0, 1000, 150, -989, 0, 150, -989, 0, -150, -989, 0, -150, -989, 0, 0, -1000, 0, 0, -1000, 0, 0, -1000, 0, 0, -1000, 0];

/** A smooth move from one frame to another; torso and head (quaternions) turn the shorter way round. */
function glide(from: number[], to: number[], n: number): number[][] {
  const flip = [3, 7].map((o) => (from[o] * to[o] + from[o + 1] * to[o + 1] + from[o + 2] * to[o + 2] + from[o + 3] * to[o + 3] < 0 ? -1 : 1));
  return Array.from({ length: n }, (_, k) => {
    const x = (k + 1) / n, w = x * x * (3 - 2 * x);
    return to.map((v, i) => Math.round(from[i] * (1 - w) * (i >= 3 && i < 11 ? flip[i < 7 ? 0 : 1] : 1) + v * w));
  });
}

/**
 * One show out of several dances, strictly one after another: each plays from start to finish (very short ones repeat until they
 * last `minSeconds`), then SAMZ turns back to the front and stands for a moment before the next one begins. Moves never overlap.
 */
export function mixClips(clips: DanceClip[], minSeconds = 4): DanceClip {
  const { fps, stride } = clips[0];
  const frames: number[][] = [];
  clips.forEach((c) => {
    const at = (i: number) => c.data.slice(i * stride, (i + 1) * stride);
    const loops = Math.max(1, Math.ceil((minSeconds * fps) / c.frames));
    frames.push(...glide(STAND, at(0), 8));
    for (let k = 0; k < loops * c.frames; k++) frames.push(at(k % c.frames));
    frames.push(...glide(at(c.frames - 1), STAND, 16), STAND, STAND, STAND, STAND);
  });
  return { name: "mix", fps, stride, frames: frames.length, data: frames.flat() };
}
