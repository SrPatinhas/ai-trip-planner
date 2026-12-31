import { type ReactNode, useEffect, useState } from "react";

/** The waits before each new try. LiteAPI's photo server often drops a connection and then answers the next one. */
const RETRY_AFTER_MS = [1_000, 3_000];

interface PictureProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallback?: ReactNode;
}

/** A picture from a provider. A missing or broken one shows `fallback` instead. */
export const Picture = ({ src, fallback = null, ...props }: PictureProps) =>
  // With the address as its key, another picture starts with no failed tries.
  src ? <Loading key={src} src={src} fallback={fallback} {...props} /> : fallback;

function Loading({ src, alt, className, fallback }: PictureProps & { src: string }) {
  const [failures, setFailures] = useState(0);
  const [isWaiting, setWaiting] = useState(false);
  useEffect(() => {
    const wait = RETRY_AFTER_MS[failures - 1];
    if (wait === undefined) return;
    const timer = setTimeout(() => setWaiting(false), wait);
    return () => clearTimeout(timer);
  }, [failures]);
  if (isWaiting || failures > RETRY_AFTER_MS.length) return fallback;
  const onError = () => {
    setFailures(failures + 1);
    setWaiting(true);
  };
  return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={className} onError={onError} />;
}
