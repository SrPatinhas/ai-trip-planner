import { expect, type Page, test } from "@playwright/test";
import { open, say } from "./open";

const choose = (page: Page, list: RegExp) =>
  page.getByRole("region", { name: list }).getByRole("button", { name: /^Choose option 1/ }).click();

test("plans a trip, and books it only after each item is approved", async ({ page }) => {
  const problems = await open(page);
  await say(page, "Lisbon to Rome, 12 to 16 May, 1 person, €900");
  await page.getByRole("button", { name: "No transport" }).click();
  await choose(page, /^Flights/);
  await expect(page.getByText(/Would you like a hotel/).last()).toBeVisible();
  for (const answer of ["a hotel", "anywhere", "€200"]) await say(page, answer);
  await choose(page, /^Places to stay/);

  const showPlanner = page.getByRole("button", { name: "Show the trip planner" });
  const booking = page.getByRole("region", { name: "Booking" });
  await expect(page.getByText(/Your trip comes to/).last()).toBeVisible();
  if (!(await booking.isVisible())) await showPlanner.click();
  await booking.locator("[name^=givenName]").fill("Test");
  await booking.locator("[name^=familyName]").fill("Traveller");
  await booking.locator("[name^=bornOn]").fill("1990-01-01");
  await booking.locator("[name=email]").fill("test@example.com");
  await booking.locator("[name=phone]").fill("+351210000000");
  await booking.getByRole("button", { name: /^Save/ }).click();
  await booking.getByRole("button", { name: "Book this trip" }).click();

  const approve = booking.getByRole("button", { name: /^Approve €/ });
  await expect(approve).toHaveCount(1);
  await expect(booking.getByText("Booked (test)")).toHaveCount(0);
  await approve.click();
  await expect(booking.getByText("Booked (test)")).toHaveCount(1);
  await approve.click();
  await expect(page.getByRole("region", { name: "Your trip is booked" })).toBeVisible();

  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(sideways, "scrolls sideways").toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});
