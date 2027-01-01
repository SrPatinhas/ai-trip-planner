import type { Itinerary, Step } from "../agent/itinerary";
import { formatDate, formatTime } from "../domain/format";
import { addDays } from "../domain/trip";

const compact = (iso: string): string => iso.replace(/[-:]/g, "");
const stamp = (date: Date): string => `${compact(date.toISOString().slice(0, 19))}Z`;
const escaped = (text: string): string => text.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");

/** The UTC times that actually match this airport's clock. */
function momentsIn(local: string, zone: string | null | undefined): number[] {
  if (!zone) return [];
  try {
    const format = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
    const wanted = Date.parse(local.slice(0, 19) + "Z");
    if (!Number.isFinite(wanted)) return [];
    const localAt = (moment: number) => Date.parse(format.format(moment).replace(" ", "T") + "Z");
    const day = 86_400_000;
    // Try offsets on both sides of a clock change, then discard times that do not round trip.
    const candidates = new Set([wanted - day, wanted, wanted + day].map((sample) => wanted - (localAt(sample) - sample)));
    return [...candidates].filter((moment) => localAt(moment) === wanted);
  } catch {
    return [];
  }
}

/** The moment of a local time when the zone and clock identify exactly one. */
export function momentIn(local: string, zone: string | null | undefined): Date | null {
  const matches = momentsIn(local, zone);
  return matches.length === 1 ? new Date(matches[0]!) : null;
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
  const starts = momentsIn(departAt, departZone);
  const ends = momentsIn(arriveAt, arriveZone);
  const repeated = starts.length > 1 || ends.length > 1;
  const intervals = starts.flatMap((start) => ends
    .filter((end) => end > start && (!repeated || (durationMinutes !== null && end - start === durationMinutes * 60_000)))
    .map((end) => ({ start, end })));
  const [interval] = intervals;
  if (intervals.length === 1 && interval) return [`DTSTART:${stamp(new Date(interval.start))}`, `DTEND:${stamp(new Date(interval.end))}`];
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
