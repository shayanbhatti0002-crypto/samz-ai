/** Illustrated thumbnail of a ready-made outfit for the Looks cards. Built only from the constant look data. */
import { lookShoe, type Look } from "./looks";

const LINE = 'stroke="#ffffff" stroke-opacity=".34" stroke-width=".8" stroke-linejoin="round"';

export function outfitSvg(look: Look): string {
  const { top, bottom } = look;
  const shoe = lookShoe(look.id);
  const samz = top.style === "samz", hood = top.category === "hoodie", coat = top.style === "coat";
  const sleeve = samz ? "#eef2fb" : top.color;
  const hem = coat ? 74 : top.style === "oversized" ? 57 : 54;
  const fill = (d: string, color: string, extra = LINE) => `<path d="${d}" fill="${color}" ${extra}/>`;
  const stroke = (d: string, color: string, w = 1) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dot = (x: number, y: number, r: number, color: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
  const out: string[] = [];

  // trousers
  const w = bottom.style === "wide" ? 6 : bottom.style === "baggy" || bottom.style === "cargo" ? 4 : bottom.style === "slim" ? 0 : 2;
  const legs = `M27 50H53L${55 + w * 0.6} ${64}L${54 + w} 86H${43}L40 62L37 86H${26 - w}L${25 - w * 0.6} 64Z`;
  out.push(fill(legs, bottom.color));
  out.push(stroke(`M40 52V61M29 55q4 3 7 1M51 55q-4 3-7 1`, bottom.trim, 0.8));
  if (bottom.style === "cargo") out.push(fill("M23 65h8v9h-8zM49 65h8v9h-8z", bottom.color, `stroke="${bottom.trim}" stroke-width="1"`));
  if (bottom.glow) out.push(stroke(`M26.5 53L24 66L27 85M53.5 53L56 66L53 85`, bottom.accent ?? bottom.trim, 1.2));

  // shoes
  for (const [x, dir] of [[31, -1], [49, 1]]) {
    out.push(`<g transform="translate(${x} 85) scale(${dir} 1)">`,
      fill("M-6 0H4L6 3L11 5Q13 6 13 8H-7Z", shoe.upper, ""), fill("M-6 3L3 5L11 5.5L10 7L-6 6Z", shoe.side, ""),
      `<rect x="-8" y="8" width="22" height="3.4" rx="1.7" fill="${shoe.glow ? shoe.accent : shoe.sole}"/>`, "</g>");
  }

  // sleeves (always full length) and body
  if (hood) out.push(fill("M29 16Q30 4 40 4T51 16L46 20H34Z", top.color));
  out.push(fill("M27 16Q19 17 17 24L11 49L19 51.5L27 30Z", sleeve), fill("M53 16Q61 17 63 24L69 49L61 51.5L53 30Z", sleeve));
  out.push(fill("M11.8 45.8L20 48.3L19 51.5L11 49ZM68.2 45.8L60 48.3L61 51.5L69 49Z", samz ? top.color : top.trim, ""));
  const body = coat ? `M27 16L35 14H45L53 16L54 40L58 ${hem}H22L26 40Z` : `M27 16L35 14H45L53 16L55 ${hem}H25Z`;
  out.push(fill(body, top.color));

  if (samz) {
    out.push(fill("M27 16L35 14H45L53 16L53.3 21H26.7Z", "#eef2fb", ""));
    out.push(stroke(`M26.7 21.4H53.3M25.6 ${hem - 4}H54.4M31 38l-3 8M49 38l3 8M13 36l8 2.5M67 36l-8 2.5`, top.accent ?? "#35b4ff", 1.3));
    out.push(dot(48, 29, 4.6, "#0636c0"), `<text x="48" y="31.4" text-anchor="middle" font-size="6.6" font-weight="800" fill="#fff" font-family="sans-serif">S</text>`);
    out.push(stroke(`M40 18V${hem - 4}`, "#dfe7f7", 1.4));
  }
  if (hood) {
    out.push(stroke("M33 15Q40 23 47 15", samz ? "#0636c0" : top.trim, 3));
    out.push(stroke("M37 20v12M43 20v12", "#f4f6fb", 1), dot(37, 33, 1.1, "#cfd8ea"), dot(43, 33, 1.1, "#cfd8ea"));
    if (!samz) out.push(stroke(`M32 ${hem - 6}l3-9h10l3 9Z`, top.trim, 1.1));
    out.push(fill(`M25.1 ${hem - 4}H54.9L55 ${hem}H25Z`, samz ? "#0636c0" : top.trim, ""));
  } else if (coat) {
    out.push(fill("M35 14L40 34L45 14Z", "#05060a", ""), stroke("M35 14L40 34L45 14M35 14l-4 12 5 3M45 14l4 12-5 3", top.trim, 1.1));
    out.push(stroke(`M40 34V${hem - 1}M28 52h7M45 52h7`, top.trim, 1), dot(37, 42, 1.3, "#9aa0ad"), dot(37, 50, 1.3, "#9aa0ad"), dot(37, 58, 1.3, "#9aa0ad"));
  } else if (top.style === "polo" || top.style === "shirt") {
    out.push(fill("M35 14L40 20L35 23L31 16ZM45 14L40 20L45 23L49 16Z", top.style === "polo" ? top.trim : top.color));
    const end = top.style === "polo" ? 33 : hem - 1;
    out.push(stroke(`M38 21V${end}M42 21V${end}`, top.trim, 0.8));
    for (let y = 24; y < end; y += top.style === "polo" ? 4.5 : 7) out.push(dot(40, y, 1, "#f3f4f6"));
    if (top.style === "shirt") out.push(stroke("M29 27h7v6l-3.5 2-3.5-2Z", top.trim, 0.9));
  } else {
    out.push(stroke("M34 14.5Q40 21 46 14.5", top.trim, 2.4), stroke(`M26 ${hem - 2.5}H54`, top.trim, 0.8));
  }
  if (top.style === "street" || top.style === "slash") {
    out.push(stroke("M26.5 47L53 27", top.second!, 6), stroke("M26.8 52L53.6 32", top.trim, 1.6), stroke("M26.4 43.5L52.8 23.5", top.trim, 1));
    if (top.style === "street") out.push(stroke("M13.5 41l8 2.6M66.5 41l-8 2.6", top.second!, 5));
  }
  if (top.style === "flannel") {
    out.push(stroke(`M29 17V${hem - 1}M34 16V${hem - 1}M46 16V${hem - 1}M51 17V${hem - 1}M26 27H54M26 38H54M26 49H54`, top.second!, 1.7));
    out.push(fill(`M36 15H44L45 ${hem}H35Z`, top.trim, ""), fill("M36 14L40 20L35 23L32 16ZM44 14L40 20L45 23L48 16Z", top.color));
  }
  if (top.accent && !["samz", "flannel", "street", "slash", "shirt", "coat"].includes(top.style)) out.push(stroke("M29 36H51", top.accent, 2), dot(47, 28, 2.6, top.accent));
  // one soft light from the left, so the cloth reads as rounded
  out.push(`<path d="${body}" fill="url(#shade-${look.id})"/>`);
  const shade = `<defs><linearGradient id="shade-${look.id}" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient></defs>`;
  return `<svg viewBox="6 0 68 100" xmlns="http://www.w3.org/2000/svg">${shade}<ellipse cx="40" cy="97" rx="24" ry="2.6" fill="#000" opacity=".35"/>${out.join("")}</svg>`;
}
