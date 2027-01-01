/**
 * Body language for each fine-grained human feeling (nuance). The 3D robot has no mouth, so a feeling is shown with
 * eye shape / gaze / colour, head and body posture, arm gestures and small repeating motions (sobbing shoulders,
 * laughing shakes, nervous glances ...). `set` = target pose at 100 % intensity (blended in by intensity),
 * `osc` = extra oscillation [pose key, amplitude, Hz, |sin| bounce?]. Pure data, validated by the tests.
 */
import type { Pose } from "./pose";
import type { NuanceName } from "./nuances";

export interface NuanceMotion {
  set: Partial<Pose>;
  osc?: ReadonlyArray<readonly [keyof Pose, number, number, boolean?]>;
}

export const NUANCE_MOTION: Readonly<Record<NuanceName, NuanceMotion>> = {
  // love & warmth
  affectionate: { set: { eyeWarm: 0.9, eyeSmile: 0.7, glow: 1.25, headRoll: 0.12, rHeart: 1, bodyPitch: 0.03 }, osc: [["headRoll", 0.02, 0.5]] },
  adoring: { set: { eyeWarm: 1, eyeSmile: 1, glow: 1.35, headRoll: 0.16, headPitch: 0.05, rHeart: 1, front: 0.3 }, osc: [["bob", 0.01, 0.8]] },
  longing: { set: { eyeWarm: 0.6, eyeOpen: 0.8, eyeTilt: 0.6, gazeY: 0.4, gazeX: 0.3, headPitch: -0.05, headRoll: -0.08, glow: 0.85, rHeart: 0.8 } },
  grateful: { set: { eyeWarm: 0.6, eyeSmile: 0.5, rHeart: 1, headPitch: 0.12, bodyPitch: 0.05, glow: 1.2 } },
  sympathetic: { set: { eyeTilt: 0.7, eyeWarm: 0.4, headRoll: 0.15, open: 0.7, bodyPitch: 0.06, glow: 0.95 } },
  protective: { set: { eyeTilt: -0.2, open: 0.9, bodyPitch: 0.04, glow: 1.2, headPitch: -0.03 } },
  nostalgic: { set: { gazeY: 0.5, gazeX: -0.4, eyeSmile: 0.4, eyeTilt: 0.4, glow: 0.9, headRoll: 0.08, headPitch: -0.05 } },
  // joy
  joyful: { set: { eyeSmile: 1, glow: 1.55, headRoll: 0.1 }, osc: [["bob", 0.04, 2.6, true]] },
  delighted: { set: { eyeSmile: 1, eyeWide: 0.4, glow: 1.6, rCheer: 0.5, lCheer: 0.5 }, osc: [["bob", 0.045, 3, true]] },
  amused: { set: { eyeSmile: 1, headRoll: 0.08, glow: 1.4 }, osc: [["bodyPitch", 0.02, 4.5], ["headPitch", 0.03, 4.5]] },
  laughing: { set: { eyeSmile: 1, glow: 1.6, headPitch: -0.14, lTalk: 0.5 }, osc: [["bob", 0.045, 5.5, true], ["bodyPitch", 0.035, 5.5], ["headPitch", 0.05, 6], ["phones", 0.08, 6]] },
  proud: { set: { eyeSmile: 0.6, eyeOpen: 1, headPitch: -0.1, bodyPitch: -0.06, glow: 1.4, rHeart: 0.7 } },
  relieved: { set: { eyeOpen: 0.7, eyeSmile: 0.5, eyeLower: 0.3, bodyPitch: 0.05, headPitch: 0.1, glow: 1.1, droop: 0.4 }, osc: [["bodyPitch", 0.03, 0.3]] },
  hopeful: { set: { gazeY: 0.6, eyeWide: 0.3, eyeTilt: 0.4, eyeSmile: 0.3, glow: 1.3, front: 0.7, headPitch: -0.08 } },
  ecstatic: { set: { eyeSmile: 1, eyeWide: 0.5, glow: 1.7, rCheer: 1, lCheer: 1 }, osc: [["bob", 0.07, 3.2, true], ["headRoll", 0.08, 2]] },
  eager: { set: { eyeWide: 0.5, glow: 1.4, bodyPitch: 0.1, headPitch: -0.04, rTalk: 0.5 }, osc: [["bob", 0.02, 3, true]] },
  // sadness
  melancholy: { set: { eyeOpen: 0.75, eyeTilt: 0.7, gazeY: -0.5, gazeX: 0.2, glow: 0.7, headPitch: 0.18, droop: 0.8 }, osc: [["headPitch", 0.015, 0.2]] },
  heartbroken: { set: { eyeOpen: 0.6, eyeLower: 0.4, eyeTilt: 0.9, gazeY: -0.8, glow: 0.55, headPitch: 0.35, bodyPitch: 0.12, droop: 1, rHeart: 0.5 }, osc: [["bodyPitch", 0.012, 1.5], ["headRoll", 0.02, 0.3]] },
  crying: { set: { eyeOpen: 0.5, eyeLower: 0.5, eyeTilt: 1, gazeY: -0.8, glow: 0.6, headPitch: 0.3, bodyPitch: 0.1, front: 0.6, eyeWarm: 0.2 }, osc: [["bodyPitch", 0.03, 3.2], ["bob", 0.012, 3.2], ["headPitch", 0.03, 3.2], ["phones", 0.05, 3.2]] },
  lonely: { set: { eyeOpen: 0.7, eyeTilt: 0.6, gazeY: -0.4, gazeX: -0.5, glow: 0.65, headPitch: 0.15, bodyLean: 0.05, front: 0.6 } },
  disappointed: { set: { eyeOpen: 0.75, eyeTilt: 0.6, gazeY: -0.4, glow: 0.75, headPitch: 0.2, droop: 0.9, bodyPitch: 0.07 }, osc: [["headYaw", 0.04, 0.5]] },
  guilty: { set: { eyeOpen: 0.7, eyeTilt: 0.8, gazeY: -0.7, gazeX: 0.3, glow: 0.8, headPitch: 0.28, bodyPitch: 0.1, front: 0.9 } },
  hurt: { set: { eyeOpen: 0.7, eyeTilt: 0.9, gazeY: -0.3, gazeX: -0.4, glow: 0.7, headPitch: 0.12, headYaw: 0.18, rHeart: 0.9, droop: 0.3 } },
  grieving: { set: { eyeOpen: 0.55, eyeTilt: 0.9, gazeY: -0.9, glow: 0.5, headPitch: 0.38, bodyPitch: 0.14, droop: 1 }, osc: [["bob", 0.006, 0.2]] },
  pain: { set: { eyeOpen: 0.5, eyeLower: 0.5, eyeTilt: 0.95, gazeY: -0.4, glow: 1.2, headPitch: 0.28, bodyPitch: 0.16, rHeart: 0.9, droop: 0.4 }, osc: [["bodyPitch", 0.02, 2.4], ["headPitch", 0.03, 2.4], ["phones", 0.05, 3]] },
  sorry: { set: { eyeTilt: 0.8, eyeOpen: 0.8, gazeY: -0.3, glow: 0.9, headPitch: 0.2, bodyPitch: 0.12, front: 0.8, eyeWarm: 0.3 } },
  // anger family
  annoyed: { set: { eyeLower: 0.5, eyeTilt: -0.6, eyeOpen: 0.75, glow: 1.1, headYaw: -0.22, headRoll: -0.06, firm: 0.8, gazeX: 0.6 }, osc: [["headYaw", 0.03, 1.2]] },
  frustrated: { set: { eyeLower: 0.6, eyeTilt: -0.8, glow: 1.2, headPitch: 0.1, firm: 1, bodyPitch: 0.05 }, osc: [["headPitch", 0.05, 2], ["bodyPitch", 0.015, 2.2]] },
  furious: { set: { eyeLower: 0.7, eyeTilt: -1, glow: 1.7, headPitch: 0.12, bodyPitch: 0.12, firm: 1, eyeWarm: 0.6 }, osc: [["bodyLean", 0.015, 5], ["bob", 0.01, 6]] },
  sulking: { set: { eyeOpen: 0.7, eyeLower: 0.3, eyeTilt: -0.3, gazeX: -0.7, gazeY: -0.2, glow: 0.85, headYaw: 0.35, bodyYaw: 0.25, firm: 0.7, headPitch: 0.1 } },
  jealous: { set: { eyeLower: 0.4, eyeTilt: -0.5, eyeAsym: 0.4, gazeX: 0.8, glow: 1.15, headYaw: -0.3, bodyYaw: -0.15, firm: 0.8, eyeWarm: 0.3 }, osc: [["headYaw", 0.02, 0.8]] },
  sarcastic: { set: { eyeLower: 0.3, eyeTilt: -0.3, eyeAsym: -0.6, eyeOpen: 0.8, headRoll: 0.15, headPitch: -0.04, glow: 1.1, rTalk: 0.5, gazeY: 0.3 } },
  disgusted: { set: { eyeLower: 0.7, eyeTilt: -0.4, eyeOpen: 0.6, headYaw: 0.25, headPitch: -0.08, bodyPitch: -0.08, glow: 0.95, firm: 0.6, gazeX: -0.6 } },
  // fear & unease
  nervous: { set: { eyeWide: 0.4, gazeX: 0.5, glow: 1, front: 1, headPitch: 0.06, eyeTilt: 0.5 }, osc: [["gazeX", 0.35, 1.6], ["headRoll", 0.03, 2], ["phones", 0.05, 4]] },
  anxious: { set: { eyeWide: 0.5, eyeTilt: 0.8, glow: 0.95, front: 0.9, headPitch: 0.05, bodyPitch: 0.05 }, osc: [["gazeX", 0.25, 2], ["bob", 0.008, 5], ["phones", 0.06, 5]] },
  scared: { set: { eyeWide: 1, eyeTilt: 0.9, gazeY: 0.1, glow: 1.1, headPitch: -0.08, bodyPitch: -0.12, rCheer: 0.3, lCheer: 0.3, front: 0.6 }, osc: [["bodyLean", 0.02, 7], ["headRoll", 0.03, 7], ["phones", 0.08, 7]] },
  embarrassed: { set: { eyeWarm: 1, eyeOpen: 0.8, eyeSmile: 0.4, gazeX: 0.7, gazeY: -0.5, glow: 1.05, headPitch: 0.18, headRoll: 0.1, front: 1 }, osc: [["headRoll", 0.03, 1.5]] },
  awkward: { set: { eyeWarm: 0.4, eyeAsym: 0.3, gazeX: -0.6, glow: 1, headRoll: 0.14, front: 0.8, headPitch: 0.04, rTalk: 0.3 }, osc: [["gazeX", 0.2, 0.9]] },
  // shy / romantic / playful
  blushing: { set: { eyeWarm: 1, eyeSmile: 0.7, gazeX: 0.5, gazeY: -0.4, glow: 1.2, headPitch: 0.15, headRoll: 0.15, front: 1 }, osc: [["phones", 0.04, 2]] },
  flirty: { set: { eyeWarm: 0.8, eyeSmile: 0.6, eyeOpen: 0.8, headRoll: 0.2, headPitch: -0.03, glow: 1.3, rHeart: 0.3, bodyLean: 0.04 } },
  teasing: { set: { eyeSmile: 0.8, eyeAsym: 0.4, headRoll: 0.18, glow: 1.35, rTalk: 0.6, bodyYaw: 0.08 }, osc: [["bob", 0.02, 2.2, true], ["headRoll", 0.04, 1.5]] },
  mischievous: { set: { eyeSmile: 0.6, eyeLower: 0.3, eyeTilt: -0.3, gazeX: 0.6, headRoll: 0.15, glow: 1.3, front: 0.6, bodyPitch: 0.06 }, osc: [["headRoll", 0.03, 2.6]] },
  begging: { set: { eyeOpen: 1, eyeWide: 0.5, eyeTilt: 0.9, eyeWarm: 0.4, gazeY: 0.3, glow: 1.1, headRoll: 0.14, headPitch: 0.1, front: 1, bodyPitch: 0.07 }, osc: [["bodyPitch", 0.015, 1.8]] },
  // surprise & thought
  amazed: { set: { eyeWide: 1, eyeSmile: 0.2, gazeY: 0.3, glow: 1.5, headPitch: -0.1, open: 0.6, bodyPitch: -0.05 }, osc: [["phones", 0.03, 1]] },
  shocked: { set: { eyeWide: 1, glow: 1.3, headPitch: -0.14, bodyPitch: -0.14, rCheer: 0.4, lCheer: 0.4, gazeY: 0 } },
  skeptical: { set: { eyeLower: 0.4, eyeAsym: 0.7, eyeTilt: -0.2, headRoll: 0.14, headYaw: 0.15, glow: 1, firm: 0.4, gazeX: 0.4, eyeOpen: 0.85 } },
  thoughtful: { set: { rChin: 1, gazeY: 0.5, gazeX: 0.4, eyeLower: 0.2, headRoll: 0.1, headPitch: -0.02, glow: 1 }, osc: [["headRoll", 0.015, 0.4]] },
  determined: { set: { eyeLower: 0.3, eyeTilt: -0.5, glow: 1.35, headPitch: -0.05, bodyPitch: 0.04, firm: 1 } },
  confident: { set: { eyeSmile: 0.4, eyeOpen: 1, headPitch: -0.08, bodyPitch: -0.04, glow: 1.4, firm: 0.3, rHeart: 0.2 } },
  // low energy
  sleepy: { set: { eyeOpen: 0.35, eyeLower: 0.5, glow: 0.6, headPitch: 0.2, bodyPitch: 0.08, droop: 1 }, osc: [["headPitch", 0.08, 0.25], ["bodyPitch", 0.02, 0.25]] },
  tired: { set: { eyeOpen: 0.5, eyeLower: 0.4, glow: 0.65, headPitch: 0.2, bodyPitch: 0.1, droop: 1 }, osc: [["bob", 0.01, 0.35]] },
  overwhelmed: { set: { eyeWide: 0.4, eyeTilt: 0.9, gazeX: 0.3, glow: 0.95, headPitch: 0.1, front: 0.8, bodyPitch: 0.05 }, osc: [["headYaw", 0.06, 1.4], ["phones", 0.06, 4]] },
  serene: { set: { eyeOpen: 0.6, eyeSmile: 0.5, eyeLower: 0.4, glow: 1, headPitch: 0.04, open: 0.3 }, osc: [["bob", 0.012, 0.3]] },
};
