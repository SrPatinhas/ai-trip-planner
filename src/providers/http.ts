import type { z } from "zod";

/** An HTTP error from a provider. It keeps the status and code, never the request, which has the key. */
export class HttpError extends Error {
  override name = "HttpError";

  constructor(
    readonly host: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`${host} answered ${status}${code ? ` (${code})` : ""}`);
  }
}

/** Whether the provider answered and said no. A timeout, a busy service or a broken answer says nothing. */
export const isRefusal = (error: unknown): boolean =>
  error instanceof HttpError && error.status >= 400 && error.status < 500 && ![408, 425, 429].includes(error.status);

interface JsonRequest {
  method?: "GET" | "POST" | "PUT";
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  /** Lets Cloudflare answer the same request again from its cache for this long. */
  cacheSeconds?: number;
  /** Stops the request, or keeps it from being sent. */
  signal?: AbortSignal;
}

/** What a provider can set for one request. It adds its own key. */
export type RequestOptions = Omit<JsonRequest, "headers">;

/** Calls a provider and checks that the answer has the expected shape. */
export async function requestJson<T>(url: URL, schema: z.ZodType<T>, request: JsonRequest): Promise<T> {
  request.signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(request.timeoutMs ?? 30_000);
  const response = await fetch(url, {
    method: request.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(request.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...request.headers,
    },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    ...(request.cacheSeconds && { cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": request.cacheSeconds, "300-599": -1 } } }),
    signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new HttpError(url.host, response.status, errorCode(error));
  }
  // LiteAPI answers 204, without a body, when nothing is available.
  return schema.parse(response.status === 204 ? {} : await response.json());
}

/** Duffel sends { errors: [{ code }] } and LiteAPI sends { error: { code } }. */
function errorCode(body: unknown): string | null {
  const { errors, error } = (body ?? {}) as {
    errors?: { code?: unknown }[];
    error?: { code?: unknown };
  };
  const code = errors?.[0]?.code ?? error?.code;
  return code === undefined ? null : String(code);
}

/** A picture's address, or null when it is missing or not safe to load. */
export const httpsUrl = (url: string | null | undefined): string | null =>
  url && URL.canParse(url) && new URL(url).protocol === "https:" ? url : null;
