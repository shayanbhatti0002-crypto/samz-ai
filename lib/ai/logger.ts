/**
 * Secure logging: provider failures are logged server-side only, with API keys
 * and credential-looking strings redacted. Nothing here is ever sent to the browser.
 */

type Sink = (line: string) => void;
let sink: Sink = (line) => console.warn(line);

export function setLogSink(s: Sink | null): void {
  sink = s ?? ((line) => console.warn(line));
}

const PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-or-[\w-]{10,}/g,
  /gsk_[\w]{10,}/g,
  /Bearer\s+[\w.~+/-]+=*/gi,
  /([?&]key=)[^&\s"']+/gi,
];

export function redact(text: string, secrets: Array<string | undefined> = []): string {
  let out = text;
  for (const p of PATTERNS) out = out.replace(p, (m, g1) => (typeof g1 === "string" ? `${g1}[redacted]` : "[redacted]"));
  for (const s of secrets) {
    if (s && s.length >= 8) out = out.split(s).join("[redacted]");
  }
  return out;
}

function envSecrets(): string[] {
  return [process.env.AI_HORDE_API_KEY, process.env.HORDE_API_KEY, process.env.GOOGLE_GEMINI_API_KEY, process.env.GEMINI_API_KEY, process.env.GOOGLE_API_KEY, process.env.OPENROUTER_API_KEY, process.env.GROQ_API_KEY].filter(
    (v): v is string => !!v,
  );
}

export function logEvent(event: string, data: Record<string, unknown>): void {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    safe[k] = typeof v === "string" ? redact(v.slice(0, 300), envSecrets()) : v;
  }
  sink(JSON.stringify({ scope: "samz-ai", event, ...safe }));
}
