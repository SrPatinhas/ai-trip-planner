import { DurableObject } from "cloudflare:workers";
import { type AiUse, type DailyUsage, noAiUse } from "../domain/ai-use";
import { DAILY_LIMITS, type Limited, MAX_WATCHES } from "../domain/limits";

/** Counts what all visitors use in a day. There is one instance, so the totals are exact. */
export class UsageLimits extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS usage (day TEXT, what TEXT, who TEXT, count INTEGER, PRIMARY KEY (day, what, who))",
    );
    // Apart from the browsers' counts, so that no name that a browser picks can reach the totals.
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS totals (day TEXT, what TEXT, count INTEGER, PRIMARY KEY (day, what))",
    );
    // An older version kept them under this name. They are added up, because it can run again after a rollback.
    ctx.storage.sql.exec(
      "INSERT INTO totals (day, what, count) SELECT day, what, count FROM usage WHERE who = 'everyone' ON CONFLICT DO UPDATE SET count = count + excluded.count",
    );
    ctx.storage.sql.exec("DELETE FROM usage WHERE who = 'everyone'");
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS ai (day TEXT PRIMARY KEY, read REAL, written REAL, listened REAL, spoken REAL, used_up INTEGER)",
    );
    // Added for calls in other languages.
    const ai = ctx.storage.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('ai')").toArray();
    if (!ai.some(({ name }) => name === "extra")) ctx.storage.sql.exec("ALTER TABLE ai ADD COLUMN extra REAL NOT NULL DEFAULT 0");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS watches (who TEXT PRIMARY KEY, until TEXT)");
    // Added later, to tell a watch from the one that replaced it.
    const columns = ctx.storage.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('watches')").toArray();
    if (!columns.some(({ name }) => name === "watch")) {
      ctx.storage.sql.exec("ALTER TABLE watches ADD COLUMN watch TEXT NOT NULL DEFAULT ''");
    }
    // Added when a browser could have several trips. Until then, the trip and the browser had one name.
    if (!columns.some(({ name }) => name === "owner")) {
      ctx.storage.sql.exec("ALTER TABLE watches ADD COLUMN owner TEXT NOT NULL DEFAULT ''");
    }
  }

  /**
   * Moves what one trip used to the browser that owns it. The browser only says
   * so once it is connected, and the trip can be used before that. Returns
   * false when both have a price watch. The trip then keeps its place under its
   * own name, because its watch still runs, and has to end the watch first.
   */
  adopt(trip: string, owner: string, today = new Date().toISOString().slice(0, 10)): boolean {
    // Moving a count onto itself would delete it.
    if (trip === owner) return true;
    const { sql } = this.ctx.storage;
    sql.exec(
      "INSERT INTO usage (day, what, who, count) SELECT day, what, ?, count FROM usage WHERE who = ? ON CONFLICT DO UPDATE SET count = count + excluded.count",
      owner,
      trip,
    );
    sql.exec("DELETE FROM usage WHERE who = ?", trip);
    sql.exec("DELETE FROM watches WHERE until < ?", today);
    const places = sql.exec<{ who: string }>("SELECT who FROM watches WHERE who = ? OR owner = ?", trip, owner).toArray();
    if (places.length > 1 && places.some(({ who }) => who === trip)) return false;
    sql.exec("UPDATE watches SET owner = ? WHERE who = ?", owner, trip);
    return true;
  }

  /**
   * Reserves one of the places for price watches until a date. A browser has
   * one place at most, so it returns "elsewhere" when another of its trips has it.
   */
  reserveWatch(
    trip: string,
    until: string,
    today = new Date().toISOString().slice(0, 10),
    watchId = "",
    owner = trip,
  ): boolean | "elsewhere" {
    const { sql } = this.ctx.storage;
    sql.exec("DELETE FROM watches WHERE until < ? OR who = ?", today, trip);
    if (sql.exec("SELECT who FROM watches WHERE owner = ?", owner).toArray().length > 0) return "elsewhere";
    const { count } = sql.exec<{ count: number }>("SELECT count(*) AS count FROM watches").one();
    if (count >= MAX_WATCHES) return false;
    sql.exec("INSERT INTO watches (who, until, watch, owner) VALUES (?, ?, ?, ?)", trip, until, watchId, owner);
    return true;
  }

  /** Frees the place of one watch, or of any watch when none is named. A later watch keeps its place. */
  releaseWatch(trip: string, watchId?: string): void {
    const { sql } = this.ctx.storage;
    if (watchId === undefined) sql.exec("DELETE FROM watches WHERE who = ?", trip);
    else sql.exec("DELETE FROM watches WHERE who = ? AND watch IN (?, '')", trip, watchId);
  }

  /** Uses one unit and returns true, or returns false when a limit is reached. */
  take(what: Limited, browserId: string, day = new Date().toISOString().slice(0, 10)): boolean {
    const { sql } = this.ctx.storage;
    sql.exec("DELETE FROM usage WHERE day < ?", day);
    sql.exec("DELETE FROM totals WHERE day < ?", day);
    const count = (query: string, ...values: string[]) =>
      sql.exec<{ count: number }>(query, ...values).toArray()[0]?.count ?? 0;
    const byBrowser = count("SELECT count FROM usage WHERE day = ? AND what = ? AND who = ?", day, what, browserId);
    const byEveryone = count("SELECT count FROM totals WHERE day = ? AND what = ?", day, what);

    const { browser, total } = DAILY_LIMITS[what];
    if (byBrowser >= browser || byEveryone >= total) return false;
    sql.exec(
      "INSERT INTO usage VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1",
      day,
      what,
      browserId,
    );
    sql.exec("INSERT INTO totals VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1", day, what);
    return true;
  }

  /** Adds what the AI did. Nothing stops here, because Cloudflare has the exact count and stops by itself. */
  spend(use: Partial<AiUse>, day = new Date().toISOString().slice(0, 10)): void {
    const { read, written, listened, spoken, extra } = { ...noAiUse, ...use };
    this.ctx.storage.sql.exec("DELETE FROM ai WHERE day < ?", day);
    this.ctx.storage.sql.exec(
      // An answer shows that there is something left after all, for example on the paid plan.
      `INSERT INTO ai (day, read, written, listened, spoken, extra, used_up) VALUES (?, ?, ?, ?, ?, ?, 0) ON CONFLICT DO UPDATE SET read = read + excluded.read, written = written + excluded.written,
        listened = listened + excluded.listened, spoken = spoken + excluded.spoken, extra = extra + excluded.extra, used_up = CASE WHEN excluded.written > 0 THEN 0 ELSE used_up END`,
      day,
      read,
      written,
      listened,
      spoken,
      extra,
    );
  }

  /** Remembers that Cloudflare refused, which also counts what the account used elsewhere. */
  aiUsedUp(day = new Date().toISOString().slice(0, 10)): void {
    this.spend({}, day);
    this.ctx.storage.sql.exec("UPDATE ai SET used_up = 1 WHERE day = ?", day);
  }

  /** What the AI did today, and what this browser can still do. */
  report(browserId: string, day = new Date().toISOString().slice(0, 10)): DailyUsage & { ai: object } {
    const { sql } = this.ctx.storage;
    const counts = (query: string, ...values: string[]) =>
      new Map(sql.exec<{ what: string; count: number }>(query, ...values).toArray().map(({ what, count }) => [what, count]));
    const mine = counts("SELECT what, count FROM usage WHERE day = ? AND who = ?", day, browserId);
    const all = counts("SELECT what, count FROM totals WHERE day = ?", day);
    const left = Object.entries(DAILY_LIMITS).map(([what, { browser, total }]) => [
      what,
      Math.max(0, Math.min(browser - (mine.get(what) ?? 0), total - (all.get(what) ?? 0))),
    ]);
    const [row] = sql
      .exec<Record<keyof AiUse | "used_up", number>>("SELECT read, written, listened, spoken, extra, used_up FROM ai WHERE day = ?", day)
      .toArray();
    const { used_up, ...use } = row ?? { ...noAiUse, used_up: 0 };
    return { ai: { ...use, usedUp: used_up === 1 }, left: Object.fromEntries(left) as Record<Limited, number> };
  }

  /** Returns one unit that was taken on that day for something that never happened. */
  giveBack(what: Limited, browserId: string, day: string): void {
    const { sql } = this.ctx.storage;
    sql.exec(
      "UPDATE usage SET count = count - 1 WHERE day = ? AND what = ? AND who = ? AND count > 0",
      day,
      what,
      browserId,
    );
    sql.exec("UPDATE totals SET count = count - 1 WHERE day = ? AND what = ? AND count > 0", day, what);
  }

  /**
   * Deletes what is kept under one name, a trip's or a browser's. The totals for
   * everyone stay, and so do the watches of the browser's other trips: each trip
   * frees its own place, because a watch without one would get around the limit.
   */
  forget(browserId: string): void {
    this.ctx.storage.sql.exec("DELETE FROM usage WHERE who = ?", browserId);
    this.releaseWatch(browserId);
  }
}
