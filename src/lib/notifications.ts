import { claimPush, getPushOwner, releasePush } from "./browser-id";

/** All tabs share one push address, so only one of them may change it at a time. */
const oneTabAtATime = <Result>(action: () => Promise<Result>): Promise<Result> =>
  navigator.locks.request("trip-planner:push", action) as Promise<Result>;

/**
 * Asks for permission and returns this browser's push address, or null when the
 * user says no. The address then belongs to the trip with this browser ID.
 */
export async function subscribeToPush(publicKey: string, browserId: string): Promise<PushSubscriptionJSON | null> {
  if ((await Notification.requestPermission()) !== "granted") return null;
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  return oneTabAtATime(async () => {
    // Claim it first. If the trip is cleared from here on, its cleanup waits for this and then undoes it.
    if (!(await claimPush(browserId))) throw new Error("This browser has left the trip");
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
 * has turned them on in the meantime, they stay on.
 */
export async function unsubscribeFromPush(browserId: string): Promise<void> {
  if (!supportsPush()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  await oneTabAtATime(async () => {
    if ((await getPushOwner()) !== browserId) return;
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    await releasePush();
  });
}

function usesKey({ options }: PushSubscription, publicKey: string): boolean {
  if (!options.applicationServerKey) return false;
  const used = btoa(String.fromCharCode(...new Uint8Array(options.applicationServerKey)));
  return used.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "") === publicKey.replaceAll("=", "");
}

export const supportsPush = (): boolean =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
