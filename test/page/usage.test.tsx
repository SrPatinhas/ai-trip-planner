import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { UsageMeter } from "../../src/components/usage-meter";
import { type DailyUsage, noAiUse } from "../../src/domain/ai-use";
import { DAILY_LIMITS, type Limited } from "../../src/domain/limits";

const call = vi.hoisted(() => ({ inCall: false }));
vi.mock("../../src/components/voice/call-provider", () => ({ useCall: () => call }));

const left = Object.fromEntries(Object.entries(DAILY_LIMITS).map(([what, { browser }]) => [what, browser])) as Record<Limited, number>;
const usage = (ai: Partial<NonNullable<DailyUsage["ai"]>> | null = {}): DailyUsage => ({ ai: ai && { ...noAiUse, usedUp: false, ...ai }, left });
const line = () => screen.getByRole("button").textContent;

beforeEach(() => void (call.inCall = false));

it("shows what is used and left, and opens to the rest", async () => {
  const onRefresh = vi.fn();
  render(<UsageMeter usage={{ ...usage({ read: 30_000, written: 1_000 }), left: { ...left, prices: 1, manualPrices: 0 } }} busy={false} onRefresh={onRefresh} />);
  expect(line()).toBe("Daily limits: 1,005 of 10,000 Neurons");
  expect(onRefresh).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button"));
  expect(screen.getByText(/30,000 tokens read, 1,000 written: about 1,005 Neurons/)).toBeTruthy();
  expect(screen.getByText("Flight searches").nextElementSibling!.textContent).toBe("20");
  expect(screen.getByText(/estimate for everyone on this site/)).toBeTruthy();
  expect(screen.getByText("Price checks").nextElementSibling!.textContent).toBe("1");
  expect(screen.getByText('Checks with "Check now"').nextElementSibling!.textContent).toBe("0");
  expect(onRefresh).toHaveBeenCalledTimes(2);
});

it("counts the last messages of the day", () => {
  render(<UsageMeter usage={{ ...usage({ read: 0 }), left: { ...left, messages: 1 } }} busy={false} onRefresh={() => {}} />);
  expect(line()).toBe("Daily limits: 0 of 10,000 Neurons · 1 message left");
});

it("says in words that little or nothing is left", () => {
  const { rerender } = render(<UsageMeter usage={usage({ read: 320_000 })} busy={false} onRefresh={() => {}} />);
  expect(line()).toContain("Running low: 8,534 of 10,000");
  rerender(<UsageMeter usage={usage({ usedUp: true })} busy={false} onRefresh={() => {}} />);
  expect(line()).toMatch(/Free AI used up until \d\d:\d\d/);
});

it("has no Neurons and calls in the demo, and nothing before the first answer", async () => {
  const { rerender, container } = render(<UsageMeter usage={null} busy={false} onRefresh={() => {}} />);
  expect(container.textContent).toBe("");
  rerender(<UsageMeter usage={usage(null)} busy={false} onRefresh={() => {}} />);
  expect(line()).toBe("Daily limits: 60 messages left today");
  await userEvent.click(screen.getByRole("button"));
  expect(screen.queryByText("Voice calls")).toBeNull();
});

it("reads the numbers again after each answer and each call", () => {
  const onRefresh = vi.fn();
  const show = (busy: boolean) => <UsageMeter usage={usage()} busy={busy} onRefresh={onRefresh} />;
  const { rerender } = render(show(false));
  onRefresh.mockClear();
  rerender(show(true));
  expect(onRefresh).not.toHaveBeenCalled();
  rerender(show(false));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  call.inCall = true;
  rerender(show(false));
  call.inCall = false;
  rerender(show(false));
  expect(onRefresh).toHaveBeenCalledTimes(2);
});

it("refreshes at midnight UTC while the page stays open", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2027-01-01T23:59:59Z"));
    const onRefresh = vi.fn();
    const { unmount } = render(<UsageMeter usage={usage({ usedUp: true })} busy={false} onRefresh={onRefresh} />);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(999);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(onRefresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(86_400_000);
    expect(onRefresh).toHaveBeenCalledTimes(3);
    unmount();
    vi.advanceTimersByTime(86_400_000);
    expect(onRefresh).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
