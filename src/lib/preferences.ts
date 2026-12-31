import { useState } from "react";

/** The prefix makes "Clear my data" delete these too. */
const PREFIX = "trip-planner:";

/** A yes or no that this browser remembers. It still works for this visit when nothing can be saved. */
export function usePreference(name: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(PREFIX + name);
      return saved === null ? initial : saved === "true";
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(PREFIX + name, String(next));
      } catch {
        // A browser that blocks site data throws. The choice then lasts until the page closes.
      }
    },
  ];
}
