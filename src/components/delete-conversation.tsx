import { useEffect, useRef, useState } from "react";
import { type BookingItem, CLEAR_PROBLEMS, unresolved } from "../domain/booking";
import { type ConnectedTrip, connectTrip } from "../lib/all-trips";
import { type Conversation, forgetTrip } from "../lib/browser-id";
import { unsubscribeFromPush } from "../lib/notifications";
import { BookingsLeft } from "./bookings-left";
import { tripTitle } from "./layout/sidebar";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "./ui/alert-dialog";
import { Button } from "./ui/button";

type Step =
  | { name: "checking" }
  | { name: "deleting" }
  | { name: "asking"; trip: ConnectedTrip; bookings: BookingItem[] }
  | { name: "stopped"; problem: string };

interface DeleteConversationProps {
  conversation: Conversation;
  /** Also runs when the user keeps it. */
  onClose: () => void;
  /** Runs before anything is deleted, so that the page can leave the trip. */
  onDelete: () => Promise<void>;
  /** Once the server and this browser have nothing left of it. */
  onDeleted: () => void;
}

/** Asks before it deletes one trip of the list, which may not be the open one. It first looks for bookings that would be left behind. */
export function DeleteConversation({ conversation, onClose, onDelete, onDeleted }: DeleteConversationProps) {
  const { id, tripId: savedTrip } = conversation;
  const [step, setStep] = useState<Step>({ name: "checking" });
  const [attempt, setAttempt] = useState(1);
  const deleted = useRef(false);

  useEffect(() => {
    let current = true;
    let connected: ConnectedTrip | undefined;
    connectTrip(id).then(
      (trip) => {
        if (!current) return trip.close();
        connected = trip;
        const { booking } = trip.state;
        setStep(
          booking?.items.some(({ status }) => status === "booking")
            ? { name: "stopped", problem: `${CLEAR_PROBLEMS.booking}.` }
            : { name: "asking", trip, bookings: unresolved(booking) },
        );
      },
      (error: unknown) => {
        console.error(error);
        if (current) setStep({ name: "stopped", problem: "I can't reach this trip. Check your connection and try again." });
      },
    );
    return () => {
      current = false;
      connected?.close();
    };
  }, [id, attempt]);

  async function remove(trip: ConnectedTrip, bookings: BookingItem[]) {
    setStep({ name: "deleting" });
    const { tripId } = trip.state;
    try {
      await onDelete();
      await trip.delete(bookings.map(({ approvalId }) => approvalId!));
      // When another trip answered, the saved one is gone: its deletion finished after an earlier try gave up.
      const gone = savedTrip && savedTrip !== tripId ? [tripId, savedTrip] : [tripId];
      for (const one of gone) {
        // One that fails must not keep the other from being cleaned up.
        const results = await Promise.allSettled([unsubscribeFromPush(one), forgetTrip(id, one)]);
        const failed = results.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
      }
      deleted.current = true;
      onDeleted();
    } catch (error) {
      console.error(error);
      setStep({ name: "stopped", problem: "This trip may not be deleted yet. Try again to check." });
    }
  }

  const title = tripTitle(conversation);
  return (
    // While it is being deleted, closing would hide whether it worked.
    <AlertDialog open onOpenChange={(open) => !open && step.name !== "deleting" && onClose()}>
      {/* After a deletion, what opened this is gone, so the focus goes to the open trip. */}
      <AlertDialogContent finalFocus={() => (deleted.current ? document.querySelector<HTMLElement>("h1") : true)}>
        <AlertDialogTitle>
          {step.name === "asking" && step.bookings.length > 0 ? `"${title}" still has bookings` : `Delete "${title}"?`}
        </AlertDialogTitle>
        {step.name === "asking" && step.bookings.length > 0 ? (
          <BookingsLeft bookings={step.bookings} />
        ) : (
          <AlertDialogDescription>The chat, the options and the price watch are deleted for good.</AlertDialogDescription>
        )}
        {(step.name === "checking" || step.name === "deleting") && (
          <p role="status">{step.name === "checking" ? "Checking the trip for bookings…" : "Deleting this trip…"}</p>
        )}
        {step.name === "stopped" && (
          <p role="alert" className="text-destructive">
            {step.problem}
          </p>
        )}
        {step.name !== "deleting" && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={onClose}>Keep the trip</Button>
            {step.name === "asking" && (
              <Button variant="outline" onClick={() => remove(step.trip, step.bookings)}>
                {step.bookings.length > 0 ? "Delete it anyway" : "Delete it"}
              </Button>
            )}
            {step.name === "stopped" && (
              <Button
                variant="outline"
                onClick={() => {
                  setStep({ name: "checking" });
                  setAttempt((times) => times + 1);
                }}
              >
                Try again
              </Button>
            )}
          </div>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
