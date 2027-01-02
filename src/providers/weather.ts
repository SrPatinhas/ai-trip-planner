import { z } from "zod";
import { byMonth, type Conditions } from "../domain/climate";
import type { Point } from "../domain/geo";
import { requestJson } from "./http";

export interface WeatherProvider {
  /** January to December, as they were in the last years. */
  months(at: Point, signal?: AbortSignal): Promise<(Conditions | null)[]>;
}

export const weatherProvider = (env: Env): WeatherProvider => (env.DEMO === "true" ? new DemoWeather() : new OpenMeteo());

/** Full years only. Open-Meteo counts a longer time as more requests. */
const YEARS = 3;
const MONTH_SECONDS = 30 * 86_400;
const numbers = z.array(z.number().nullable());
const history = z.object({ daily: z.object({ time: z.array(z.string()), temperature_2m_max: numbers, precipitation_sum: numbers }) });

/** Past weather from Open-Meteo. It is free for non-commercial use, needs no key and asks to be named. */
export class OpenMeteo implements WeatherProvider {
  async months({ lat, lng }: Point, signal?: AbortSignal): Promise<(Conditions | null)[]> {
    const last = new Date().getUTCFullYear() - 1;
    const url = new URL("https://archive-api.open-meteo.com/v1/archive");
    url.search = new URLSearchParams({
      // A tenth of a degree is about 10 km. That hides nothing, but lets the same city come from the cache.
      latitude: lat.toFixed(1),
      longitude: lng.toFixed(1),
      start_date: `${last - YEARS + 1}-01-01`,
      // The last days of a year can still be missing in the first week of the next one.
      end_date: `${last}-12-20`,
      daily: "temperature_2m_max,precipitation_sum",
      timezone: "UTC",
    }).toString();
    const { daily } = await requestJson(url, history, { headers: {}, cacheSeconds: MONTH_SECONDS, timeoutMs: 8_000, signal });
    return byMonth(daily.time, daily.temperature_2m_max, daily.precipitation_sum);
  }
}

/** Invented: warm in July north of the equator, and in January south of it. */
class DemoWeather implements WeatherProvider {
  async months({ lat }: Point): Promise<Conditions[]> {
    return Array.from({ length: 12 }, (_, month) => {
      const summer = Math.cos(((month - (lat >= 0 ? 6 : 0)) / 12) * 2 * Math.PI);
      return { high: Math.round(18 + summer * 10), rainDays: Math.round(6 - summer * 4) };
    });
  }
}
