import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
  if (typeof document !== "undefined") cleanup();
});

const gradient = { addColorStop: vi.fn() };
const context = new Proxy<Record<string, unknown>>(
  {},
  {
    get(target, property) {
      if (property === "createLinearGradient" || property === "createRadialGradient") {
        return () => gradient;
      }
      if (!(property in target)) {
        target[property as string] = vi.fn();
      }
      return target[property as string];
    },
  },
);

if (typeof HTMLCanvasElement !== "undefined") {
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: vi.fn(() => context),
  });
}

if (typeof window !== "undefined") {
  Object.defineProperty(window, "scrollTo", {
    configurable: true,
    value: vi.fn(),
  });
}
