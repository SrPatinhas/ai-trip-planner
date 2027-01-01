import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { type ChatMessage, initialTripState, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { Settings } from "../../src/components/settings";
import { LanguageContext } from "../../src/lib/use-language";
import { emptyDetails } from "../../src/domain/trip";

const nothing = vi.fn(async () => null);
function show(trip: Partial<TripState>, onSend = vi.fn(async () => null)) {
  Element.prototype.scrollTo = vi.fn() as never;
  render(
    <LanguageContext value={trip.language ?? "pt"}>
      <Chat conversationId={crypto.randomUUID()} trip={{ ...initialTripState, language: "pt", ...trip }} onSend={onSend} onChoose={nothing} onSearch={nothing} onPlace={nothing} onPlanner={() => {}} onView={nothing as never} dates={{} as never} onForm={() => {}} />
    </LanguageContext>,
  );
  return onSend;
}
const messages: ChatMessage[] = [
  { id: "1", role: "user", text: "I want to go to Rome", local: "Quero ir a Roma" },
  { id: "2", role: "assistant", text: "Rome it is.", local: "Roma, então.", localLanguage: "pt" },
  { id: "3", role: "assistant", text: "It costs €90.", pending: true },
];

it("starts an empty chat in the language of the user", () => {
  show({});
  expect(screen.getByText(/^Fale-me da sua viagem/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Enviar" })).toBeTruthy();
  expect(screen.getByLabelText("Mensagem")).toBeTruthy();
});

it("shows both sides in it, and waits for a reply that is being translated", () => {
  show({ messages, busy: true });
  expect(screen.getByText("Quero ir a Roma")).toBeTruthy();
  expect(screen.getByText("Roma, então.").lang).toBe("pt");
  expect(screen.queryByText(/€90/)).toBeNull();
  expect(screen.getByText("A pensar…")).toBeTruthy();
});

it("keeps the language of a historical reply when settings change", () => {
  show({ messages, language: "de" });
  expect(screen.getByText("Roma, então.").lang).toBe("pt");
});

it("shows a reply in English when it has no translation", () => {
  show({ messages: [{ id: "3", role: "assistant", text: "It costs €90." }] });
  expect(screen.getByText("It costs €90.").lang).toBe("en");
});

it("says what a quick action means in the language of the user", async () => {
  const onSend = show({ messages, details: { ...emptyDetails, origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2, budget: 900 } });
  await userEvent.click(screen.getByRole("button", { name: "Sem transporte" }));
  expect(onSend).toHaveBeenCalledWith("Não, não preciso de transporte para o aeroporto.", null, expect.any(String));
});

it("is chosen in the settings", async () => {
  const onLanguage = vi.fn();
  render(<Settings open onOpenChange={() => {}} name="" onName={() => {}} language="en" onLanguage={onLanguage} currency={null} onCurrency={() => {}} ratesOf={null} ratesFailed={false} onDeleteAll={() => {}} />);
  await userEvent.selectOptions(screen.getByLabelText("Language of the chat and calls"), "Português");
  expect(onLanguage).toHaveBeenCalledWith("pt");
});
