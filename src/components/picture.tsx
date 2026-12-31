import { type ReactNode, useState } from "react";

/** A picture from a provider. A missing or broken one shows `fallback` instead. */
export function Picture({ src, alt, className, fallback = null }: { src: string | null | undefined; alt: string; className?: string; fallback?: ReactNode }) {
  const [broken, setBroken] = useState<string>();
  if (!src || src === broken) return fallback;
  return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={className} onError={() => setBroken(src)} />;
}
