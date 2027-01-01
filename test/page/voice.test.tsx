import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { VoiceTransport } from "agents/voice/client";
import { useVoiceAgent } from "agents/voice/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { workingOn } from "../../src/lib/working";
import { CallBar } from "../../src/components/voice/call-bar";
import { CallProvider } from "../../src/components/voice/call-provider";
import { type Mode, ModeSwitch } from "../../src/components/voice/mode-switch";
import { Orb } from "../../src/components/voice/orb";
import { VoiceMode } from "../../src/components/voice/voice-mode";
import type { Send } from "../../src/lib/unsent";
import { SpeechTransport } from "../../src/lib/voice-transport";

vi.mock("agents/voice/react", () => ({ useVoiceAgent: vi.fn() }));

const calls = { startCall: vi.fn(async () => {}), endCall: vi.fn(), toggleMute: vi.fn() };
const library = { status: "idle", error: null, connected: true, isMuted: false, interimTranscript: null, audioLevel: 0 };
const nothing = async () => null;
const say = { onSend: async () => null, onChoose: async () => null, onSearch: async () => null, onPlace: async () => null, onPlanner: () => {}, dates: { onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake: async () => null }, onView: nothing };

let change: (next: Partial<typeof library> | { status: string; error: string | null }) => void;
let transport: SpeechTransport;

function Page({ trip = initialTripState, onSend = say.onSend, form, formRequest }: { trip?: TripState; onSend?: Send; form?: ReactNode; formRequest?: number }) {
  const [mode, setMode] = useState<Mode>("voice");
  const talk = { conversationId: "voice", trip, ...say, onSend };
  return (
    <CallProvider conversationId="voice">
      <ModeSwitch mode={mode} onMode={setMode} />
      {mode === "voice" ? <VoiceMode {...talk} form={form} formRequest={formRequest} /> : <Chat {...talk}><CallBar working={workingOn(trip)} /></Chat>}
    </CallProvider>
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const state = () => screen.getByRole("status").textContent;
const inCall = (status: string, more: Partial<typeof library> = {}) => act(() => change({ status, ...more }));

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  vi.mocked(useVoiceAgent).mockImplementation((options) => {
    const [now, setNow] = useState(library);
    change = (next) => setNow((before) => ({ ...before, ...next }) as typeof library);
    transport = options.transport as SpeechTransport;
    return { ...now, ...calls } as unknown as ReturnType<typeof useVoiceAgent>;
  });
});

describe("voice mode", () => {
  it("focuses an already open form when requested, but leaves focus alone on mount", () => {
    const form = <section data-trip-form tabIndex={-1}>Trip form</section>;
    const { rerender } = render(<Page form={form} formRequest={1} />);
    const fields = screen.getByText("Trip form");
    expect(document.activeElement).not.toBe(fields);
    rerender(<Page form={form} formRequest={2} />);
    expect(document.activeElement).toBe(fields);
    expect(Element.prototype.scrollTo).toHaveBeenCalledOnce();
  });

  it("labels translated planner replies and English fallbacks individually", () => {
    render(<Page trip={{ ...initialTripState, language: "de", messages: [
      { id: "1", role: "assistant", text: "Rome is warm.", local: "Roma é quente.", localLanguage: "pt" },
      { id: "2", role: "assistant", text: "It is sunny." },
    ] }} />);
    expect(screen.getByText("Roma é quente.").lang).toBe("pt");
    expect(screen.getByText("It is sunny.").lang).toBe("en");
  });

  it("returns focus to the conversation after the focused form button closes", async () => {
    function WithForm() {
      const [open, setOpen] = useState(true);
      return <Page form={open && <button onClick={() => setOpen(false)}>Close the form</button>} />;
    }
    render(<WithForm />);
    await userEvent.click(button("Close the form"));
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "Conversation" }));
  });

  it("starts a call only from its button", async () => {
    render(<Page />);
    expect(calls.startCall).not.toHaveBeenCalled();
    expect(vi.mocked(useVoiceAgent).mock.lastCall![0].enabled).toBe(false);
    await userEvent.click(button("Start a call"));
    expect(calls.startCall).toHaveBeenCalledOnce();
    expect(state()).toBe("Connecting…");
    expect(document.activeElement).toBe(button("End call"));
  });

  it("waits for the connection, and does not go on by itself after an error", async () => {
    render(<Page />);
    act(() => change({ connected: false }));
    await userEvent.click(button("Start a call"));
    expect(calls.startCall).not.toHaveBeenCalled();
    act(() => change({ connected: true }));
    expect(calls.startCall).toHaveBeenCalledOnce();
    act(() => change({ status: "idle", error: "Microphone access denied." }));
    expect(screen.getByRole("alert").textContent).toBe("Microphone access denied.");
    expect(calls.endCall).toHaveBeenCalledOnce();
    expect(state()).toBe("Not in a call");
  });

  it("writes out who is talking", async () => {
    render(<Page />);
    inCall("listening");
    expect(state()).toBe("Listening");
    inCall("thinking");
    expect(state()).toBe("Thinking…");
    inCall("speaking");
    expect(state()).toBe("Speaking. Talk to interrupt.");
    // The server has sent everything, but the user still hears it.
    act(() => transport.onplaying!(true));
    inCall("listening", { isMuted: true });
    expect(state()).toBe("Speaking");
    act(() => transport.onplaying!(false));
    expect(state()).toBe("Muted");
  });

  it("keeps the call when the user switches to the chat and back", async () => {
    render(<Page />);
    inCall("listening");
    await userEvent.click(button("Chat"));
    expect(screen.getByRole("group", { name: "Voice call" }).textContent).toContain("Listening");
    await userEvent.click(button("Mute"));
    expect(calls.toggleMute).toHaveBeenCalledOnce();
    await userEvent.click(button("Voice"));
    expect(state()).toBe("Listening");
    expect(calls.endCall).not.toHaveBeenCalled();
    expect(calls.startCall).not.toHaveBeenCalled();
    await userEvent.click(button("End call"));
    expect(calls.endCall).toHaveBeenCalledOnce();
  });

  it("stops reading aloud when the call ends offline", async () => {
    render(<Page />);
    inCall("speaking", { connected: false });
    const silence = vi.spyOn(transport, "silence");
    await userEvent.click(button("End call"));
    expect(silence).toHaveBeenCalledOnce();
    expect(calls.endCall).toHaveBeenCalledOnce();
  });

  it("shows nothing about calls in the chat without one", async () => {
    render(<Page />);
    await userEvent.click(button("Chat"));
    expect(screen.queryByRole("group", { name: "Voice call" })).toBeNull();
  });

  it("interrupts only while the planner speaks", async () => {
    render(<Page />);
    const interrupt = vi.spyOn(transport, "interrupt");
    inCall("listening");
    await userEvent.click(button("Interrupt"));
    expect(interrupt).not.toHaveBeenCalled();
    inCall("speaking");
    await userEvent.click(button("Interrupt"));
    expect(interrupt).toHaveBeenCalledOnce();
  });

  it("turns the sound off and on", async () => {
    render(<Page />);
    const setSound = vi.spyOn(transport, "setSound");
    inCall("listening");
    await userEvent.click(button("Sound off"));
    await userEvent.click(button("Sound on"));
    expect(setSound.mock.calls).toEqual([[false], [true]]);
  });

  it("has no calls in demo mode", () => {
    render(<Page trip={{ ...initialTripState, demo: true }} />);
    expect(state()).toBe("Calls are off in demo mode");
    expect(screen.queryByRole("button", { name: "Start a call" })).toBeNull();
  });

  it("lets the user send a failed answer again or discard it, under the same ID", async () => {
    const details = { origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2, budget: 900 };
    const trip = { ...initialTripState, details: { ...initialTripState.details, ...details } } as TripState;
    const onSend = vi.fn<Send>(async () => "Not connected.");
    const { rerender } = render(<Page trip={trip} onSend={onSend} />);
    const notSent = () => screen.queryAllByText("Not connected.");
    const ids = () => new Set(onSend.mock.calls.map(([, , id]) => id)).size;
    await userEvent.click(button("No transport"));
    expect(notSent()).toHaveLength(1);
    await userEvent.click(button("Try again"));
    // Pressing the same answer again is another try too.
    await userEvent.click(button("No transport"));
    expect(onSend).toHaveBeenCalledTimes(3);
    expect(ids()).toBe(1);
    expect(notSent()).toHaveLength(1);
    // The agent had it after all.
    const [text, , id] = onSend.mock.calls[0]!;
    rerender(<Page trip={{ ...trip, messages: [{ id, role: "user", text }] }} onSend={onSend} />);
    expect(notSent()).toHaveLength(0);
    await userEvent.click(button("No transport"));
    expect(ids()).toBe(2);
    await userEvent.click(button("Discard"));
    expect(notSent()).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "Conversation" }));
    await userEvent.click(button("Chat"));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" }).value).toBe("");
  });

  it("shows the last lines of the conversation, and leaves the rest to the chat", () => {
    const messages = [1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), role: "user" as const, text: `line ${n}` }));
    render(<Page trip={{ ...initialTripState, messages }} />);
    expect(screen.queryByText("line 2")).toBeNull();
    expect(screen.getByText("line 3")).toBeTruthy();
    expect(screen.getByText("line 6")).toBeTruthy();
  });
});

it("keeps the orb still for people who asked for less motion", () => {
  const { container, rerender } = render(<Orb state="speaking" level={() => 1} small={false} />);
  const orb = () => container.querySelector<HTMLElement>("[data-state]")!;
  expect(orb().dataset.moves).toBe("true");
  window.matchMedia = ((query: string) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  rerender(<Orb state="speaking" level={() => 1} small />);
  expect(orb().dataset.moves).toBe("false");
  expect(orb().style.getPropertyValue("--level")).toBe("0");
});

describe("SpeechTransport", () => {
  const speech = new ArrayBuffer(8);
  /** Half a second of speech that gets louder. */
  const measure = async () => ({ seconds: 0.5, levels: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] });
  function connect(measured = measure) {
    const socket = { connected: true, sendJSON: vi.fn(), sendBinary: vi.fn(), connect: vi.fn(), disconnect: vi.fn() } as unknown as VoiceTransport;
    const transport = new SpeechTransport(() => socket, measured);
    const heard = vi.fn();
    const playing = vi.fn();
    transport.onmessage = heard;
    transport.onplaying = playing;
    transport.connect();
    const receive = async (data: string | ArrayBuffer | Blob | object) => {
      const isRaw = typeof data === "string" || data instanceof ArrayBuffer || data instanceof Blob;
      socket.onmessage!(isRaw ? data : JSON.stringify(data));
      await vi.advanceTimersByTimeAsync(0);
    };
    return { socket, transport, heard, playing, receive };
  }
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
  afterEach(() => void vi.useRealTimers());

  it("knows how loud the planner is, and until when it is heard", async () => {
    const { transport, playing, receive } = connect();
    await receive(speech);
    await receive(speech);
    expect(playing.mock.calls).toEqual([[true]]);
    await vi.advanceTimersByTimeAsync(110);
    expect(transport.level()).toBe(0.3);
    // The second part starts when the first one ends.
    await vi.advanceTimersByTimeAsync(500);
    expect(transport.level()).toBe(0.3);
    await vi.advanceTimersByTimeAsync(400);
    expect(playing.mock.lastCall).toEqual([false]);
    expect(transport.level()).toBe(0);
  });

  it("stops what was already received, and tells the server only while it speaks", async () => {
    const { socket, transport, heard, playing, receive } = connect();
    await receive({ type: "status", status: "speaking" });
    await receive(speech);
    transport.interrupt();
    expect(socket.sendJSON).toHaveBeenCalledExactlyOnceWith({ type: "interrupt" });
    expect(JSON.parse(heard.mock.lastCall![0])).toEqual({ type: "playback_interrupt" });
    expect(playing.mock.lastCall).toEqual([false]);
    await receive({ type: "status", status: "listening" });
    transport.interrupt();
    expect(socket.sendJSON).toHaveBeenCalledOnce();
  });

  it("reads answers with a voice of the browser, and doesn't listen to itself", async () => {
    const said: { text: string; lang: string; onend: () => void }[] = [];
    const cancel = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { getVoices: () => [{ lang: "en-GB" }, { lang: "pt-PT" }], speak: (one: never) => said.push(one), cancel });
    const { socket, transport, playing, receive } = connect();
    const sent = () => new Uint8Array(vi.mocked(socket.sendBinary).mock.lastCall![0]).some(Boolean);
    const answer = { type: "transcript_end", text: "Custa 317.32 euros. Qual prefere?" };
    await receive(answer);
    expect(said).toEqual([]);
    transport.readsIn = "pt";
    await receive(answer);
    expect(said.map(({ text, lang }) => [text, lang])).toEqual([["Custa 317.32 euros.", "pt-PT"], ["Qual prefere?", "pt-PT"]]);
    expect(playing.mock.lastCall).toEqual([true]);
    expect(transport.level()).toBeGreaterThan(0);
    transport.sendBinary(new Uint8Array([1, 2]).buffer);
    expect(sent()).toBe(false);
    said.forEach(({ onend }) => onend());
    await vi.advanceTimersByTimeAsync(400);
    expect(playing.mock.lastCall).toEqual([false]);
    transport.sendBinary(new Uint8Array([1, 2]).buffer);
    expect(sent()).toBe(true);
    // The button stops it, and without a voice or sound it stays quiet.
    await receive(answer);
    transport.interrupt();
    expect(cancel).toHaveBeenCalled();
    expect(playing.mock.lastCall).toEqual([false]);
    said.length = 0;
    transport.readsIn = "it";
    await receive(answer);
    transport.readsIn = "pt";
    transport.setSound(false);
    await receive(answer);
    expect(said).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("drops speech that arrives after an interrupt, until the server confirms it", async () => {
    for (const stop of ["button", "voice"]) {
      const { socket, transport, heard, receive } = connect();
      const parts = () => heard.mock.calls.filter(([data]) => data instanceof ArrayBuffer).length;
      await receive({ type: "status", status: "speaking" });
      if (stop === "button") transport.interrupt();
      else transport.sendJSON({ type: "interrupt" });
      await receive(speech);
      expect(parts()).toBe(0);
      await receive({ type: "status", status: "listening" });
      await receive({ type: "status", status: "speaking" });
      await receive(speech);
      expect(parts()).toBe(1);
      // A connection that was lost never confirms it.
      transport.interrupt();
      socket.onopen!();
      await receive(speech);
      expect(parts()).toBe(2);
    }
  });

  it("drops speech after hanging up even if another answer starts before idle", async () => {
    const { transport, heard, receive } = connect();
    const parts = () => heard.mock.calls.filter(([data]) => data instanceof ArrayBuffer).length;
    await receive({ type: "status", status: "speaking" });
    transport.sendJSON({ type: "end_call" });
    await receive(speech);
    expect(parts()).toBe(0);
    await receive({ type: "status", status: "thinking" });
    await receive({ type: "status", status: "speaking" });
    await receive(speech);
    expect(parts()).toBe(0);
    await receive({ type: "status", status: "idle" });
    await receive({ type: "status", status: "speaking" });
    await receive(speech);
    expect(parts()).toBe(1);
  });

  it("does not play a part that was still being read when the speech stopped", async () => {
    const { transport, heard, receive } = connect();
    const blob = () => {
      const { promise, resolve } = Promise.withResolvers<ArrayBuffer>();
      return { part: Object.assign(new Blob(["x"]), { arrayBuffer: () => promise }), resolve };
    };
    const [late, first] = [blob(), blob()];
    await receive(late.part);
    transport.setSound(false);
    heard.mockClear();
    late.resolve(speech);
    await vi.advanceTimersByTimeAsync(0);
    transport.setSound(true);
    expect(heard).not.toHaveBeenCalled();
    // Parts keep their order, however long each one takes to read.
    const second = new ArrayBuffer(4);
    await receive(first.part);
    await receive(second);
    expect(heard).not.toHaveBeenCalled();
    first.resolve(speech);
    await vi.advanceTimersByTimeAsync(0);
    expect(heard.mock.calls).toEqual([[speech], [second]]);
    expect(heard.mock.calls[0]![0]).toBe(speech);
  });

  it("still follows a part that was being measured when the one before it ended", async () => {
    const slow = Promise.withResolvers<Awaited<ReturnType<typeof measure>>>();
    const measured = vi.fn(measure).mockImplementationOnce(measure).mockImplementationOnce(() => slow.promise);
    const { transport, playing, receive } = connect(measured);
    await receive(speech);
    await receive(speech);
    await vi.advanceTimersByTimeAsync(600);
    expect(playing.mock.lastCall).toEqual([false]);
    slow.resolve(await measure());
    await vi.advanceTimersByTimeAsync(110);
    expect(playing.mock.lastCall).toEqual([true]);
    expect(transport.level()).toBe(0.3);
  });

  it("drops the speech and nothing else while the sound is off", async () => {
    const { transport, heard, playing, receive } = connect();
    transport.setSound(false);
    heard.mockClear();
    await receive(speech);
    await receive({ type: "transcript", role: "assistant", text: "Hello" });
    expect(heard.mock.calls).toEqual([[JSON.stringify({ type: "transcript", role: "assistant", text: "Hello" })]]);
    expect(playing).not.toHaveBeenCalled();
    transport.setSound(true);
    await receive(speech);
    expect(heard.mock.lastCall).toEqual([speech]);
  });

  it("follows the client when it stops the speech by itself", async () => {
    for (const message of [{ type: "transcript", role: "user", text: "Wait" }, { type: "status", status: "idle" }]) {
      const { playing, receive } = connect();
      await receive(speech);
      await receive(message);
      expect(playing.mock.lastCall).toEqual([false]);
    }
    const { transport, playing, receive } = connect();
    await receive(speech);
    transport.sendJSON({ type: "interrupt" });
    expect(playing.mock.lastCall).toEqual([false]);
  });

  it("still plays speech that can't be measured", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { heard, playing, receive } = connect(async () => Promise.reject(new Error("unknown format")));
    await receive(speech);
    expect(heard).toHaveBeenCalledWith(speech);
    expect(playing).not.toHaveBeenCalled();
  });

  it("hears nothing more from a socket that it left", async () => {
    const { socket, transport, heard } = connect();
    transport.disconnect();
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect(socket.onmessage).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    expect(transport.connected).toBe(false);
  });
});
