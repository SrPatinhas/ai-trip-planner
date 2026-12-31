import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { Chat } from "../../src/components/chat";

beforeEach(() => {
  // jsdom has no layout, so it can't scroll.
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
});

it("keeps messages that failed inside the part that scrolls, so that the message box stays in reach", async () => {
  let answer = (_sent: boolean) => {};
  const onSend = () => new Promise<boolean>((resolve) => (answer = resolve));
  render(<Chat conversationId="a" messages={[]} busy={false} listId={null} onSend={onSend} />);
  const box = screen.getByRole("textbox", { name: "Message" });
  await userEvent.type(box, "to Rome{Enter}");
  await userEvent.type(box, "the next one");
  answer(false);
  const card = await screen.findByRole("group", { name: "Message not sent" });
  const scroller = card.closest(".overflow-y-auto");
  expect(scroller).not.toBeNull();
  expect(scroller!.contains(box)).toBe(false);
  expect(Element.prototype.scrollTo).toHaveBeenCalledTimes(1);
});
