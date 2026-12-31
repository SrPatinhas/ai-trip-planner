import { expect, it } from "vitest";
import { formatDateRange } from "../../src/domain/format";

it("does not repeat the month or year that both dates share", () => {
  expect(formatDateRange("2027-08-07", "2027-08-20")).toBe("7 – 20 Aug 2027");
  expect(formatDateRange("2027-08-21", "2027-10-03")).toBe("21 Aug – 3 Oct 2027");
  expect(formatDateRange("2027-12-28", "2028-01-03")).toBe("28 Dec 2027 – 3 Jan 2028");
});
