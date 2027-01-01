/** Downloads a picture found on the web: only public https addresses, only real pictures, never too large. */
const OK_TYPE = /^image\/(jpeg|png|webp)$/;

/** False for addresses that could point back into the server's own network. */
export function isPublicUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/\.$/, "");
    // names only: no raw IP addresses, no local names
    return u.protocol === "https:" && !u.username && h.includes(".") && !h.includes(":") && !/^[\d.]+$/.test(h) && !/\.(local|localhost|internal|home|lan)$/i.test(h);
  } catch {
    return false;
  }
}

export async function downloadImage(url: string, signal: AbortSignal, max: number, f: typeof fetch = fetch): Promise<{ mime: string; data: Buffer } | null> {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(6_000)]);
  try {
    // redirects are followed by hand, so every address on the way is checked
    for (let hop = 0; hop < 4 && isPublicUrl(url); hop++) {
      const r = await f(url, { signal: stop, redirect: "manual", headers: { "User-Agent": "SAMZ-AI/1.0 (https://samz-ai.vercel.app)" } });
      if (r.status >= 300 && r.status < 400) {
        const next = r.headers.get("location");
        if (!next) return null;
        url = new URL(next, url).href;
        continue;
      }
      const mime = r.headers.get("content-type")?.split(";")[0] ?? "";
      if (!r.ok || !OK_TYPE.test(mime) || Number(r.headers.get("content-length") || 0) > max) return null;
      const data = Buffer.from(await r.arrayBuffer());
      return data.length > 2000 && data.length <= max ? { mime, data } : null;
    }
  } catch {
    /* this website did not give the picture: the next one is tried */
  }
  return null;
}
