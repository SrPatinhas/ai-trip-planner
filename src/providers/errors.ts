/** A failure that can be explained to the user. The message is shown as it is. */
export class ProviderError extends Error {
  override name = "ProviderError";
}

export const messageFor = (error: unknown, fallback: string): string =>
  error instanceof ProviderError ? error.message : fallback;
