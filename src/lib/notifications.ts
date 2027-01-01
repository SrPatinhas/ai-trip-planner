import { claimPush, getPushOwner, releasePush } from "./browser-id";

/** How long a deletion waits for another tab that is changing the push address. */
const WAIT_MS = 5_000;

/** All tabs share one push address, so only one of them may change it at a time. The signal ends the wait for the others. */
const oneTabAtATime = <Result>(action: () => Promise<Result>, signal?: AbortSignal): Promise<Result> =>
  navigator.locks.request("trip-planner:push", { signal }, action) as Promise<Result>;

/**
 * Asks for permission and returns this browser's push address, or null when the
 * user says no. The address then belongs to this trip.
 */
export async function subscribeToPush(publicKey: string, tripId: string): Promise<PushSubscriptionJSON | null> {
  if ((await Notification.requestPermission()) !== "granted") return null;
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  return oneTabAtATime(async () => {
    // Claim it first. If the trip is cleared from here on, its cleanup waits for this and then undoes it.
    if (!(await claimPush(tripId))) throw new Error("This browser has left the trip");
    let subscription = await pushManager.getSubscription();
    // An address that works stays. One made with an older key would be refused.
    if (subscription && !usesKey(subscription, publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    const { endpoint, keys } = subscription.toJSON();
    return { endpoint, keys };
  });
}

/**
 * Stops this browser from accepting notifications for one trip. If a new trip
 * has turned them on in the meantime, they stay on. Throws when another tab
 * takes too long, so that the page never waits without end.
 */
export async function unsubscribeFromPush(tripId: string): Promise<void> {
  if (!supportsPush()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  await oneTabAtATime(async () => {
    if ((await getPushOwner()) !== tripId) return;
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    await releasePush();
  }, AbortSignal.timeout(WAIT_MS));
}

function usesKey({ options }: PushSubscription, publicKey: string): boolean {
  if (!options.applicationServerKey) return false;
  const used = btoa(String.fromCharCode(...new Uint8Array(options.applicationServerKey)));
  return used.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "") === publicKey.replaceAll("=", "");
}

export const supportsPush = (): boolean =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
