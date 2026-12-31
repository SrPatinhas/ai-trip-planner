import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

let width = 1440;

/** Sets the width that media queries see. Call it before rendering. */
export const setWidth = (pixels: number) => {
  width = pixels;
  window.innerWidth = pixels;
};

beforeEach(() => {
  setWidth(1440);
  localStorage.clear();
  // jsdom has no layout, so it has no media queries either. The app only asks for a minimum width in rem.
  window.matchMedia = vi.fn((query: string) => ({
    matches: width >= Number(/min-width: ([\d.]+)rem/.exec(query)?.[1] ?? Infinity) * 16,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(cleanup);
