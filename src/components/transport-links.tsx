import type { Choice } from "../agent/state";
import type { TransportLink } from "../domain/transport";
import { Hint, Searching, Section } from "./section";

export function TransportLinks({ transport }: { transport: Choice<TransportLink> }) {
  if (transport.status === "idle") return null;
  return (
    <Section title="Getting to the airport" note={<Hint>Links only. Book these on the provider's site.</Hint>}>
      {transport.status === "searching" && <Searching />}
      {transport.status === "failed" && <p className="text-destructive">{transport.problem}</p>}
      <ul className="grid gap-3 empty:hidden">
        {transport.options.map(({ id, title, url, description }) => (
          <li key={id} className="grid wrap-anywhere">
            <a href={url} target="_blank" rel="noreferrer nofollow">
              {title}
            </a>
            {description && <Hint>{description}</Hint>}
          </li>
        ))}
      </ul>
    </Section>
  );
}
