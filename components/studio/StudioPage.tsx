"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import { createPicture } from "@/lib/client/image-job";
import { buildProduct, type Assets } from "@/lib/studio/products";
import { StudioScene, type Focus, type LightPreset } from "@/lib/studio/scene";
import { FONTS, MATERIALS, PATTERNS, categoryInfo, defaultSpec, validateSpec, type Category, type ProductSpec, type Slot } from "@/lib/studio/spec";
import { loadWardrobe, saveWardrobe, type Items, type Wardrobe, type Worn } from "@/lib/studio/wardrobe";
import { outfitSvg } from "@/lib/studio/outfit-icon";
import { CAPS, LOOKS, LOOK_CAPS, SHOES, capSpec, lookShoe, lookSpec, matchLook, shoeSpec, type Cap, type Look, type Shoe } from "@/lib/studio/looks";
import { downscaleToDataUrl, loadImage, readLogoFile, textureFromDataUrl } from "@/lib/studio/textures";

type Tab = "looks" | Slot | "scene";
const TABS: Array<[Tab, string]> = [["looks", "Looks"], ["top", "Tops"], ["bottom", "Pants"], ["shoes", "Shoes"], ["head", "Caps"], ["scene", "Scene"]];
const FOCUS: Record<Tab, Focus> = { looks: "full", top: "top", bottom: "bottom", shoes: "shoes", head: "head", scene: "full" };
const TOPS: Array<[Category, string]> = [["tshirt", "Tees & shirts"], ["hoodie", "Hoodies"], ["jacket", "Jackets"]];
const SWATCHES = ["#f3f4f6", "#15161b", "#8b8f98", "#c9b48f", "#6b4a32", "#5a1626", "#d13b3b", "#e58a2b", "#2f6b4f", "#9cccf0", "#2f7bff", "#16254c", "#7c4dff", "#ff8fb4"];

function Swatches({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="st-field">
      <span>{label}</span>
      <div className="st-swatches">
        {SWATCHES.map((c) => <button key={c} className={value === c ? "on" : ""} style={{ background: c }} onClick={() => onChange(c)} aria-label={`${label} ${c}`} aria-pressed={value === c} />)}
        <label className="st-custom" title="Any colour">
          +<input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} custom colour`} />
        </label>
      </div>
    </div>
  );
}
function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T | ""; options: Array<{ id: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div className="st-field">
      <span>{label}</span>
      <div className="st-chips">
        {options.map((o) => <button key={o.id} className={`st-chip ${value === o.id ? "on" : ""}`} onClick={() => onChange(o.id)} aria-pressed={value === o.id}>{o.label}</button>)}
      </div>
    </div>
  );
}
function Slider({ label, value, min = 0, max = 1, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (v: number) => void }) {
  return (
    <label className="st-slider">
      <span>{label}<b>{Math.round(((value - min) / (max - min)) * 100)}%</b></span>
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </label>
  );
}

export default function StudioPage({ onExit }: { onExit: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<StudioScene | null>(null);
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<Items>({});
  const [worn, setWorn] = useState<Worn>({});
  const [topType, setTopType] = useState<Category>("tshirt");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoTex, setLogoTex] = useState<THREE.Texture | null>(null);
  const [aiUrl, setAiUrl] = useState<string | null>(null);
  const [aiTex, setAiTex] = useState<THREE.Texture | null>(null);
  const [tab, setTab] = useState<Tab>("looks");
  const [light, setLight] = useState<LightPreset>("studio");
  const [exposure, setExposure] = useState(1);
  const [envI, setEnvI] = useState(1);
  const [spin, setSpin] = useState(false);
  const [brief, setBrief] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [busy, setBusy] = useState<"" | "design" | "pattern">("");
  const [pct, setPct] = useState(0);
  const [note, setNote] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const pending = useRef<Wardrobe | null>(null);

  const slot: Slot | null = tab === "top" || tab === "bottom" || tab === "shoes" || tab === "head" ? tab : null;
  const active: Category = tab === "bottom" ? "pants" : tab === "shoes" ? "sneaker" : tab === "head" ? "cap" : topType;
  const info = categoryInfo(active);
  const spec = useMemo(() => items[active] ?? defaultSpec(active), [items, active]);
  const isWorn = !!slot && worn[slot] === active;

  // ---- scene lifecycle -------------------------------------------------------------------------
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let s: StudioScene;
    try {
      s = new StudioScene(el, (m) => setNote(m));
    } catch {
      setNote("Your browser could not start WebGL, so the 3D studio can't run here.");
      return;
    }
    sceneRef.current = s;
    setReady(true);
    return () => {
      s.dispose();
      sceneRef.current = null;
    };
  }, []);

  // restore the last session
  useEffect(() => {
    const saved = loadWardrobe();
    if (saved) {
      setItems(saved.items);
      setWorn(saved.worn);
      if (saved.worn.top) setTopType(saved.worn.top);
      setLogoUrl(saved.logo);
      setAiUrl(saved.ai);
    }
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    pending.current = { items, worn, active, logo: logoUrl, ai: aiUrl };
    const t = setTimeout(() => saveWardrobe(pending.current!), 400);
    return () => clearTimeout(t);
  }, [hydrated, items, worn, active, logoUrl, aiUrl]);
  // leaving for chat / SoulTalk right after a change must not lose it
  useEffect(() => () => { if (pending.current) saveWardrobe(pending.current); }, []);

  // textures from the uploaded logo / AI pattern
  useEffect(() => {
    let dead = false;
    let made: THREE.Texture | null = null;
    if (!logoUrl) { setLogoTex(null); return; }
    textureFromDataUrl(logoUrl).then((t) => { if (dead) t.dispose(); else { made = t; setLogoTex(t); } }).catch(() => setNote("That logo could not be loaded."));
    return () => { dead = true; made?.dispose(); };
  }, [logoUrl]);
  useEffect(() => {
    let dead = false;
    let made: THREE.Texture | null = null;
    if (!aiUrl) { setAiTex(null); return; }
    textureFromDataUrl(aiUrl, true).then((t) => { if (dead) t.dispose(); else { made = t; setAiTex(t); } }).catch(() => setNote("That pattern could not be loaded."));
    return () => { dead = true; made?.dispose(); };
  }, [aiUrl]);

  // ---- push state into the 3D scene ------------------------------------------------------------
  useEffect(() => {
    const s = sceneRef.current;
    if (!s || !ready) return;
    const raf = requestAnimationFrame(() => {
      const assets: Assets = { logo: logoTex, aiTexture: aiTex };
      try {
        s.showCharacter((Object.values(worn) as Category[]).map((c) => buildProduct(items[c] ?? defaultSpec(c), assets)));
      } catch (e) {
        setNote(`Could not build this item (${e instanceof Error ? e.message : "unknown error"}).`);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [ready, items, worn, logoTex, aiTex]);

  useEffect(() => { sceneRef.current?.focus(FOCUS[tab]); }, [ready, tab]);
  useEffect(() => { sceneRef.current?.setLighting(light, exposure, envI); }, [ready, light, exposure, envI]);
  useEffect(() => { sceneRef.current?.setAutoRotate(spin); }, [ready, spin]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 4000);
    return () => clearTimeout(t);
  }, [note]);

  // ---- edits -----------------------------------------------------------------------------------
  const putOn = (c: Category) => setWorn((w) => ({ ...w, [categoryInfo(c).slot]: c }));
  /** Changing anything about a garment also puts it on, so the change is always visible. */
  const edit = (fn: (s: ProductSpec) => ProductSpec) => {
    setItems((it) => ({ ...it, [active]: validateSpec(fn(it[active] ?? defaultSpec(active)), active) }));
    putOn(active);
  };
  const setColor = (key: keyof ProductSpec["colors"]) => (v: string) => edit((s) => ({ ...s, colors: { ...s.colors, [key]: v } }));
  const takeOff = (s: Slot) => setWorn((w) => { const n = { ...w }; delete n[s]; return n; });

  const onLogo = async (file: File | undefined) => {
    if (!file) return;
    try {
      setLogoUrl(await readLogoFile(file));
      edit((s) => ({ ...s, logo: { ...s.logo, show: true } }));
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That image could not be used.");
    }
  };
  const useSamzLogo = async () => {
    try {
      setLogoUrl(downscaleToDataUrl(await loadImage("/samz-logo.png")));
      edit((s) => ({ ...s, logo: { ...s.logo, show: true } }));
    } catch {
      setNote("The SAMZ logo could not be loaded.");
    }
  };

  const wearLook = (look: Look) => {
    const t = lookSpec(look.top), b = lookSpec(look.bottom);
    setAiUrl(null);
    setItems((it) => ({ ...it, [t.category]: t, [b.category]: b }));
    // every outfit comes with matching shoes
    setItems((it) => ({ ...it, sneaker: shoeSpec(lookShoe(look.id)) }));
    setWorn((w) => ({ ...w, top: t.category, bottom: b.category, shoes: "sneaker" }));
    const hat = CAPS.find((x) => x.id === LOOK_CAPS[look.id]);
    if (hat) {
      setItems((it) => ({ ...it, cap: capSpec(hat) }));
      setWorn((w) => ({ ...w, head: "cap" }));
    } else takeOff("head");
    setTopType(t.category);
  };
  const wearShoe = (x: Shoe) => {
    setItems((it) => ({ ...it, sneaker: shoeSpec(x) }));
    setWorn((w) => ({ ...w, shoes: "sneaker" }));
  };
  const isCap = (x: Cap) => worn.head === "cap" && items.cap?.style === x.style && items.cap.colors.primary === x.crown && items.cap.colors.secondary === x.brim;
  /** Tapping the cap being worn takes it off again. */
  const wearCap = (x: Cap) => {
    if (isCap(x)) return takeOff("head");
    setItems((it) => ({ ...it, cap: capSpec(x) }));
    setWorn((w) => ({ ...w, head: "cap" }));
  };
  const capCards = (
    <div className="st-grid">
      {CAPS.map((x) => (
        <button key={x.id} className={`st-card ${isCap(x) ? "on" : ""}`} onClick={() => wearCap(x)} aria-pressed={isCap(x)}>
          <svg viewBox="0 0 50 40" aria-hidden>
            <path d="M9 27C9 14 16 8 26 8s15 8 15 19Z" fill={x.crown} />
            <path d="M24 27c10-3 20-1 24 5-8 1-18 0-24-5Z" fill={x.brim} />
            <path d="M28 15q-6-2-5 2t5 4q3 4-4 3" fill="none" stroke={x.logo} strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span>{x.label}</span>
        </button>
      ))}
    </div>
  );
  const isShoe = (x: Shoe) => worn.shoes === "sneaker" && items.sneaker?.style === x.style && items.sneaker.colors.primary === x.upper && items.sneaker.colors.secondary === x.side;
  const shoeIcon = (x: Shoe) => (
    <g>
      <path d="M6 8h11l5 8 16 5c5 1 6 4 6 7H6Z" fill={x.upper} />
      <path d="M9 19c8 4 15 4 24 2l-2 5H9Z" fill={x.side} />
      <path d="M6 28h38v2c0 3-2 4-4 4H10c-3 0-4-2-4-4Z" fill={x.sole} />
    </g>
  );
  const isLook = (l: Look) => {
    const match = (p: Look["top"]) => {
      const it = items[p.category];
      return worn[categoryInfo(p.category).slot] === p.category && it?.style === p.style && it.colors.primary === p.color;
    };
    return match(l.top) && match(l.bottom);
  };

  const designWithAi = async () => {
    const text = brief.trim();
    if (text.length < 3 || busy) return;
    const look = matchLook(text);
    if (look) return wearLook(look);
    setBusy("design");
    setNote("");
    try {
      const res = await fetch("/api/studio/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief: text, category: active }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.spec) throw new Error(data.error || "The designer is busy right now.");
      const next = validateSpec(data.spec, active);
      setItems((it) => ({ ...it, [next.category]: next }));
      putOn(next.category);
      if (categoryInfo(next.category).slot === "top") setTopType(next.category);
      setNote(data.source === "ai" ? `Designed “${next.name}”.` : "AI was unavailable, so this was built from the keywords in your description.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "The designer could not answer.");
    } finally {
      setBusy("");
    }
  };

  const makePattern = async () => {
    const t = aiPrompt.trim();
    if (t.length < 3 || busy) return;
    const ctl = new AbortController();
    abortRef.current = ctl;
    setBusy("pattern");
    setPct(0);
    setNote("");
    try {
      const img = await createPicture([{ role: "user", content: `Create a seamless repeating fabric pattern texture, flat top-down view, no text, no logo: ${t}` }], ctl.signal, (p) => setPct(p.percent));
      setAiUrl(downscaleToDataUrl(await loadImage(`data:${img.mime};base64,${img.data}`))); // small enough to save and reuse in chat
      edit((s) => ({ ...s, pattern: "none" }));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setNote("The pattern could not be generated right now.");
    } finally {
      setBusy("");
      abortRef.current = null;
    }
  };

  // changes are stored as you go; this confirms it straight away
  const save = () => {
    const ok = saveWardrobe({ items, worn, active, logo: logoUrl, ai: aiUrl });
    setNote(ok ? "Saved. SAMZ now wears this in Chat and SoulTalk." : "Your browser blocked saving, so this outfit will be lost when you close the app.");
  };

  return (
    <div className="studio">
      <header className="st-top">
        <button className="st-icon" onClick={onExit} aria-label="Back to chat">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div className="st-title">
          <b>SAMZ Style Studio</b>
          <span>Dress your companion</span>
        </div>
        <button className="st-chip solid" onClick={save} disabled={!hydrated}>Save</button>
      </header>

      <div className="st-body">
        <section className={`st-stage light-${light}`} aria-label="3D preview of your character">
          <div ref={host} className="st-canvas" />
          <div className="st-fab">
            <button className={spin ? "on" : ""} onClick={() => setSpin((v) => !v)} aria-pressed={spin}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5" /></svg><small>360°</small></button>
            <button onClick={() => sceneRef.current?.wave()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 12V6.5a1.5 1.5 0 0 1 3 0V11V5a1.5 1.5 0 0 1 3 0v6V6.5a1.5 1.5 0 0 1 3 0V13v-2.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7c-3 0-4.5-1.5-6-4l-2.2-3.6a1.5 1.5 0 0 1 2.5-1.6L7 14" /></svg><small>Wave</small></button>
            <button onClick={() => sceneRef.current?.happy()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.400 9.400l6-.8Z" /></svg><small>Cheer</small></button>
          </div>
          {note && <div className="st-note" role="status">{note}</div>}
        </section>

        <aside className="st-panel" aria-label="Wardrobe">
          <div className="st-tabs" role="tablist">
            {TABS.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{l}</button>)}
          </div>

          <div className="st-scroll">
            {tab === "looks" && (
              <>
                <div className="st-ai">
                  <input value={brief} onChange={(e) => setBrief(e.target.value)} onKeyDown={(e) => e.key === "Enter" && designWithAi()} maxLength={600} placeholder="Describe an outfit…" aria-label="Describe an outfit for the AI designer" />
                  <button onClick={designWithAi} disabled={busy === "design" || brief.trim().length < 3}>{busy === "design" ? "…" : "Create"}</button>
                </div>
                <div className="st-grid">
                  {LOOKS.map((l) => (
                    <button key={l.id} className={`st-card look ${isLook(l) ? "on" : ""}`} style={{ ["--c" as string]: l.top.color }} title={l.prompt} onClick={() => wearLook(l)} aria-pressed={isLook(l)}>
                      <i className="st-art" aria-hidden dangerouslySetInnerHTML={{ __html: outfitSvg(l) }} />
                      <span>{l.label}</span>
                    </button>
                  ))}
                </div>
                <div className="st-head"><b>Caps</b></div>
                {capCards}
                <div className="st-head"><b>Shoes</b></div>
                <div className="st-grid">
                  {SHOES.map((x) => (
                    <button key={x.id} className={`st-card ${isShoe(x) ? "on" : ""}`} onClick={() => wearShoe(x)} aria-pressed={isShoe(x)}>
                      <svg viewBox="0 0 50 40" aria-hidden>{shoeIcon(x)}</svg>
                      <span>{x.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {slot && (
              <>
                {slot === "top" && (
                  <div className="st-seg">{TOPS.map(([id, l]) => <button key={id} className={topType === id ? "on" : ""} onClick={() => { setTopType(id); putOn(id); }}>{l}</button>)}</div>
                )}
                <div className="st-head">
                  <b>{spec.name}</b>
                  <button className={`st-chip ${isWorn ? "" : "solid"}`} onClick={() => (isWorn ? takeOff(slot) : putOn(active))}>{isWorn ? "Take off" : "Wear"}</button>
                </div>
                {slot === "head" && capCards}
                <Chips label="Style" value={spec.style} options={info.styles} onChange={(v) => edit((s) => ({ ...s, style: v }))} />
                <Swatches label="Colour" value={spec.colors.primary} onChange={setColor("primary")} />
                <Swatches label="Details" value={spec.colors.secondary} onChange={setColor("secondary")} />
                {slot === "shoes" && <Swatches label="Sole" value={spec.colors.trim} onChange={setColor("trim")} />}
                {info.params.map((p) => <Slider key={p.id} label={p.label} value={spec.params[p.id] ?? p.def} onChange={(v) => edit((s) => ({ ...s, params: { ...s.params, [p.id]: v } }))} />)}

                <details className="st-more">
                  <summary>Fabric and pattern</summary>
                  <Chips label="Material" value={spec.material} options={MATERIALS} onChange={(v) => edit((s) => ({ ...s, material: v }))} />
                  <Chips label="Pattern" value={aiUrl ? "" : spec.pattern} options={PATTERNS} onChange={(v) => { setAiUrl(null); edit((s) => ({ ...s, pattern: v })); }} />
                  {(spec.pattern !== "none" || aiTex) && <Slider label="Pattern scale" value={spec.patternScale} min={0.3} max={3} onChange={(v) => edit((s) => ({ ...s, patternScale: v }))} />}
                  <Swatches label="Accent" value={spec.colors.accent} onChange={setColor("accent")} />
                  <div className="st-field">
                    <span>AI texture (all items)</span>
                    <div className="st-ai">
                      <input value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && makePattern()} maxLength={200} placeholder="e.g. holographic foil" aria-label="Describe a texture" />
                      {busy === "pattern" ? <button onClick={() => abortRef.current?.abort()}>Stop {Math.round(pct)}%</button> : <button onClick={makePattern} disabled={aiPrompt.trim().length < 3}>Generate</button>}
                    </div>
                    {aiUrl && <button className="st-chip" onClick={() => setAiUrl(null)}>Remove AI texture</button>}
                  </div>
                  <label className="st-check"><input type="checkbox" checked={spec.glow} onChange={(e) => edit((s) => ({ ...s, glow: e.target.checked }))} /> Neon edges</label>
                </details>

                <details className="st-more">
                  <summary>Logo and text</summary>
                  <div className="st-chips">
                    <label className="st-chip st-file">Upload logo<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={(e) => { void onLogo(e.target.files?.[0]); e.target.value = ""; }} /></label>
                    <button className="st-chip" onClick={useSamzLogo}>SAMZ logo</button>
                    {logoUrl && <button className="st-chip" onClick={() => setLogoUrl(null)}>Remove</button>}
                  </div>
                  <label className="st-check"><input type="checkbox" checked={spec.logo.show} onChange={(e) => edit((s) => ({ ...s, logo: { ...s.logo, show: e.target.checked } }))} /> Show logo</label>
                  <Slider label="Logo size" value={spec.logo.scale} min={0.3} max={1.8} onChange={(v) => edit((s) => ({ ...s, logo: { ...s.logo, scale: v } }))} />
                  <input className="st-input" value={spec.text.content} maxLength={24} placeholder="Brand text" onChange={(e) => edit((s) => ({ ...s, text: { ...s.text, content: e.target.value } }))} aria-label="Brand text" />
                  <Chips label="Font" value={spec.text.font} options={FONTS} onChange={(v) => edit((s) => ({ ...s, text: { ...s.text, font: v } }))} />
                  <Swatches label="Text colour" value={spec.text.color} onChange={(v) => edit((s) => ({ ...s, text: { ...s.text, color: v } }))} />
                </details>
              </>
            )}

            {tab === "scene" && (
              <>
                <Chips label="Lighting" value={light} options={[{ id: "studio", label: "Studio" }, { id: "neon", label: "Neon night" }, { id: "daylight", label: "Daylight" }]} onChange={setLight} />
                <Slider label="Brightness" value={exposure} min={0.5} max={1.8} onChange={setExposure} />
                <Slider label="Reflections" value={envI} min={0} max={2} onChange={setEnvI} />
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
