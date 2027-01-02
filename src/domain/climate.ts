/** What the weather was like in one month, on average over some years. */
export interface Conditions {
  /** The average of the warmest hour of each day, in °C. */
  high: number;
  /** Days with at least one millimetre of rain. */
  rainDays: number;
}

const WET_MM = 1;

/** Averages for January to December. A month without enough days is null. */
export function byMonth(days: string[], highs: (number | null)[], rain: (number | null)[]): (Conditions | null)[] {
  return Array.from({ length: 12 }, (_, month) => {
    const own = days.flatMap((day, index) => {
      const [high, fell] = [highs[index], rain[index]];
      return Number(day.slice(5, 7)) === month + 1 && high != null && fell != null ? [{ high, fell }] : [];
    });
    if (own.length < 20) return null;
    return {
      high: Math.round(own.reduce((sum, { high }) => sum + high, 0) / own.length),
      rainDays: Math.round((own.filter(({ fell }) => fell >= WET_MM).length / own.length) * 30),
    };
  });
}

export const describeWeather = ({ high, rainDays }: Conditions): string =>
  `around ${high} °C by day, rain on ${rainDays === 1 ? "1 day" : `${rainDays} days`} of the month`;
