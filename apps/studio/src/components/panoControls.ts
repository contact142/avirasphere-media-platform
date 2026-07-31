export const minimumPanoFov = 30;
export const maximumPanoFov = 95;

export function clampPanoFov(value: number): number {
  return Math.max(minimumPanoFov, Math.min(maximumPanoFov, value));
}

export function dragRadiansPerPixel(fovDegrees: number, viewportHeight: number): number {
  const height = Math.max(240, viewportHeight);
  return (clampPanoFov(fovDegrees) * Math.PI / 180) / height;
}

export function normalizedWheelDelta(deltaY: number, deltaMode: number, viewportHeight: number): number {
  if (deltaMode === 1) return deltaY * 16;
  if (deltaMode === 2) return deltaY * Math.max(240, viewportHeight);
  return deltaY;
}

export function pinchZoomFov(currentFov: number, previousDistance: number, nextDistance: number): number {
  if (previousDistance <= 0 || nextDistance <= 0) return clampPanoFov(currentFov);
  return clampPanoFov(currentFov * previousDistance / nextDistance);
}

export function dampVelocity(velocity: number, elapsedSeconds: number, damping = 6.5): number {
  return velocity * Math.exp(-damping * Math.max(0, elapsedSeconds));
}

export function smoothingFactor(elapsedSeconds: number, responsiveness = 12): number {
  return 1 - Math.exp(-responsiveness * Math.max(0, elapsedSeconds));
}
