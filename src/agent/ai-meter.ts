import type { Transcriber, TTSProvider } from "agents/voice";
import { type LanguageModelMiddleware, wrapLanguageModel } from "ai";
import type { AiUse } from "../domain/ai-use";

export type OnAiUse = (use: Partial<AiUse>) => void;

/** About how many characters one token has in English. Only for an answer that comes without its tokens. */
const CHARACTERS_PER_TOKEN = 4;
/** The browser sends 16,000 samples of two bytes a second. */
const BYTES_PER_SECOND = 32_000;
/** Listening is reported in parts, so that a call that breaks off is not missing. */
const REPORT_SECONDS = 10;

type Model = Parameters<typeof wrapLanguageModel>[0]["model"];

/** Reports the tokens of every answer, also of one that can't be read, because it costs the same. */
export function meteredModel(model: Model, onUse: OnAiUse): Model {
  const middleware: LanguageModelMiddleware = {
    wrapGenerate: async ({ doGenerate, params }) => {
      const result = await doGenerate();
      const estimate = (value: unknown) => Math.ceil(JSON.stringify(value).length / CHARACTERS_PER_TOKEN);
      const { inputTokens, outputTokens } = result.usage;
      onUse({ read: inputTokens.total ?? estimate(params.prompt), written: outputTokens.total ?? estimate(result.content) });
      return result;
    },
  };
  return wrapLanguageModel({ model, middleware });
}

/** Reports how long it listens. */
export const meteredTranscriber = (transcriber: Transcriber, onUse: OnAiUse, onError?: (error: unknown) => void): Transcriber => ({
  createSession(options) {
    const session = transcriber.createSession({
      ...options,
      onFatalError(error) {
        onError?.(error);
        options?.onFatalError?.(error);
      },
    });
    let bytes = 0;
    const report = () => {
      if (bytes > 0) onUse({ listened: bytes / BYTES_PER_SECOND });
      bytes = 0;
    };
    return {
      waitUntilReady: async () => session.waitUntilReady?.(),
      feed(chunk) {
        session.feed(chunk);
        bytes += chunk.byteLength;
        if (bytes >= REPORT_SECONDS * BYTES_PER_SECOND) report();
      },
      close() {
        report();
        session.close();
      },
    };
  },
});

/** Reports how much it says. */
export const meteredSpeech = (tts: TTSProvider, onUse: OnAiUse): TTSProvider => ({
  async synthesize(text, signal) {
    const sound = await tts.synthesize(text, signal);
    if (sound) onUse({ spoken: text.length });
    return sound;
  },
});
