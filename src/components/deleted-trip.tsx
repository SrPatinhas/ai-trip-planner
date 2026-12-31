import { useEffect, useState } from "react";
import { FullPage } from "./full-page";
import { Button } from "./ui/button";

interface DeletedTripProps {
  /** True once the server has confirmed that it holds nothing of this trip. */
  confirmed: boolean;
  /** True when this browser could not delete its own copy. */
  leftover: boolean;
  onRetry: () => void;
  onStartOver: () => void;
}

const PATIENCE_MS = 10_000;

/** Replaces the planner from the moment a trip is cleared, in every tab that shows it. */
export function DeletedTrip({ confirmed, leftover, onRetry, onStartOver }: DeletedTripProps) {
  const [attempt, setAttempt] = useState(1);
  const [late, setLate] = useState(false);

  useEffect(() => {
    if (confirmed) return;
    const timer = setTimeout(() => setLate(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [confirmed, attempt]);

  if (!confirmed) {
    return (
      <FullPage>
        <p role="status">Deleting this trip…</p>
        {late && (
          <>
            <p className="text-destructive" role="alert">
              The server hasn't confirmed that this trip is deleted. It keeps trying, also when you
              close this page.
            </p>
            <Button
              onClick={() => {
                setLate(false);
                setAttempt(attempt + 1);
                onRetry();
              }}
            >
              Try again
            </Button>
          </>
        )}
      </FullPage>
    );
  }

  return (
    <FullPage>
      <p role="status">This trip was deleted from the server.</p>
      {leftover && (
        <>
          <p className="text-destructive" role="alert">
            This browser may still keep data from the deleted trip. Try again, or delete this site's
            data in your browser settings.
          </p>
          <Button onClick={onStartOver}>
            Try again
          </Button>
        </>
      )}
      <Button
        variant={leftover ? "outline" : "default"}
        onClick={leftover ? () => location.reload() : onStartOver}
      >
        Start a new trip
      </Button>
    </FullPage>
  );
}
