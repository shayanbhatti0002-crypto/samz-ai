"use client";

/**
 * The one and only WebGL canvas of the robot. Loaded lazily (three.js is ~600 KB) by RobotProvider.
 *
 * Mobile / GPU budget:
 *  - frameloop="demand": nothing renders unless we ask. A tiny rAF driver asks at 24 fps while the robot is
 *    calm and 45-60 fps while it is reacting, and not at all when the tab is hidden or the robot is off-screen.
 *  - dpr capped at 1.5 on touch devices, no shadows, no post-processing, one procedural environment map.
 */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { RobotBrain } from "@/lib/robot/brain";
import { FxSystem } from "@/lib/robot/fx-system";
import { loadGlbRig } from "@/lib/robot/glb";
import { createProceduralRig, type RobotRig } from "@/lib/robot/rig";
import { createPlatform, PLATFORM_TOP } from "@/lib/robot/platform";
import { STUDIO_RINGS, STUDIO_TIERS } from "@/lib/robot/platform-spec";
import { setRobotSnapshot } from "@/lib/robot/snapshot";
import { turntable } from "@/lib/robot/turntable";
import { Outfit } from "@/lib/studio/avatar";
import { buildProduct } from "@/lib/studio/products";
import { defaultSpec, type Category } from "@/lib/studio/spec";
import { textureFromDataUrl } from "@/lib/studio/textures";
import { loadWardrobe, subscribeWardrobe } from "@/lib/studio/wardrobe";

const GLB_URL = process.env.NEXT_PUBLIC_SAMZ_ROBOT_GLB;

const isCoarse = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

const SOUL_STEP = -0.12; // keeps both shoes, toes included, inside the inner ring
const SOUL_LEGS = 1.42;
const SOUL_STANCE = 1.18; // feet a little apart
const HIP_TO_SOLE = 1.23;
const SOUL_PODIUM = 0.84; // the Studio podium, sized to fit a phone screen

function Scene({ brain, host }: { brain: RobotBrain; host: HTMLElement }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);

  const coarse = useMemo(isCoarse, []);
  const [rig, setRig] = useState<RobotRig>(() => createProceduralRig());
  const rigRef = useRef(rig);
  rigRef.current = rig;

  // frame the bust: head + torso, slightly above centre
  useEffect(() => {
    camera.position.set(0, -0.6, 11.8);
    camera.lookAt(0, -0.6, 0);
  }, [camera]);

  // optional GLB model (falls back to the procedural rig silently)
  useEffect(() => {
    if (!GLB_URL) return;
    let cancelled = false;
    loadGlbRig(GLB_URL).then((glb) => {
      if (cancelled || !glb) return;
      setRig(glb);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 3D feelings: hearts, steam, tears, sparkles ... one pooled particle system next to the robot (works with any rig)
  const [fx] = useState(() => new FxSystem());
  useEffect(() => {
    scene.add(fx.group);
    invalidate();
    return () => {
      scene.remove(fx.group);
      fx.dispose();
    };
  }, [fx, scene, invalidate]);

  // mount the active rig into the scene, inside a group the user can turn in SoulTalk
  const [spin] = useState(() => new THREE.Group());
  useEffect(() => {
    scene.add(spin);
    return () => {
      scene.remove(spin);
    };
  }, [spin, scene]);
  useEffect(() => {
    spin.add(rig.root);
    invalidate();
    return () => {
      spin.remove(rig.root);
      rig.dispose();
    };
  }, [rig, spin, invalidate]);

  // the outfit chosen in the 3D Studio, worn in chat and SoulTalk too
  const wardrobe = useSyncExternalStore(subscribeWardrobe, loadWardrobe, () => null);
  const [dressed, setDressed] = useState(0);
  useEffect(() => {
    if (!wardrobe) return;
    const outfit = new Outfit(rig.root);
    const textures: THREE.Texture[] = [];
    let cancelled = false;
    const load = async (url: string | null, repeat: boolean) => {
      if (!url) return null;
      const t = await textureFromDataUrl(url, repeat).catch(() => null);
      if (t) textures.push(t);
      return t;
    };
    void Promise.all([load(wardrobe.logo, false), load(wardrobe.ai, true)]).then(([logo, aiTexture]) => {
      if (cancelled) return textures.forEach((t) => t.dispose());
      for (const category of Object.values(wardrobe.worn) as Category[]) {
        try {
          const product = buildProduct(wardrobe.items[category] ?? defaultSpec(category), { logo, aiTexture });
          if (!outfit.wear(product)) product.dispose();
        } catch {
          /* one broken item must not take the robot down */
        }
      }
      setDressed((n) => n + 1);
      invalidate();
    });
    return () => {
      cancelled = true;
      outfit.clear();
      textures.forEach((t) => t.dispose());
      invalidate();
    };
  }, [rig, wardrobe, invalidate]);

  // procedural reflections (no network, one-time cost) -> glossy armor
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.85;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate]);

  // SoulTalk only: the platform under SAMZ's feet, with the camera pulled back a little so all of it is in the picture
  const [platform] = useState(() => {
    // the same podium as the 3D Studio (without its widest floor ring, which would be cut off here)
    const p = createPlatform(STUDIO_TIERS, STUDIO_RINGS.slice(0, -1), false);
    p.group.scale.setScalar(SOUL_PODIUM);
    p.group.position.y = PLATFORM_TOP * (1 - SOUL_PODIUM); // its top stays under the soles
    return p;
  });
  const onStage = useRef<boolean | null>(null);
  useEffect(() => {
    scene.add(platform.group);
    return () => {
      scene.remove(platform.group);
      platform.dispose();
    };
  }, [platform, scene]);

  // brain -> rig, once per rendered frame
  useFrame((_, delta) => {
    brain.update(delta);
    const dt = Math.min(delta, 0.1);
    rigRef.current.root.userData.square = !!host.closest(".soulpage");
    rigRef.current.update(brain.pose, brain.state, brain.time, dt, brain.dance);
    fx.update(dt, brain.time, brain.pose, brain.fx);
    const soul = !!host.closest(".soulpage");
    if (soul !== onStage.current) {
      onStage.current = soul;
      platform.group.visible = soul;
      if (!soul) turntable.yaw = 0; // the chat always shows SAMZ from the front
      // the stage is lit more softly and keeps colours true, so the blues don't wash out to lavender
      gl.toneMapping = soul ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
      scene.environmentIntensity = soul ? 0.5 : 0.85;
      // seen from a little above in SoulTalk, so the platform reads as a circle with SAMZ standing inside it
      camera.position.set(0, soul ? 0.8 : -0.6, soul ? 13.7 : 11.8);
      camera.lookAt(0, soul ? -0.78 : -0.6, 0);
    }
    // step SAMZ forward, from the back of the deck to its middle
    // on the stage SAMZ is slimmer and longer-legged, so the whole figure reads tall on a phone
    const robot = rigRef.current.root;
    const lift = soul ? HIP_TO_SOLE * (SOUL_LEGS - 1) : 0;
    robot.scale.set(soul ? 0.85 : 1, 1, soul ? 0.9 : 1);
    for (const side of ["L", "R"]) {
      const hip = robot.getObjectByName(`SAMZ_Hip${side}`);
      if (!hip) continue;
      hip.scale.y = soul ? SOUL_LEGS : 1;
      const x = (hip.userData.restX ??= hip.position.x) as number;
      hip.position.x = soul ? x * SOUL_STANCE : x;
    }
    robot.userData.square = soul;
    // breathing must not lift the shoes off the platform
    const bob = soul && brain.dance.weight <= 0 ? brain.pose.bob : 0;
    // ...except the happy / excited bounce, which only ever goes up from the floor
    const feeling = brain.emotionStatus.emotion;
    const hop = soul && (feeling === "excited" || feeling === "happy") ? Math.max(0, bob) : 0;
    robot.position.set(0, lift - bob + hop, soul ? SOUL_STEP : 0);
    fx.group.position.set(0, lift, soul ? SOUL_STEP : 0);
    // nothing turns by itself: SAMZ and the platform follow the user's drag, left or right only
    spin.rotation.y = platform.group.rotation.y = soul ? turntable.yaw : 0;
    if (soul) platform.update(brain.time);
  });

  // frame-rate driver (+ pause when hidden / off-screen)
  useEffect(() => {
    let raf = 0;
    let last = 0;
    let visible = true;
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting), { threshold: 0.01 }) : null;
    io?.observe(host);
    const calmFps = 24;
    const activeFps = coarse ? 45 : 60;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden || !visible) return;
      const interval = 1000 / (brain.isCalm && !fx.busy && !turntable.dragging ? calmFps : activeFps); // keep full speed until the last heart has floated away
      if (now - last < interval - 2) return;
      last = now;
      invalidate();
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
    };
  }, [brain, host, invalidate, coarse, fx]);

  // still portrait for older messages: grab one whenever the robot settles into a calm idle pose
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const capture = (attempt = 0) => {
      timer = undefined;
      if (!brain.snapshotReady && attempt < 12) {
        timer = setTimeout(() => capture(attempt + 1), 300);
        return;
      }
      try {
        fx.clear(); // the portrait must not contain leftover hearts / steam / a rain cloud
        const shownPlatform = platform.group.visible;
        platform.group.visible = false; // chat portraits show SAMZ alone
        const turned = spin.rotation.y;
        spin.rotation.y = 0; // portraits are always front-facing
        gl.render(scene, camera); // render + read in the same task, so no preserveDrawingBuffer is needed
        setRobotSnapshot(gl.domElement.toDataURL("image/png"));
        platform.group.visible = shownPlatform;
        spin.rotation.y = turned;
        invalidate();
      } catch {
        /* ignore: older messages simply keep the previous portrait */
      }
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => capture(), 900);
    };
    schedule(); // first portrait shortly after the robot appears
    const off = brain.onStateChange((s) => {
      if (s === "idle") schedule();
    });
    // SoulTalk: a portrait taken mid-emotion would show that emotion on every older message, so retake it once the robot is neutral again
    const offEmotion = brain.onEmotionChange((e) => {
      if (e.emotion === "idle") schedule();
    });
    return () => {
      off();
      offEmotion();
      if (timer) clearTimeout(timer);
    };
  }, [brain, gl, scene, camera, fx, dressed]); // a new outfit needs a new portrait

  // GPU context loss (common on mobile when the tab is backgrounded): redraw when it comes back
  useEffect(() => {
    const el = gl.domElement;
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => invalidate();
    el.addEventListener("webglcontextlost", onLost);
    el.addEventListener("webglcontextrestored", onRestored);
    return () => {
      el.removeEventListener("webglcontextlost", onLost);
      el.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [gl, invalidate]);

  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight position={[2.5, 3.5, 4]} intensity={2.2} />
      <directionalLight position={[-3, 1.5, -2.5]} intensity={2.4} color="#5aa9ff" />
      <pointLight position={[1.5, -2, 3]} intensity={14} distance={10} color="#22d3ee" />
    </>
  );
}

export default function RobotCanvas({ brain, host }: { brain: RobotBrain; host: HTMLElement }) {
  const coarse = useMemo(isCoarse, []);
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, coarse ? 1.5 : 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "low-power", stencil: false }}
      camera={{ position: [0, -0.6, 11.8], fov: 28, near: 0.5, far: 30 }}
      resize={{ scroll: false }}
      style={{ width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <Scene brain={brain} host={host} />
    </Canvas>
  );
}
