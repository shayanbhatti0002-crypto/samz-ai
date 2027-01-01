import { useEffect, useState } from "react";

/** How many leading characters two texts share. */
export function sharedStart(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Writes `text` out letter by letter; when the recogniser corrects itself, only the changed tail is typed again. */
export function useTyped(text: string): string {
  const [shown, setShown] = useState("");
  useEffect(() => {
    if (!text) return setShown("");
    const timer = setInterval(() => {
      setShown((now) => {
        if (now === text) {
          clearInterval(timer);
          return now;
        }
        const keep = sharedStart(now, text);
        // further behind = bigger steps, so typing never lags the voice by more than a moment
        return text.slice(0, keep + Math.max(1, Math.ceil((text.length - keep) / 12)));
      });
    }, 25);
    return () => clearInterval(timer);
  }, [text]);
  return text ? shown : "";
}
