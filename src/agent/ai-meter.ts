import { type Transcriber, type TTSProvider, WorkersAITTS } from "agents/voice";
import { type LanguageModelMiddleware, wrapLanguageModel } from "ai";
import { z } from "zod";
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

const speechErrors = z.object({ errors: z.array(z.unknown()) });

async function readSpeechErrors(response: Response) {
  try {
    return speechErrors.safeParse(await response.clone().json());
  } catch {
    return null;
  }
}

/** Reports how much it says, or observes a refusal before the provider discards its response. */
export function meteredSpeech(ai: ConstructorParameters<typeof WorkersAITTS>[0], onUse: OnAiUse, onError: (error: unknown) => void, options?: ConstructorParameters<typeof WorkersAITTS>[1]): TTSProvider {
  const tts = new WorkersAITTS({
    async run(model, input, options) {
      const response = await ai.run(model, input, options);
      if (response instanceof Response && !response.ok) {
        // Inspect a copy so the provider can handle the original response as before.
        const errors = await readSpeechErrors(response);
        if (errors?.success) for (const error of errors.data.errors) onError(error);
      }
      return response;
    },
  }, options);
  return {
    async synthesize(text, signal) {
      let sound: ArrayBuffer | null;
      try {
        sound = await tts.synthesize(text, signal);
      } catch (error) {
        onError(error);
        throw error;
      }
      if (sound) onUse({ spoken: text.length });
      return sound;
    },
  };
}
