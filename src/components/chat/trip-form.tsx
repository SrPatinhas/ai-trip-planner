import { type ComponentProps } from "react";
import type { TripState } from "../../agent/state";
import { heldItems, lockedFields } from "../../domain/booking";
import { AddDates, type DateActions } from "../date-options";
import { DetailsForm } from "../details-form";
import { type OnStop, Stops } from "../stops";
import { Button } from "../ui/button";

interface TripFormProps extends Pick<ComponentProps<typeof DetailsForm>, "edits" | "onEdits" | "onSave">, Pick<DateActions, "onAdd"> {
  trip: TripState;
  onStop: OnStop;
  stopDrafts: ComponentProps<typeof Stops>["drafts"];
  dateDraft: ComponentProps<typeof AddDates>["draft"];
  onClose: () => void;
}

/** The trip as fields, in the chat. The agent opens it for who would rather fill it in, and it works without the LLM. */
export function TripForm({ trip, edits, onEdits, onSave, onStop, onAdd, onClose, stopDrafts, dateDraft }: TripFormProps) {
  return (
    <section
      data-trip-form
      tabIndex={-1}
      aria-label="Fill in your trip"
      className="mx-auto grid w-full max-w-3xl gap-4 px-4 pb-5 outline-none sm:px-6"
    >
      <DetailsForm
        details={trip.details}
        disabled={trip.busy}
        locked={lockedFields(trip)}
        held={heldItems(trip.booking)}
        edits={edits}
        onEdits={onEdits}
        onSave={onSave}
      >
        <Button type="button" variant="ghost" onClick={onClose}>
          Close the form
        </Button>
      </DetailsForm>
      <Stops trip={trip} onStop={onStop} drafts={stopDrafts} />
      <AddDates trip={trip} onAdd={onAdd} draft={dateDraft} />
    </section>
  );
}
