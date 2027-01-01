/** Code SAMZ wrote that can run right in the chat: a web page, a game, an SVG drawing. */
export function isRunnable(lang: string, code: string): boolean {
  const l = lang.toLowerCase();
  return /^(html?|svg)$/.test(l) || (!/^(jsx|tsx|vue|php)$/.test(l) && /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype html|html[\s>])/i.test(code));
}

// a sandboxed page has no storage of its own; games that save a high score would crash without this
const SHIM = `<script>(function(){try{window.localStorage.length}catch(e){var make=function(){var m={};return{getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}};Object.defineProperty(window,"localStorage",{value:make()});Object.defineProperty(window,"sessionStorage",{value:make()})}})()</script>`;

/** The document to put in the frame. The shim goes inside <head>, so the doctype stays first. */
export function livePage(code: string): string {
  const at = /<head[^>]*>/i.exec(code) ?? /<html[^>]*>/i.exec(code) ?? /<!doctype[^>]*>/i.exec(code);
  if (at) return code.slice(0, at.index + at[0].length) + SHIM + code.slice(at.index + at[0].length);
  return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">${SHIM}${code}`;
}
