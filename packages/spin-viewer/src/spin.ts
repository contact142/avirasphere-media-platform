export function normalizeFrame(frame: number, frameCount: number): number {
  if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
  const rounded = Math.round(frame);
  return ((rounded % frameCount) + frameCount) % frameCount;
}

export function angleForFrame(frame: number, frameCount: number): number {
  if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
  return (normalizeFrame(frame, frameCount) / frameCount) * Math.PI * 2;
}

export function frameFromPointerDelta(
  startFrame: number,
  deltaX: number,
  viewportWidth: number,
  frameCount: number,
): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0 || frameCount <= 0) {
    return normalizeFrame(startFrame, frameCount);
  }

  const pixelsPerFrame = Math.max(4, viewportWidth / frameCount);
  return normalizeFrame(startFrame - Math.round(deltaX / pixelsPerFrame), frameCount);
}

