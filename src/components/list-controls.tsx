import { useId, useState } from "react";
import type { TripState } from "../agent/state";
import { filtersOf, type ListName, type ListView, sortsOf } from "../domain/list-view";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Button } from "./ui/button";

/** Resolves to why nothing was done, or to null. */
export type OnView = (list: ListName, view: ListView) => Promise<string | null>;

interface ListControlsProps {
  trip: Pick<TripState, "views" | "busy">;
  list: ListName;
  onView: OnView;
}

/** Sorts and filters a list everywhere it is shown, so that its numbers stay the same in the chat, in a call and here. */
export function ListControls({ trip, list, onView }: ListControlsProps) {
  const id = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const view = trip.views[list];
  const change = async (next: Partial<ListView>) => {
    if (!trip.busy) setProblem(await onView(list, { ...view, ...next }));
  };
  return (
    <div className="grid gap-1.5">
      <div role="group" aria-label={list === "flights" ? "Sort and filter the flights" : "Sort and filter the stays"} className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-[0.8125rem] text-muted-foreground">
          Sort by
        </label>
        <NativeSelect id={id} value={view.sort} aria-disabled={trip.busy} onChange={({ target }) => void change({ sort: target.value })}>
          {sortsOf(list).map((sort) => (
            <NativeSelectOption key={sort.id} value={sort.id}>
              {sort.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {filtersOf(list).map((filter) => {
          const isOn = view.only.includes(filter.id);
          return (
            <Button
              key={filter.id}
              variant={isOn ? "default" : "outline"}
              aria-pressed={isOn}
              aria-disabled={trip.busy}
              onClick={() => void change({ only: isOn ? view.only.filter((one) => one !== filter.id) : [...view.only, filter.id] })}
            >
              {filter.label}
            </Button>
          );
        })}
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Says that the filters leave nothing, so that an empty list is not taken for a failed search. */
export const NothingFits = ({ list }: { list: ListName }) => (
  <p>No {list} fit these filters. Turn one off to see the others.</p>
);
