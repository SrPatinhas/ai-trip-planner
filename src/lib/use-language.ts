import { createContext, useContext, useMemo } from "react";
import type { ChatMessage } from "../agent/state";
import { type Language, phraseIn } from "../domain/language";

/** What the user writes and talks in. */
export const LanguageContext = createContext<Language>("en");

/** Older translations have no recorded language. */
export const shownLanguage = ({ local, localLanguage }: ChatMessage): Language | undefined => local === undefined ? "en" : localLanguage;

/** What a message looks like in the chat. The English text is what the planner works with. */
export const shownText = ({ text, local }: Pick<ChatMessage, "text" | "local">): string => local ?? text;

/** `t` gives a fixed text in the user's language, or as it is when there is no translation. */
export function useLanguage() {
  const language = useContext(LanguageContext);
  return useMemo(() => ({ language, t: (text: string): string => phraseIn(text, language) ?? text }), [language]);
}
