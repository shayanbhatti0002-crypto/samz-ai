/**
 * The robot's "Pose": a plain bag of numbers a renderer reads every frame. It lives in its own file so the
 * brain, the emotion mapper and the renderers can all share it without importing each other.
 * (lib/robot/brain.ts re-exports everything here, so existing imports keep working.)
 */

/** Everything a renderer needs for one frame. Angles are radians, other values are mostly 0..1. */
export interface Pose {
  // ---- eyes ----
  eyeOpen: number; //   base lid opening (1 = wide open, ~0.8 = relaxed)
  blink: number; //     0 = open, 1 = closed (driven by the blink scheduler, never smoothed)
  eyeSmile: number; //  0 = round open eyes (default), 1 = happy "^ ^" arcs
  eyeLower: number; //  lower-lid raise: relaxed / focused squint
  eyeWide: number; //   surprise / excitement widening
  eyeTilt: number; //   -1 focused (inner ends down) .. +1 worried (inner ends up)
  eyeAsym: number; //   -1..1 confused: one eye larger than the other
  eyeWarm: number; //   0 = normal cyan/blue glow .. 1 = warm rose glow (love, shyness, tenderness)
  wink: number; //     0..1 closes ONE eye (the viewer's right) - a playful wink
  gazeX: number; //     -1 (viewer's left) .. +1 (viewer's right)
  gazeY: number; //     -1 down .. +1 up
  glow: number; //      0.5 dim .. 1.7 bright (eyes + headphone rings)
  // ---- head & body ----
  headPitch: number; // + = looking down
  headYaw: number; //   + = turning to viewer's right
  headRoll: number;
  bodyYaw: number;
  bodyLean: number; //  sideways lean (roll)
  bodyPitch: number; // + = leaning forward, - = leaning back
  bob: number; //       vertical float offset (world units)
  breath: number; //    0..1 breathing phase
  phones: number; //    headphone sway (radians)
  voice: number; //     0..1 speech energy (drives talk gestures, glow flicker and headphone sway while speaking)
  // ---- arm gesture weights (the rig blends joint presets by these) ----
  rChin: number; //     right hand to chin (thinking)
  rTalk: number; //     small speaking gestures
  rThumb: number; //    thumbs-up
  rWave: number; //     wave hello
  rCheer: number; //    arm up, excited
  lTalk: number;
  lCheer: number;
  rHeart: number; //    right hand resting on the chest (affection)
  open: number; //      both arms gently open (welcoming / caring)
  front: number; //     both hands together in front (shy / fidgeting)
  firm: number; //      both arms down and firm, hands closed (serious / angry)
  droop: number; //     both arms hang limp (sad / tired)
  // ---- FX look: colour mood, special eye shapes and body effects (see fx-spec.ts / palette.ts) ----
  fxRed: number; //     0..1 the glow (eyes, rings, aura, chest core) turns RED (anger)
  fxGreen: number; //   0..1 acid green (jealousy, disgust); a small amount = calm teal
  fxViolet: number; //  0..1 violet (playful mischief, confusion, fear)
  fxGold: number; //    0..1 golden (pride, gratitude, warmth)
  fxDusk: number; //    0..1 deep blue-grey dusk (sadness, loneliness, tiredness)
  eyeHeart: number; //  0..1 eyes become beating hearts (love)
  eyeStar: number; //   0..1 eyes become twinkling stars (excitement, awe)
  eyeTear: number; //   0..1 tears well up and run down the visor
  blush: number; //     0..1 glowing blush marks under the eyes (shy / embarrassed / love)
  pulse: number; //     0..1 heartbeat of the chest core (love, anger, fear)
  shake: number; //     0..1 trembling of the whole body (rage, fear, sobbing)
  // ---- mouth (drawn on the visor): feelings and speech show on the face ----
  mouthShow: number; // 0..1 how visible the mouth is (it also appears by itself while speaking)
  mouthCurve: number; // -1 frown .. +1 big smile
  mouthOpen: number; // 0 closed .. 1 wide open ("O", shout, laugh); speech adds to it (lip-sync)
  mouthGrit: number; // 0..1 clenched teeth (anger, pain)
}

export const REST_POSE: Readonly<Pose> = {
  eyeOpen: 1, blink: 0, eyeSmile: 0, eyeLower: 0, eyeWide: 0, eyeTilt: 0, eyeAsym: 0, eyeWarm: 0, wink: 0, gazeX: 0, gazeY: 0.04, glow: 1,
  headPitch: 0, headYaw: 0, headRoll: 0, bodyYaw: 0, bodyLean: 0, bodyPitch: 0, bob: 0, breath: 0.5, phones: 0, voice: 0,
  rChin: 0, rTalk: 0, rThumb: 0, rWave: 0, rCheer: 0, lTalk: 0, lCheer: 0, rHeart: 0, open: 0, front: 0, firm: 0, droop: 0,
  fxRed: 0, fxGreen: 0, fxViolet: 0, fxGold: 0, fxDusk: 0, eyeHeart: 0, eyeStar: 0, eyeTear: 0, blush: 0, pulse: 0, shake: 0,
  mouthShow: 0, mouthCurve: 0, mouthOpen: 0, mouthGrit: 0,
};

export const POSE_KEYS = Object.keys(REST_POSE) as Array<keyof Pose>;
