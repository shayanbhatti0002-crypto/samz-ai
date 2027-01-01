/** Model error history, saved in this browser only. Raw error text is never stored. */
export type ModelLog = { time: number; provider: string; model: string; title: string; reason: string; code?: number; switchedTo?: string };

const KEY = "samz:model-logs";

const REASONS: Record<string, [string, string]> = {
  rate_limit: ["Rate limited", "Rate limit or quota reached."],
  quota: ["Quota over", "The provider quota or credits are used up."],
  timeout: ["Timed out", "The model took too long to respond."],
  server: ["Server error", "The provider server is down or overloaded."],
  network: ["Network error", "Could not connect to the provider."],
  auth: ["Key problem", "The API key is missing, invalid or not allowed."],
  invalid_model: ["Model unavailable", "Model not found or no longer available."],
  cancelled: ["Cancelled", "The request was stopped before it finished."],
};

export function getLogs(): ModelLog[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

function save(logs: ModelLog[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(logs.slice(0, 100)));
  } catch {}
}

export function addLog(provider: string, model: string, kind: string, code?: number) {
  const [title, reason] = REASONS[kind] ?? ["Failed", "The model could not complete the request."];
  save([{ time: Date.now(), provider, model, title, reason, code }, ...getLogs()]);
}

export function setSwitchedTo(name: string) {
  const [last, ...rest] = getLogs();
  if (last) save([{ ...last, switchedTo: name }, ...rest]);
}

export const clearLogs = () => save([]);
