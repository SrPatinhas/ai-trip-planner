import { useState } from "react";

/** The prefix makes "Delete all my data" delete these too. */
const PREFIX = "trip-planner:";

/** A text that this browser remembers. It still works for this visit when nothing can be saved. */
export function useSavedText(name: string, initial: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(PREFIX + name) ?? initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(PREFIX + name, next);
      } catch {
        // A browser that blocks site data throws. The choice then lasts until the page closes.
      }
    },
  ];
}

/** The same for a yes or no. */
export function usePreference(name: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useSavedText(name, String(initial));
  return [value === "true", (next) => setValue(String(next))];
}
