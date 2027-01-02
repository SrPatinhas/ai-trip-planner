import { expect, test } from "@playwright/test";
import { open } from "./open";

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

test("a call may read the microphone", async ({ page }) => {
  let sound = 0;
  // The demo has no calls. So the page is told that this is no demo, and the server's part of the call is played here.
  await page.routeWebSocket(/\/agents\/trip-agent\//, (socket) => {
    const server = socket.connectToServer();
    // The server first says that there is no call. Before that, an answer from here would be taken back.
    const greeted = Promise.withResolvers<void>();
    server.onMessage((data) => {
      socket.send(typeof data === "string" ? data.replaceAll('"demo":true', '"demo":false') : data);
      if (typeof data === "string" && data.includes('"type":"status"')) greeted.resolve();
    });
    socket.onMessage((data) => {
      if (typeof data !== "string") return void sound++;
      const { type } = JSON.parse(data) as { type?: string };
      if (type === "start_call") {
        void greeted.promise.then(() => {
          socket.send(JSON.stringify({ type: "audio_config", format: "mp3", sampleRate: 16_000 }));
          socket.send(JSON.stringify({ type: "status", status: "listening" }));
        });
      } else if (!["hello", "end_call", "start_of_speech", "end_of_speech", "interrupt"].includes(type ?? "")) server.send(data);
    });
  });
  const problems = await open(page);
  await page.getByRole("tab", { name: "Voice" }).or(page.getByRole("button", { name: "Voice", exact: true })).first().click();
  await page.getByRole("button", { name: "Start a call" }).click();
  await expect.poll(() => sound).toBeGreaterThan(5);
  expect(problems).toEqual([]);
});
