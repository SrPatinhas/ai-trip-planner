import { PencilLine } from "lucide-react";
import { ANYWHERE, type TripDetails } from "../domain/trip";
import { formatDate } from "../domain/format";
import { Hint, Section } from "./section";
import { Button } from "./ui/button";
import { useMoney } from "../lib/use-money";

/** What the agent knows about the trip. It changes in the chat, in words or with the form. */
export function DetailsList({ details, onChange }: { details: TripDetails; onChange: () => void }) {
  const { euros } = useMoney();
  const { needsTransport: transport, transportFrom } = details;
  const rows: [string, string | number | null][] = [
    ["From", details.origin],
    ["To", details.destination],
    ["Leave", details.departOn && formatDate(details.departOn)],
    ["Return", details.returnOn && formatDate(details.returnOn)],
    ["Travellers", details.travellers],
    ["Total budget", details.budget && euros(details.budget)],
    ["Airport transport", transport === null ? null : transport ? `Yes${transportFrom ? `, from ${transportFrom}` : ""}` : "No"],
    ["Place to stay", details.stayType && details.stayType[0]!.toUpperCase() + details.stayType.slice(1)],
    ["Area", details.stayArea === ANYWHERE ? "Anywhere" : details.stayArea],
    ["Most per night", details.nightlyBudget && euros(details.nightlyBudget)],
  ];
  return (
    <Section title="Trip details">
      <dl className="grid w-full grid-cols-2 gap-x-4 gap-y-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid min-w-0 content-start">
            <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
            <dd className={value === null ? "text-muted-foreground" : "font-medium wrap-anywhere"}>{value ?? "Not set"}</dd>
          </div>
        ))}
      </dl>
      <Hint>Tell the agent what to change, or fill it in yourself.</Hint>
      <Button variant="outline" onClick={onChange}>
        <PencilLine aria-hidden />
        Fill in the details
      </Button>
    </Section>
  );
}
