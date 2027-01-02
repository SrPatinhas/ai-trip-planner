import { CloudSun, MapPin } from "lucide-react";
import type { RefObject } from "react";
import { describeWeather } from "../../domain/climate";
import { type Discovery, type Idea, ideaLabel } from "../../domain/discovery";
import { formatDateRange, plural } from "../../domain/format";
import { Price } from "../../lib/use-money";
import { ActionButton } from "../action-button";
import { Picture } from "../picture";
import { Hint, SourceNote } from "../section";

export interface IdeaActions {
  /** Opens the questions before a surprise. */
  onOpen: () => void;
  /** Without an ID, it closes the ideas. */
  onTake: (discoveryId: string, ideaId: string | null) => Promise<string | null>;
  onOthers: (discoveryId: string) => Promise<string | null>;
}

interface IdeaCardsProps extends Omit<IdeaActions, "onOpen"> {
  discovery: Discovery;
  busy: boolean;
  demo: boolean;
  /** Gets the focus when a pressed button goes away. */
  next: RefObject<HTMLElement | null>;
}

/** What the planner found for a surprise. The numbers are the ones that the user can say or type. */
export function IdeaCards({ discovery, busy, demo, onTake, onOthers, next }: IdeaCardsProps) {
  const { id, ideas, request } = discovery;
  return (
    <section aria-label="Ideas to choose from">
      <ol className="mx-auto flex w-full max-w-3xl snap-x scroll-px-4 items-stretch gap-3 overflow-x-auto [scrollbar-width:thin] px-4 pt-1 pb-4 sm:scroll-px-6 sm:px-6">
        {ideas.map((idea, index) => {
          const label = ideaLabel(request, idea);
          return (
            <li key={idea.id} aria-label={label} className="flex w-[min(18rem,80vw)] shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-card shadow-soft">
              {request.known !== "place" && <Photo idea={idea} />}
              <div className="flex flex-1 flex-col items-start gap-3 p-4 text-sm">
                <div className="flex items-start gap-2">
                  <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold">
                    {index + 1}
                  </span>
                  <div className="grid">
                    <strong className="text-base">{label}</strong>
                    {idea.title && <span className="text-muted-foreground">{idea.title}</span>}
                  </div>
                </div>
                <p>{idea.why}</p>
                {idea.todo.length > 0 && (
                  <ul className="grid list-disc gap-1 pl-5" aria-label={`What to do: ${label}`}>
                    {idea.todo.map((one) => (
                      <li key={one}>{one}</li>
                    ))}
                  </ul>
                )}
                {idea.weather && (
                  <p className="flex items-start gap-2 text-muted-foreground">
                    <CloudSun aria-hidden className="mt-0.5 size-4 shrink-0" />
                    Usually {describeWeather(idea.weather)}
                  </p>
                )}
                <Sources idea={idea} demo={demo} />
                <div className="mt-auto grid justify-items-start gap-2 border-t pt-3 self-stretch">
                  <Hint>{formatDateRange(idea.departOn, idea.returnOn)}</Hint>
                  {idea.flight ? (
                    <p className="flex flex-wrap items-center gap-x-2">
                      <span>
                        Flights from <strong className="tabular-nums"><Price of={idea.flight} /></strong> for {plural(request.travellers, "traveller")}
                      </span>
                      <SourceNote>Test price</SourceNote>
                    </p>
                  ) : (
                    <Hint>No flight price found</Hint>
                  )}
                  <ActionButton blocked={busy} next={next} label={`Choose ${label}`} onAction={() => onTake(id, idea.id)}>
                    Choose
                  </ActionButton>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 px-4 pb-4 sm:px-6">
        <ActionButton quiet blocked={busy} next={next} onAction={() => onOthers(id)}>
          Show me others
        </ActionButton>
        <ActionButton quiet blocked={busy} next={next} onAction={() => onTake(id, null)}>
          Close the ideas
        </ActionButton>
        <Hint className="basis-full">
          {demo ? "Everything here is invented." : <>Texts by AI, so check what matters to you. Weather by <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0), on average over the last years.</>}
        </Hint>
      </div>
    </section>
  );
}

function Photo({ idea: { photo, place } }: { idea: Idea }) {
  const empty = (
    <div className="grid h-36 w-full place-items-center bg-muted">
      <MapPin aria-hidden className="size-8 text-muted-foreground" />
    </div>
  );
  if (!photo) return empty;
  return (
    <figure>
      <Picture src={photo.url} alt={place} className="h-36 w-full bg-muted object-cover" fallback={empty} />
      <figcaption className="px-4 pt-1.5">
        <Hint className="line-clamp-1 text-xs">
          Photo:{" "}
          <a className="underline" href={photo.page} target="_blank" rel="noreferrer">
            {photo.author}, {photo.license}
          </a>
        </Hint>
      </figcaption>
    </figure>
  );
}

/** Says so when no page is behind a text, because then it is only what the LLM remembers. */
function Sources({ idea: { sources }, demo }: { idea: Idea; demo: boolean }) {
  if (sources.length === 0) return demo ? null : <Hint>From the AI itself. None of the pages found is about this.</Hint>;
  return (
    <div className="grid gap-0.5">
      <Hint>Read more:</Hint>
      {sources.map(({ title, url }) => (
        <a key={url} className="line-clamp-1 py-0.5 text-[0.8125rem] leading-5 text-muted-foreground underline" href={url} target="_blank" rel="noreferrer">
          {title} <span className="sr-only">({new URL(url).hostname})</span>
        </a>
      ))}
    </div>
  );
}
