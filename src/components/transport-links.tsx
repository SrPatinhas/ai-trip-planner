import type { Choice } from "../agent/state";
import type { TransportLink } from "../domain/transport";

export function TransportLinks({ transport }: { transport: Choice<TransportLink> }) {
  if (transport.status === "idle") return null;
  return (
    <section className="card">
      <header className="card-header">
        <h2>Getting to the airport</h2>
        <small>Links only. Book these on the provider's site.</small>
      </header>
      {transport.status === "searching" && <p>Searching…</p>}
      {transport.status === "failed" && <p className="error">{transport.problem}</p>}
      <ul className="links">
        {transport.options.map(({ id, title, url, description }) => (
          <li key={id}>
            <a href={url} target="_blank" rel="noreferrer nofollow">
              {title}
            </a>
            {description && <small>{description}</small>}
          </li>
        ))}
      </ul>
    </section>
  );
}
