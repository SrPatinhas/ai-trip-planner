import type { Itinerary, Step } from "../agent/itinerary";
import { formatDate, formatTime } from "../domain/format";
import { addDays } from "../domain/trip";

const compact = (iso: string): string => iso.replace(/[-:]/g, "");
const stamp = (date: Date): string => `${compact(date.toISOString().slice(0, 19))}Z`;
const escaped = (text: string): string => text.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");

/** The moment of a local time in a time zone, or null when the zone is not known. */
export function momentIn(local: string, zone: string | null | undefined): Date | null {
  if (!zone) return null;
  try {
    const format = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
    const wanted = Date.parse(`${local.slice(0, 19)}Z`);
    const offset = (moment: number) => Date.parse(`${format.format(moment).replace(" ", "T")}Z`) - moment;
    // The second time with the offset that holds then, for a day on which the clock changes.
    const moment = new Date(wanted - offset(wanted - offset(wanted)));
    return Number.isNaN(moment.getTime()) ? null : moment;
  } catch {
    return null;
  }
}

/** A line can have 75 bytes. Longer ones go on after a line break and a space. */
function folded(line: string): string {
  const encoder = new TextEncoder();
  const lines = [""];
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 74) {
      lines.push("");
      size = 0;
    }
    lines[lines.length - 1] += char;
    size += bytes;
  }
  return lines.join("\r\n ");
}

interface Event {
  times: string[];
  title: string;
  where: string | null;
  notes: (string | null)[];
}

/** Without a time zone, the time stays as it is at the airport, whatever zone the calendar shows. */
function flightTimes({ departAt, arriveAt, departZone, arriveZone, durationMinutes }: Extract<Step, { kind: "flight" }>["leg"]): string[] {
  const [start, end] = [momentIn(departAt, departZone), momentIn(arriveAt, arriveZone)];
  if (start && end && end > start) return [`DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`];
  return [`DTSTART:${compact(departAt.slice(0, 19))}`, ...(durationMinutes ? [`DURATION:PT${durationMinutes}M`] : [])];
}
const wholeDays = (from: string, to: string): string[] => [`DTSTART;VALUE=DATE:${compact(from)}`, `DTEND;VALUE=DATE:${compact(to)}`];

function toEvent(step: Step): Event | null {
  const code = "reference" in step && step.reference ? `Confirmation code: ${step.reference}` : null;
  if (step.kind === "flight") {
    const { leg, flight } = step;
    return {
      times: flightTimes(leg),
      title: `Flight ${leg.from} to ${leg.to}, ${flight.airline} (test booking)`,
      where: `${leg.from} airport`,
      notes: [`Leaves ${formatDate(leg.departAt.slice(0, 10))}, ${formatTime(leg.departAt)}. Lands ${formatDate(leg.arriveAt.slice(0, 10))}, ${formatTime(leg.arriveAt)}. Both are local times.`, code],
    };
  }
  if (step.kind === "check-in") {
    const { stay, from, to } = step;
    return {
      // The day of leaving is free again.
      times: wholeDays(from, to),
      title: `${stay.name} (test booking)`,
      where: stay.address ?? step.place,
      notes: [stay.room, `Check out on ${formatDate(to)}.`, code],
    };
  }
  if (step.kind === "experience") {
    const { title, visit, url } = step.experience;
    return { times: wholeDays(visit.from, addDays(visit.from, 1)), title: `${title} (not booked by the app)`, where: visit.place, notes: [url] };
  }
  return null;
}

/**
 * The booked trip as a calendar file. `tripId` lets a calendar replace the events
 * of an earlier file. It does not open the trip: only the conversation's ID does,
 * which must never be in here, because people share calendars.
 */
export function tripCalendar({ days }: Itinerary, tripId: string, now = new Date()): string {
  const events = days.flatMap(({ steps }) => steps).flatMap((step) => {
    const event = toEvent(step);
    if (!event) return [];
    return [
      "BEGIN:VEVENT",
      `UID:${step.id}-${tripId}@travelagent-ai`,
      `DTSTAMP:${stamp(now)}`,
      ...event.times,
      `SUMMARY:${escaped(event.title)}`,
      ...(event.where ? [`LOCATION:${escaped(event.where)}`] : []),
      `DESCRIPTION:${escaped(["A test booking. Nothing is reserved.", ...event.notes].filter(Boolean).join("\n"))}`,
      "END:VEVENT",
    ];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TravelAgent AI//Trip//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].map(folded).join("\r\n") + "\r\n";
}

/** Saves a text as a file on the user's device. */
export function download(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some browsers still read it after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
