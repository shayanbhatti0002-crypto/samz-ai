/**
 * Tiny external store holding the latest still portrait of the robot (data URL).
 * Older assistant messages show this image instead of a live 3D canvas, so the page only ever needs
 * ONE WebGL context no matter how long the conversation is.
 */
let current: string | null = null;
const subs = new Set<() => void>();

export const getRobotSnapshot = (): string | null => current;

export function subscribeRobotSnapshot(cb: () => void): () => void {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

export function setRobotSnapshot(url: string | null): void {
  if (url === current) return;
  current = url;
  subs.forEach((f) => f());
}
