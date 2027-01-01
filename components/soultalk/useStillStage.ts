import { useEffect, useRef } from "react";

/**
 * Keeps SAMZ exactly where he is when the phone keyboard opens. The page remembers its height without the keyboard
 * (--soul-full) and the stage and background are sized from that, so only the message panel moves up, over them.
 */
export function useStillStage() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = ref.current;
    if (!page || typeof ResizeObserver === "undefined") return;
    let width = 0;
    let full = 0;
    const measure = () => {
      if (page.clientWidth !== width) {
        width = page.clientWidth; // rotated or resized: start again
        full = 0;
      }
      // touch screens keep the height from before the keyboard; with a mouse, a resized window is a real resize
      full = window.matchMedia("(pointer: coarse)").matches ? Math.max(full, page.clientHeight) : page.clientHeight;
      page.style.setProperty("--soul-full", `${full}px`);
      page.style.setProperty("--soul-top", `${page.querySelector<HTMLElement>(".soulpage-top")?.offsetHeight ?? 68}px`);
      page.toggleAttribute("data-keyboard", full - page.clientHeight > 150);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(page);
    measure();
    return () => watch.disconnect();
  }, []);
  return ref;
}
