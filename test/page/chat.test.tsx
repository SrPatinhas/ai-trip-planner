import { act, render, screen } from "@testing-library/react";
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

/** A chat whose messages wait until the test answers them. */
function waitingChat(conversationId: string) {
  const sent: { id: string; text: string; answer: (sent: boolean) => void }[] = [];
  const onSend = (text: string, _list: string | null, id: string) =>
    new Promise<boolean>((answer) => void sent.push({ id, text, answer }));
  const open = () => render(<Chat conversationId={conversationId} messages={[]} busy={false} listId={null} onSend={onSend} />);
  return { sent, open };
}
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Message" });

it("sends a message again under the same ID after another conversation was open", async () => {
  const { sent, open } = waitingChat("b");
  const { unmount } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  await act(async () => sent[0]!.answer(false));
  unmount();
  open();
  expect(box().value).toBe("to Rome");
  await userEvent.type(box(), "{Enter}");
  expect(sent[1]).toMatchObject({ id: sent[0]!.id, text: "to Rome" });
});

it("shows and keeps a message that fails after the user left and came back", async () => {
  const { sent, open } = waitingChat("c");
  const { unmount } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  unmount();
  open();
  await userEvent.type(box(), "the next");
  await act(async () => sent[0]!.answer(false));
  await userEvent.type(box(), " one");
  expect(screen.getByRole("group", { name: "Message not sent" }).textContent).toContain("to Rome");
  expect(box().value).toBe("the next one");
});
