import { describe, expect, it } from "vitest";
import {
  clampPanoFov,
  dampVelocity,
  dragRadiansPerPixel,
  normalizedWheelDelta,
  pinchZoomFov,
  smoothingFactor,
} from "./panoControls";

describe("panorama control physics", () => {
  it("keeps zoom inside a useful panorama range", () => {
    expect(clampPanoFov(12)).toBe(30);
    expect(clampPanoFov(72)).toBe(72);
    expect(clampPanoFov(140)).toBe(95);
  });

  it("makes drag precision track the current field of view", () => {
    expect(dragRadiansPerPixel(40, 800)).toBeLessThan(dragRadiansPerPixel(80, 800));
    expect(dragRadiansPerPixel(72, 0)).toBe(dragRadiansPerPixel(72, 240));
  });

  it("normalizes mouse-wheel line and page units", () => {
    expect(normalizedWheelDelta(2, 0, 800)).toBe(2);
    expect(normalizedWheelDelta(2, 1, 800)).toBe(32);
    expect(normalizedWheelDelta(1, 2, 800)).toBe(800);
  });

  it("zooms in when a two-finger gesture spreads apart", () => {
    expect(pinchZoomFov(72, 100, 150)).toBe(48);
    expect(pinchZoomFov(72, 100, 20)).toBe(95);
  });

  it("uses frame-rate-independent damping and smoothing", () => {
    expect(dampVelocity(2, 0.5)).toBeGreaterThan(0);
    expect(dampVelocity(2, 0.5)).toBeLessThan(2);
    expect(smoothingFactor(0)).toBe(0);
    expect(smoothingFactor(0.2)).toBeGreaterThan(smoothingFactor(0.01));
  });
});
