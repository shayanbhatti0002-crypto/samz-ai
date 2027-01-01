/**
 * Optional: drive a real GLB/GLTF character instead of the built-in procedural robot.
 *
 * Enable with NEXT_PUBLIC_SAMZ_ROBOT_GLB=/models/samz-robot.glb (file in /public/models/).
 * If the file is missing or broken, the procedural rig is used - the app never breaks.
 *
 * Authoring contract (names are matched case-insensitively):
 *  - Skeletal animation: one AnimationClip per state, named  Idle, Greeting, Reading, Thinking, Generating,
 *    Happy, Confused, ImageGeneration. Missing clips fall back to Idle. Clips cross-fade smoothly.
 *  - Facial morph targets (on any mesh): eyesClosed, eyesHappy, eyesWide, eyesSad, eyesFocus,
 *    eyeLookLeft, eyeLookRight, eyeLookUp, eyeLookDown. The brain's blink/smile/gaze values drive them.
 *  - Optional nodes for additive look-at: SAMZ_Head (receives head pitch/yaw/roll on top of the clip).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Pose, RobotState } from "./brain";
import type { RobotRig } from "./rig";

const CLIP_FOR: Record<RobotState, string> = {
  idle: "idle",
  greeting: "greeting",
  reading: "reading",
  thinking: "thinking",
  generating: "generating",
  happy: "happy",
  confused: "confused",
  imageGeneration: "imagegeneration",
};

export async function loadGlbRig(url: string): Promise<RobotRig | null> {
  try {
    const gltf = await new GLTFLoader().loadAsync(url);
    const root = gltf.scene;
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of gltf.animations) actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
    let current: THREE.AnimationAction | null = null;
    let currentState: RobotState | null = null;

    const morphMeshes: THREE.Mesh[] = [];
    let head: THREE.Object3D | null = null;
    root.traverse((o: THREE.Object3D) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) morphMeshes.push(mesh);
      if (o.name.toLowerCase() === "samz_head") head = o;
    });
    const headNode = head as THREE.Object3D | null; // assigned inside the traverse callback
    const headRest = headNode ? headNode.rotation.clone() : null;

    const setMorph = (name: string, v: number) => {
      const key = name.toLowerCase();
      for (const m of morphMeshes) {
        for (const [n, idx] of Object.entries(m.morphTargetDictionary!)) {
          if (n.toLowerCase() === key) m.morphTargetInfluences![idx] = Math.min(1, Math.max(0, v));
        }
      }
    };

    return {
      root,
      update(p: Pose, state: RobotState, _t: number, dt: number) {
        if (state !== currentState) {
          const next = actions.get(CLIP_FOR[state]) ?? actions.get("idle") ?? null;
          if (next && next !== current) {
            next.reset().fadeIn(0.35).play();
            current?.fadeOut(0.35);
            current = next;
          }
          currentState = state;
        }
        mixer.update(dt);

        const closed = Math.max(p.blink, 1 - p.eyeOpen);
        setMorph("eyesClosed", closed);
        setMorph("eyesHappy", p.eyeSmile);
        setMorph("eyesWide", p.eyeWide);
        setMorph("eyesSad", Math.max(0, p.eyeTilt));
        setMorph("eyesFocus", Math.max(0, -p.eyeTilt, p.eyeLower));
        setMorph("eyeLookLeft", Math.max(0, -p.gazeX));
        setMorph("eyeLookRight", Math.max(0, p.gazeX));
        setMorph("eyeLookUp", Math.max(0, p.gazeY));
        setMorph("eyeLookDown", Math.max(0, -p.gazeY));

        if (headNode && headRest) {
          headNode.rotation.set(headRest.x + p.headPitch * 0.6, headRest.y + p.headYaw * 0.6, headRest.z + p.headRoll * 0.6);
        }
      },
      dispose() {
        mixer.stopAllAction();
        root.traverse((o: THREE.Object3D) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          const mat = m.material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
          else mat?.dispose();
        });
      },
    };
  } catch {
    return null;
  }
}
