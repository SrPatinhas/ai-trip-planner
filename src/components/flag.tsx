import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Files and not emoji, because Windows shows letters for those. Each one loads when it is needed. */
const FLAGS = import.meta.glob<string>("/node_modules/country-flag-icons/3x2/??.svg", { query: "?raw", import: "default" });
const loaded = new Map<string, string>();

export function countryName(country: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(country) ?? country;
  } catch {
    return country;
  }
}

/** The flag of a country. Without one, `fallback` is shown. */
export function Flag({ country, fallback = null, className }: { country: string | null | undefined; fallback?: React.ReactNode; className?: string }) {
  const load = country ? FLAGS[`/node_modules/country-flag-icons/3x2/${country}.svg`] : undefined;
  const [, render] = useState(0);
  useEffect(() => {
    if (!country || !load || loaded.has(country)) return;
    let isCurrent = true;
    load().then(
      (svg) => {
        loaded.set(country, `data:image/svg+xml,${encodeURIComponent(svg)}`);
        if (isCurrent) render((count) => count + 1);
      },
      (error: unknown) => console.warn("Could not load a flag", error),
    );
    return () => void (isCurrent = false);
  }, [country, load]);
  if (!country || !load) return fallback;
  return (
    <img
      src={loaded.get(country)}
      alt={countryName(country)}
      width={24}
      height={16}
      className={cn("aspect-3/2 h-auto w-6 shrink-0 rounded-[3px] bg-muted object-cover ring-1 ring-foreground/15", className)}
    />
  );
}
