import { expect, test } from "@playwright/test";
import { open } from "./open";

test("runs no script that someone slipped into the page", async ({ page }) => {
  const problems = await open(page);
  const ran = await page.evaluate(async () => {
    const script = document.createElement("script");
    script.textContent = "window.slipped = true";
    document.body.appendChild(script);
    document.body.insertAdjacentHTML("beforeend", '<img src="data:," onerror="window.slipped = true">');
    await new Promise((resolve) => setTimeout(resolve, 300));
    return "slipped" in window;
  });
  expect(ran).toBe(false);
  expect(problems.join()).toContain("Content Security Policy");
});

test("gives every answer its own code for scripts", async ({ request }) => {
  const policies = await Promise.all([1, 2].map(async () => (await request.get("/")).headers()["content-security-policy"]));
  const [first, second] = policies.map((policy) => /'nonce-([\w-]{20,})'/.exec(policy!)?.[1]);
  expect(first).toBeTruthy();
  expect(first).not.toBe(second);
});
