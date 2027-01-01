"use client";
/**
 * The Studio's WebGL stage (plain Three.js, no extra dependencies). One renderer, one character:
 * Performance: pixel ratio capped (1.5 on touch), no shadow maps (a baked contact-shadow sprite instead), no post-processing,
 * rendering paused while the tab is hidden or the stage is off-screen, and every geometry/material disposed on change.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RobotBrain } from "@/lib/robot/brain";
import { createProceduralRig, type RobotRig } from "@/lib/robot/rig";
import { Outfit } from "./avatar";
import type { Product } from "./products";
import type { Slot } from "./spec";
import { createPlatform, PLATFORM_TOP } from "@/lib/robot/platform";
import { STUDIO_RINGS, STUDIO_TIERS } from "@/lib/robot/platform-spec";
import { categoryInfo } from "./spec";

export type Focus = "full" | "top" | "bottom" | "shoes" | "head";
/** Camera target height and the half height / half width that must stay in frame. */
const FOCUS: Record<Focus, { y: number; h: number; w: number }> = { full: { y: 2.5, h: 3.45, w: 2.5 }, top: { y: 3.2, h: 2.0, w: 1.9 }, bottom: { y: 1.3, h: 1.6, w: 1.4 }, shoes: { y: 0.55, h: 1.1, w: 1.2 }, head: { y: 4.05, h: 1.45, w: 1.6 } };
export type LightPreset = "studio" | "neon" | "daylight";

const PRESETS: Record<LightPreset, { env: number; exposure: number; key: [string, number]; rim: [string, number]; fill: [string, number] }> = {
  studio: { env: 0.95, exposure: 1.05, key: ["#ffffff", 2.6], rim: ["#4f8dff", 2.4], fill: ["#22e5ff", 14] },
  neon: { env: 0.35, exposure: 1.25, key: ["#8fb8ff", 1.3], rim: ["#19d3ff", 4.6], fill: ["#2f7bff", 40] },
  daylight: { env: 1.25, exposure: 1.0, key: ["#fff1dc", 3.4], rim: ["#a9c8ff", 1.4], fill: ["#ffffff", 6] },
};
const FLOOR_Y = 0;
const coarse = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

export class StudioScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  readonly controls: OrbitControls;
  readonly brain = new RobotBrain();

  private content = new THREE.Group(); // everything that is exported / framed
  private floor = new THREE.Group();
  private podium = createPlatform(STUDIO_TIERS, STUDIO_RINGS, false);
  private turntable = new THREE.Group(); // character + podium, spun together by the 360° button
  private spinning = false;
  private dust: THREE.Points;
  private shadow: THREE.Mesh;
  private key = new THREE.DirectionalLight();
  private rim = new THREE.DirectionalLight();
  private fill = new THREE.PointLight();
  private envTex: THREE.Texture;
  private pmrem: THREE.PMREMGenerator;
  private raf = 0;
  private visible = true;
  private ro: ResizeObserver;
  private io: IntersectionObserver | null;
  private last = performance.now();
  private part: Focus = "full";
  private goal: { y: number; d: number } | null = null;
  private rig: RobotRig | null = null;
  private outfit: Outfit | null = null;
  private glow = true;
  private envIntensity = 1;
  private lost = false;

  constructor(private readonly host: HTMLElement, private readonly onNote: (m: string) => void = () => {}) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse() ? 1.5 : 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.setClearColor(0x000000, 0);
    r.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none;outline:none";
    r.domElement.setAttribute("role", "img");
    r.domElement.setAttribute("aria-label", "Interactive 3D preview. Drag left or right to rotate.");
    host.appendChild(r.domElement);

    this.pmrem = new THREE.PMREMGenerator(r);
    this.envTex = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;

    this.turntable.add(this.content, this.floor);
    this.scene.add(this.turntable);
    this.key.position.set(3, 6, 5);
    this.rim.position.set(-5, 3, -4);
    this.fill.position.set(0, 1.2, 4);
    this.fill.distance = 20;
    this.scene.add(this.key, this.rim, this.fill, new THREE.AmbientLight("#8fb2ff", 0.25));

    // the podium (same builder as SoulTalk's platform); its top is exactly floor level for the soles
    this.podium.group.position.y = FLOOR_Y - PLATFORM_TOP;
    this.floor.add(this.podium.group);
    // soft contact shadow
    const sc = document.createElement("canvas");
    sc.width = sc.height = 128;
    const g = sc.getContext("2d")!;
    const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grd.addColorStop(0, "rgba(0,0,0,0.65)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    this.shadow.position.y = FLOOR_Y + 0.004;
    this.floor.add(this.shadow);

    // drifting light dust
    const N = coarse() ? 60 : 130;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const a = Math.random() * Math.PI * 2; const rr = 1.5 + Math.random() * 4.5; pos[i * 3] = Math.cos(a) * rr; pos[i * 3 + 1] = Math.random() * 6; pos[i * 3 + 2] = Math.sin(a) * rr; }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: "#7fe8ff", size: 0.035, transparent: true, opacity: 0.7, depthWrite: false, sizeAttenuation: true }));
    this.scene.add(this.dust);

    this.camera.position.set(0, 4.8, 14); // a little from above, so the top of the podium shows
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.target.set(0, 2.5, 0);
    // left and right only: a locked height, so the podium can never tip up, slide down or show its underside
    this.controls.minPolarAngle = this.controls.maxPolarAngle = Math.atan2(14, 4.8 - 2.5);
    this.controls.enableZoom = false;

    this.setLighting("studio", 1, 1);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([e]) => (this.visible = !!e?.isIntersecting), { threshold: 0.01 }) : null;
    this.io?.observe(host);
    r.domElement.addEventListener("webglcontextlost", this.onLost);
    r.domElement.addEventListener("webglcontextrestored", this.onRestored);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; this.onNote("The 3D view lost its graphics context and will recover automatically."); };
  private onRestored = () => { this.lost = false; this.onNote(""); };

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.controls) this.focus(this.part);
  }

  setAutoRotate(on: boolean) { this.spinning = on; }

  /** Turns the stage while 360° is on; when it is switched off, eases round to face front again. */
  private spin(dt: number) {
    const t = this.turntable.rotation;
    if (this.spinning) t.y = (t.y + dt * 0.7) % (Math.PI * 2);
    else if (t.y !== 0) {
      const front = t.y > Math.PI ? Math.PI * 2 : 0;
      t.y += (front - t.y) * (1 - Math.exp(-dt * 5));
      if (Math.abs(front - t.y) < 0.01) t.y = 0;
    }
  }

  setLighting(preset: LightPreset, exposure: number, envIntensity: number) {
    const p = PRESETS[preset];
    this.renderer.toneMappingExposure = p.exposure * exposure;
    this.envIntensity = envIntensity;
    this.scene.environmentIntensity = p.env * envIntensity;
    this.key.color.set(p.key[0]); this.key.intensity = p.key[1];
    this.rim.color.set(p.rim[0]); this.rim.intensity = p.rim[1];
    this.fill.color.set(p.fill[0]); this.fill.intensity = p.fill[1];
    (this.dust.material as THREE.PointsMaterial).color.set(preset === "daylight" ? "#6aa0ff" : "#7fe8ff");
  }

  setGlow(on: boolean) {
    this.glow = on;
    this.content.traverse((o) => { if (o.userData.glow) o.visible = on; });
    this.outfit?.setGlow(on);
  }

  // ---- content management ---------------------------------------------------------------------
  private clearContent() {
    this.outfit?.clear();
    this.outfit = null;
    if (this.rig) { this.content.remove(this.rig.root); this.rig.dispose(); this.rig = null; }
  }

  /** The robot, dressed with `worn` (call again whenever an item changes). The rig itself is created once. */
  showCharacter(worn: Product[]) {
    if (!this.rig) {
      const rig = createProceduralRig();
      rig.root.traverse((o) => { if (o.renderOrder === -1) o.visible = false; }); // the flat blue aura plane looks wrong when orbiting
      rig.root.position.y = 3.26 + FLOOR_Y;
      this.content.add(rig.root);
      this.rig = rig;
      this.outfit = new Outfit(rig.root);
      this.brain.playGreeting();
      this.shadow.scale.set(2.8, 1, 2.8);
    }
    const outfit = this.outfit!;
    const slots = new Set<Slot>();
    for (const p of worn) {
      const slot = categoryInfo(p.spec.category).slot;
      slots.add(slot);
      if (!outfit.wear(p)) { p.dispose(); this.onNote("This character does not have the joints this item needs."); }
    }
    for (const s of ["top", "bottom", "shoes", "head"] as Slot[]) if (!slots.has(s)) outfit.remove(s);
    this.setGlow(this.glow);
  }

  /** Glides the camera to the whole character or to the part being edited. */
  focus(part: Focus) {
    this.part = part;
    const f = FOCUS[part];
    const vf = THREE.MathUtils.degToRad(this.camera.fov);
    const d = Math.max(f.h / Math.tan(vf / 2), f.w / (Math.tan(vf / 2) * this.camera.aspect)) * 1.06;
    this.goal = { y: f.y, d };
    this.controls.minDistance = d * 0.4;
    this.controls.maxDistance = d * 2.2;
  }

  private glide(dt: number) {
    const g = this.goal;
    if (!g) return;
    const k = 1 - Math.exp(-dt * 7);
    const offset = this.camera.position.clone().sub(this.controls.target);
    const d = offset.length() + (g.d - offset.length()) * k;
    this.controls.target.y += (g.y - this.controls.target.y) * k;
    this.camera.position.copy(this.controls.target).addScaledVector(offset.normalize(), d);
    if (Math.abs(g.d - d) < 0.02 && Math.abs(g.y - this.controls.target.y) < 0.02) this.goal = null; // hand control back to the user
  }

  wave() { this.brain.playGreeting(); }
  happy() { this.brain.playHappy(); }

  // ---- loop -------------------------------------------------------------------------------------
  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (document.hidden || !this.visible || this.lost) { this.last = now; return; }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.rig) {
      this.brain.update(dt);
      this.rig.update(this.brain.pose, this.brain.state, this.brain.time, dt, this.brain.dance);
    }
    this.spin(dt);
    this.glide(dt);
    this.podium.update(now / 1000);
    this.dust.rotation.y += dt * 0.03;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io?.disconnect();
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onLost);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.onRestored);
    this.clearContent();
    this.controls.dispose();
    this.envTex.dispose();
    this.pmrem.dispose();
    this.floor.remove(this.podium.group);
    this.podium.dispose();
    this.floor.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mt = m.material as THREE.Material | undefined; (mt as THREE.MeshBasicMaterial | undefined)?.map?.dispose(); mt?.dispose(); });
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
