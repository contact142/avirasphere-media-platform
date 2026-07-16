import { describe, expect, it } from "vitest";
import { angleForFrame, frameFromPointerDelta, normalizeFrame } from "./spin";

describe("spin math", () => {
  it("wraps frame indexes in either direction", () => {
    expect(normalizeFrame(64, 64)).toBe(0);
    expect(normalizeFrame(-1, 64)).toBe(63);
    expect(normalizeFrame(129, 64)).toBe(1);
  });

  it("maps a horizontal drag to deterministic frame movement", () => {
    expect(frameFromPointerDelta(10, 80, 640, 64)).toBe(2);
    expect(frameFromPointerDelta(2, 40, 640, 64)).toBe(62);
  });

  it("maps a quarter rotation to pi over two", () => {
    expect(angleForFrame(16, 64)).toBeCloseTo(Math.PI / 2);
  });
});

