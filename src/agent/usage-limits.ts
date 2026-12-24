import { DurableObject } from "cloudflare:workers";
import { DAILY_LIMITS, type Limited } from "../domain/limits";

const EVERYONE = "everyone";

/** Counts what all visitors use in a day. There is one instance, so the totals are exact. */
export class UsageLimits extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS usage (day TEXT, what TEXT, who TEXT, count INTEGER, PRIMARY KEY (day, what, who))",
    );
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

  /** Deletes what is counted for one browser. The totals for everyone stay. */
  forget(browserId: string): void {
    this.ctx.storage.sql.exec("DELETE FROM usage WHERE who = ?", browserId);
  }
}
