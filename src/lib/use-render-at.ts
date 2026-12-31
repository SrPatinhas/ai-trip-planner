import { useEffect, useState } from "react";

/** Renders again at that moment, so that an open page notices that a price has expired. */
export function useRenderAt(time: string | undefined): void {
  const [, render] = useState(0);
  useEffect(() => {
    const wait = time ? Date.parse(time) - Date.now() : 0;
    // Browsers cannot wait longer than 2^31 ms, and no offer lasts that long.
    if (wait <= 0 || wait > 2 ** 31 - 1) return;
    const timer = setTimeout(() => render((count) => count + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [time]);
}
