import { generateRequestDetails } from "web-push";
import { z } from "zod";

/** The push services of the main browsers. The page sends the address, so it must not reach anything else. */
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|(.+\.)?push\.services\.mozilla\.com|(.+\.)?push\.apple\.com|(.+\.)?notify\.windows\.com)$/;

export const subscriptionSchema = z.object({
  endpoint: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .refine((endpoint) => PUSH_HOSTS.test(new URL(endpoint).hostname)),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});
export type PushSubscription = z.infer<typeof subscriptionSchema>;

export interface Notice {
  title: string;
  body: string;
}

const ONE_DAY = 86_400;

export const canPush = (env: Env): boolean =>
  Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);

/** Sends a notification. "gone" means that the browser no longer accepts them. */
export async function sendPush(
  subscription: PushSubscription,
  notice: Notice,
  env: Pick<Env, "VAPID_PUBLIC_KEY" | "VAPID_PRIVATE_KEY" | "VAPID_SUBJECT">,
): Promise<"sent" | "gone"> {
  // The library encrypts and signs. Sending with fetch avoids its Node.js HTTP client.
  const request = generateRequestDetails(subscription, JSON.stringify(notice), {
    TTL: ONE_DAY,
    vapidDetails: {
      subject: env.VAPID_SUBJECT!,
      publicKey: env.VAPID_PUBLIC_KEY!,
      privateKey: env.VAPID_PRIVATE_KEY!,
    },
  });
  const response = await fetch(request.endpoint, {
    method: request.method,
    headers: request.headers as Record<string, string>,
    body: request.body && new Uint8Array(request.body),
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404 || response.status === 410) return "gone";
  if (!response.ok) throw new Error(`The push service answered ${response.status}`);
  return "sent";
}
