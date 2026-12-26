import type { Money } from "./money";

const day = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export const formatMoney = ({ amount, currency }: Money): string =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(amount);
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
