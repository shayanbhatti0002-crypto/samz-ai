"use client";
/**
 * Mounting outfits on the robot rig. Dressing never edits the robot's own meshes: garments are added as children of its joints and
 * removed again on undress; covered parts are only hidden, and shown again afterwards.
 */
import type * as THREE from "three";
import type { Mount, Product } from "./products";
import { categoryInfo, type Slot } from "./spec";

interface Applied { slot: Slot; objects: THREE.Object3D[]; hide: string[]; product: Product }

/** Holds the outfit currently mounted on one skeleton. */
export class Outfit {
  private applied = new Map<Slot, Applied>();
  private hidden: THREE.Object3D[] = [];
  constructor(private readonly root: THREE.Object3D) {}

  /** Shows everything this outfit had hidden, then hides what the items worn now cover. */
  private sync() {
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    const names = new Set([...this.applied.values()].flatMap((a) => a.hide));
    this.root.traverse((o) => { if (names.has(o.name) && o.visible) { o.visible = false; this.hidden.push(o); } });
  }

  private find(name: string) { return this.root.getObjectByName(name) ?? null; }

  /** Mounts `product` in its slot, replacing whatever was there. Returns false if a joint is missing (nothing is changed then). */
  wear(product: Product): boolean {
    const slot = categoryInfo(product.spec.category).slot;
    if (!slot) return false;
    const parents = product.mounts.map((m) => this.find(m.node));
    if (parents.some((p) => !p)) return false;
    this.remove(slot);
    const objects: THREE.Object3D[] = [];
    const hide: string[] = [];
    product.mounts.forEach((m, i) => {
      parents[i]!.add(m.object);
      objects.push(m.object);
      hide.push(...(m.hide ?? []));
    });
    this.applied.set(slot, { slot, objects, hide, product });
    this.sync();
    return true;
  }

  remove(slot: Slot) {
    const a = this.applied.get(slot);
    if (!a) return;
    for (const o of a.objects) o.removeFromParent();
    a.product.dispose();
    this.applied.delete(slot);
    this.sync();
  }

  has(slot: Slot) { return this.applied.has(slot); }
  clear() { for (const s of [...this.applied.keys()]) this.remove(s); }
  /** Neon edges on/off without rebuilding. */
  setGlow(on: boolean) { for (const a of this.applied.values()) for (const o of a.objects) o.traverse((c) => { if (c.userData.glow) c.visible = on; }); }
}
