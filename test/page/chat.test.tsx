import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { withoutReceived } from "../../src/lib/unsent";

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

it("takes a message back out of the box when the agent has it after all, but not what was typed since", async () => {
  const { sent, open } = waitingChat("received");
  const { rerender } = open();
  const show = (messages: ChatMessage[]) =>
    rerender(<Chat conversationId="received" messages={messages} busy={false} listId={null} onSend={async () => true} />);
  await userEvent.type(box(), "to Rome{Enter}");
  await act(async () => sent[0]!.answer(false));
  expect(box().value).toBe("to Rome");
  const received: ChatMessage[] = [{ id: sent[0]!.id, role: "user", text: "to Rome" }];
  show(received);
  expect(box().value).toBe("");
  await userEvent.type(box(), "in May");
  show([...received]);
  expect(box().value).toBe("in May");
});

it("takes away the card of a failed message that the agent has after all", () => {
  const failed = [{ id: "a", text: "to Rome", listId: null }, { id: "b", text: "in May", listId: null }];
  const returned = { id: "c", text: "for two", listId: null };
  expect(withoutReceived({ draft: "for three", failed, returned }, new Set(["a", "c"]))).toEqual({ draft: "for three", failed: [failed[1]] });
  expect(withoutReceived({ draft: " for two ", failed: [], returned }, new Set(["c"]))).toEqual({
    draft: "",
    failed: [],
  });
  const same = { draft: "", failed };
  expect(withoutReceived(same, new Set())).toBe(same);
});
