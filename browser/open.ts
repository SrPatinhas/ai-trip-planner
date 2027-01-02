import { expect, type Page } from "@playwright/test";

/** Opens the app and returns what goes wrong on it, such as an error or something that the content policy blocks. */
export async function open(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  await page.goto("/");
  await expect(page.getByPlaceholder(/^Lisbon to Rome/)).toBeVisible();
  return problems;
}

/** Sends a message and waits for the planner's answer. */
export async function say(page: Page, text: string): Promise<void> {
  const answers = page.getByRole("group", { name: "Messages" }).getByText(/^Planner:/);
  const before = await answers.count();
  await page.getByPlaceholder(/^Lisbon to Rome/).fill(text);
  await page.keyboard.press("Enter");
  await expect.poll(() => answers.count()).toBeGreaterThan(before);
}
