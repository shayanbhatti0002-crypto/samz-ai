import { extractImageSubject } from "./intent";

/** Words that describe the request, not the thing to show (English and Roman Urdu). */
const FILLER = new Set(
  ("a an the of for with and or to in on me my please can you make create generate draw show give want need new one some very " +
    "picture pictures image images photo photos pic pics wallpaper art design style high quality detailed attractive beautiful nice cool realistic hd 4k no text lettering " +
    "ek aik koi kuch mujhe muje mera meri hamara apni ki ke ka ko se sy sa si pr par ma mein me main hai ho ha he hoga hogi wala wali wale " +
    "bana banao banado bnao bnado banake kro karo krdo kardo kar kr do de dy dikhao dikha chahiye chaiye achi acha achha acchi pyari pyara khubsurat zabardast kohe kohi koe koy or aur na nah yar yaar bhai dusri doosri another more next phir dobara mazeed dhoond dhoondh dhund dhundh dhand dhandh dhoondo dhundo search find internet google website").split(" "),
);

/** Drawings, designs and invented scenes are made by the image model, not looked up. */
const MADE = /\b(cartoon|anime|sketch|painting|drawing|logo|poster|avatar|3d|futuristic|fantasy|imagine|wearing|riding|holding|flying|playing|eating|with|jesa|jaisa|like)\b/i;

/** The words a web photo must all match to be used instead of making one, or [] when it should be made. */
export function wantedWords(prompt: string): string[] {
  const text = prompt.replace(/^\s*generate an image:\s*/i, "");
  if (MADE.test(text)) return [];
  const words = stockQuery(extractImageSubject(text)).split(" ").filter(Boolean);
  return words.length <= 3 ? words : [];
}

/** True when the photo's title and tags name every wanted word (plurals allowed). */
export function isAbout(words: string[], photo: { title?: string; tags?: Array<{ name?: string }> }): boolean {
  const have = new Set([photo.title ?? "", ...(photo.tags ?? []).map((t) => t.name ?? "")].join(" ").toLowerCase().match(/\p{L}[\p{L}\p{N}]*/gu) ?? []);
  return words.length > 0 && words.every((w) => have.has(w) || have.has(`${w}s`) || have.has(w.replace(/s$/, "")));
}

/** The subject to search free photo libraries for: "Ek picture create kro attractive se car ke" -> "car". */
export function stockQuery(prompt: string): string {
  const words = prompt.toLowerCase().replace(/^\s*generate an image:\s*/, "").match(/\p{L}[\p{L}\p{N}-]*/gu) ?? [];
  return words.filter((w) => !FILLER.has(w)).slice(0, 4).join(" ");
}
