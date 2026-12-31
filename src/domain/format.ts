import type { Money } from "./money";

const day = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export const currencyFormatter = (currency: string): Intl.NumberFormat =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency });
export const formatMoney = ({ amount, currency }: Money): string => currencyFormatter(currency).format(amount);
export const formatEuros = (amount: number): string => formatMoney({ amount, currency: "EUR" });
export const formatDate = (isoDate: string): string => day.format(new Date(`${isoDate}T00:00:00Z`));
/** Provider times are local to the airport, so they are shown as they are, without conversion. */
export const formatTime = (localDateTime: string): string => localDateTime.slice(11, 16);
export const formatDuration = (minutes: number): string =>
  `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** Writes amounts the way people say them, because speech models stumble over "€220.00". */
export const forSpeech = (text: string): string =>
  text.replace(/€(\d[\d,]*)(?:\.(\d{2}))?/g, (_match, euros: string, cents?: string) => {
    const whole = `${euros.replaceAll(",", "")} ${euros === "1" ? "euro" : "euros"}`;
    return cents && cents !== "00" ? `${whole} and ${Number(cents)} ${Number(cents) === 1 ? "cent" : "cents"}` : whole;
  });

/** The English name of a country code, or the code itself when it is not known. */
export function countryName(country: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(country) ?? country;
  } catch {
    return country;
  }
}

const parts = (isoDate: string) => {
  const [year, month, date] = isoDate.split("-");
  const name = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${isoDate}T00:00:00Z`));
  return { year, month, name, date: Number(date) };
};

/** A trip's dates without repeating what both share: 7 – 20 Aug 2027, or 21 Aug – 3 Sept 2027. */
export function formatDateRange(from: string, to: string): string {
  const [start, end] = [parts(from), parts(to)];
  const last = `${end.date} ${end.name} ${end.year}`;
  if (start.year !== end.year) return `${start.date} ${start.name} ${start.year} – ${last}`;
  return start.month === end.month ? `${start.date} – ${last}` : `${start.date} ${start.name} – ${last}`;
}
