import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { unsubscribeFromPush } from "../../src/lib/notifications";

afterEach(() => vi.unstubAllGlobals());

it("gives up when another tab never lets go of the push address", async () => {
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", class {});
  const stop = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(stop.signal);
  const request = vi.fn((_name: string, { signal }: LockOptions) =>
    new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))));
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: async () => ({}) } });
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  try {
    const leaving = unsubscribeFromPush("trip");
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(timeout).toHaveBeenCalledOnce();
    stop.abort(new DOMException("Too long", "TimeoutError"));
    await expect(leaving).rejects.toThrow("Too long");
  } finally {
    Reflect.deleteProperty(navigator, "serviceWorker");
    Reflect.deleteProperty(navigator, "locks");
  }
});
