import { type FormEvent, type ReactNode, useRef, useState } from "react";
import type { TripState } from "../../agent/state";
import { type DiscoverRequest, type Known, MAX_DISCOVER_NIGHTS, type Mood, MOODS, nextMonths } from "../../domain/discovery";
import { formatMonth } from "../../domain/date-research";
import { addDays, MAX_TRAVELLERS, nights } from "../../domain/trip";
import { useLanguage } from "../../lib/use-language";
import { Field, FIELDS, Hint } from "../section";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";

export type OnDiscover = (asked: DiscoverRequest) => Promise<string | null>;

interface DiscoverFormProps {
  trip: Pick<TripState, "details" | "busy" | "discovery">;
  onDiscover: OnDiscover;
  onClose: () => void;
}

const KNOWN: Record<Known, string> = { place: "I know the place", month: "I know the month", date: "I know the day" };
const DEFAULT_NIGHTS = 4;

/** Asks for what the user knows, before the planner looks for the rest. It starts with what the trip has already. */
export function DiscoverForm({ trip: { details, busy }, onDiscover, onClose }: DiscoverFormProps) {
  const { t } = useLanguage();
  const today = new Date().toLocaleDateString("sv");
  const months = nextMonths(today);
  const [known, setKnown] = useState<Known>(details.destination ? "place" : details.departOn ? "date" : "month");
  const [mood, setMood] = useState<Mood | null>(null);
  const [values, setValues] = useState({
    place: details.destination ?? "",
    month: details.departOn?.slice(0, 7) ?? months[Math.min(2, months.length - 1)]!,
    departOn: details.departOn ?? "",
    nights: String(details.departOn && details.returnOn ? nights({ checkIn: details.departOn, checkOut: details.returnOn }) : DEFAULT_NIGHTS),
    origin: details.origin ?? "",
    travellers: String(details.travellers ?? 2),
  });
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const field = (name: keyof typeof values) => ({
    name,
    value: values[name],
    onChange: ({ target }: { target: { value: string } }) => setValues((now) => ({ ...now, [name]: target.value })),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      setProblem(await onDiscover({ ...values, known, mood, nights: Number(values.nights), travellers: Number(values.travellers) }));
    } finally {
      sending.current = false;
    }
  }

  return (
    <section data-trip-form tabIndex={-1} aria-label={t("Discover and surprise me")} className="mx-auto w-full max-w-3xl px-4 pb-5 outline-none sm:px-6">
      <form onSubmit={submit} className="grid gap-5 rounded-xl border bg-card p-4 shadow-soft sm:p-5">
        <Choices legend="What do you know already?" name="known" options={KNOWN} value={known} onChange={setKnown} />
        <div className={FIELDS}>
          {known === "place" && (
            <Field label="Place">
              <Input {...field("place")} required maxLength={80} placeholder="Lisbon" autoComplete="off" />
            </Field>
          )}
          {known === "month" && (
            <Field label="Month">
              <NativeSelect {...field("month")}>
                {months.map((month) => (
                  <NativeSelectOption key={month} value={month}>
                    {formatMonth(month)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}
          {known === "date" && (
            <Field label="Leave">
              <Input {...field("departOn")} required type="date" min={addDays(today, 1)} />
            </Field>
          )}
          <Field label="Nights">
            <Input {...field("nights")} required type="number" min={1} max={MAX_DISCOVER_NIGHTS} />
          </Field>
          <Field label="Travelling from">
            <Input {...field("origin")} required maxLength={80} autoComplete="off" />
          </Field>
          <Field label="Travellers (18 or older)">
            <Input {...field("travellers")} required type="number" min={1} max={MAX_TRAVELLERS} />
          </Field>
        </div>
        {known !== "place" && <Choices legend="What are you in the mood for?" name="mood" options={{ any: "Anything", ...MOODS }} value={mood ?? "any"} onChange={(value) => setMood(value === "any" ? null : value)} />}
        <div className="grid justify-items-start gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="submit" aria-disabled={busy}>
              {t("Surprise me")}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
          <Hint>
            {known === "place" ? "I'll look for the best times to go and what to do then." : "I'll look for places that are good at that time."} The place, the month and the mood go to a web search.
          </Hint>
          {problem && (
            <Hint role="alert" className="text-destructive">
              {problem}
            </Hint>
          )}
        </div>
      </form>
    </section>
  );
}

interface ChoicesProps<Value extends string> {
  legend: ReactNode;
  name: string;
  options: Record<Value, string>;
  value: Value;
  onChange: (value: Value) => void;
}

/** Real radio buttons that look like chips, so arrow keys and screen readers work as usual. */
function Choices<Value extends string>({ legend, name, options, value, onChange }: ChoicesProps<Value>) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.entries(options) as [Value, string][]).map(([key, label]) => (
          <label
            key={key}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-full border px-4 text-sm transition-colors hover:bg-muted has-checked:border-primary-strong has-checked:bg-accent has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
          >
            <input type="radio" className="sr-only" name={name} value={key} checked={key === value} onChange={() => onChange(key)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
