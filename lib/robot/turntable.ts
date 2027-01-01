/** SoulTalk's turntable: SAMZ and the platform stand still and turn left or right only while the user drags. */
export const turntable = { yaw: 0, dragging: false };

/** Radians per pixel: a drag across a phone screen is a little more than half a turn. */
export const DRAG_SPEED = 0.011;

export function turnBy(dx: number): void {
  turntable.yaw = (turntable.yaw + dx * DRAG_SPEED) % (Math.PI * 2);
}

/**
 * Turn or slap? A drag that starts low (on the platform) always turns. Higher up a quick swipe is a slap,
 * so turning starts only once the finger has stayed down longer than any slap.
 */
export function isTurnDrag(startY: number, stageHeight: number, ms: number): boolean {
  return startY > stageHeight * 0.68 || ms > 450;
}
