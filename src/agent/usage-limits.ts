import { DurableObject } from "cloudflare:workers";
import { DAILY_LIMITS, type Limited, MAX_WATCHES } from "../domain/limits";

const EVERYONE = "everyone";

/** Counts what all visitors use in a day. There is one instance, so the totals are exact. */
export class UsageLimits extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS usage (day TEXT, what TEXT, who TEXT, count INTEGER, PRIMARY KEY (day, what, who))",
    );
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS watches (who TEXT PRIMARY KEY, until TEXT)");
    // Added later, to tell a watch from the one that replaced it.
    const columns = ctx.storage.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('watches')").toArray();
    if (!columns.some(({ name }) => name === "watch")) {
      ctx.storage.sql.exec("ALTER TABLE watches ADD COLUMN watch TEXT NOT NULL DEFAULT ''");
    }
  }

  /** Reserves one of the places for price watches until a date. A browser has one place at most. */
  reserveWatch(
    browserId: string,
    until: string,
    today = new Date().toISOString().slice(0, 10),
    watchId = "",
  ): boolean {
    const { sql } = this.ctx.storage;
    sql.exec("DELETE FROM watches WHERE until < ? OR who = ?", today, browserId);
    const { count } = sql.exec<{ count: number }>("SELECT count(*) AS count FROM watches").one();
    if (count >= MAX_WATCHES) return false;
    sql.exec("INSERT INTO watches (who, until, watch) VALUES (?, ?, ?)", browserId, until, watchId);
    return true;
  }

  /** Frees the place of one watch, or of any watch when none is named. A later watch keeps its place. */
  releaseWatch(browserId: string, watchId?: string): void {
    const { sql } = this.ctx.storage;
    if (watchId === undefined) sql.exec("DELETE FROM watches WHERE who = ?", browserId);
    else sql.exec("DELETE FROM watches WHERE who = ? AND watch IN (?, '')", browserId, watchId);
  }

  /** Uses one unit and returns true, or returns false when a limit is reached. */
  take(what: Limited, browserId: string, day = new Date().toISOString().slice(0, 10)): boolean {
    const { sql } = this.ctx.storage;
    sql.exec("DELETE FROM usage WHERE day < ?", day);
    const used = (who: string) =>
      sql
        .exec<{ count: number }>("SELECT count FROM usage WHERE day = ? AND what = ? AND who = ?", day, what, who)
        .toArray()[0]?.count ?? 0;

    const { browser, total } = DAILY_LIMITS[what];
    if (used(browserId) >= browser || used(EVERYONE) >= total) return false;
    for (const who of [browserId, EVERYONE]) {
      sql.exec(
        "INSERT INTO usage VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1",
        day,
        what,
        who,
      );
    }
    return true;
  }

  /** Returns one unit that was taken on that day for something that never happened. */
  giveBack(what: Limited, browserId: string, day: string): void {
    this.ctx.storage.sql.exec(
      "UPDATE usage SET count = count - 1 WHERE day = ? AND what = ? AND who IN (?, ?) AND count > 0",
      day,
      what,
      browserId,
      EVERYONE,
    );
  }

  /** Deletes what is kept for one browser. The totals for everyone stay. */
  forget(browserId: string): void {
    this.ctx.storage.sql.exec("DELETE FROM usage WHERE who = ?", browserId);
    this.releaseWatch(browserId);
  }
}
