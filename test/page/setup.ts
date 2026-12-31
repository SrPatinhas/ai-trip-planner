import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

let width = 1440;
const listeners = new Set<() => void>();

/** Sets the width that media queries see. After rendering, call it inside `act`. */
export const setWidth = (pixels: number) => {
  width = pixels;
  window.innerWidth = pixels;
  listeners.forEach((listener) => listener());
};

beforeEach(() => {
  listeners.clear();
  setWidth(1440);
  localStorage.clear();
  // jsdom has no layout, so it has no media queries either. The app only asks for a minimum width in rem.
  window.matchMedia = vi.fn((query: string) => ({
    // A page asks again after each change, so the answer is never old.
    matches: width >= Number(/min-width: ([\d.]+)rem/.exec(query)?.[1] ?? Infinity) * 16,
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia;
});

afterEach(cleanup);
