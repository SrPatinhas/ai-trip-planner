import { type VoiceTransport, type VoiceTransportCloseInfo, WebSocketVoiceTransport } from "agents/voice/client";

/** One reading of the loudness for each of these steps. */
const STEP_SECONDS = 0.05;

/** Turns encoded speech into its loudness over time, from 0 to 1. */
export type Measure = (audio: ArrayBuffer) => Promise<{ seconds: number; levels: number[] }>;

const measureSpeech: Measure = async (audio) => {
  // It decodes without playing. The copy is needed because decoding takes the original away.
  const sound = await new OfflineAudioContext(1, 1, 24_000).decodeAudioData(audio.slice(0));
  const samples = sound.getChannelData(0);
  const step = Math.round(sound.sampleRate * STEP_SECONDS);
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += step) {
    const part = samples.subarray(at, at + step);
    levels.push(Math.sqrt(part.reduce((sum, sample) => sum + sample * sample, 0) / part.length));
  }
  return { seconds: sound.duration, levels };
};

/**
 * The library's connection, with what the library doesn't offer: how loud the
 * planner speaks, whether it still does, silence, and a way to stop it. The
 * messages that it reads and adds are the ones of the library's own protocol.
 */
export class SpeechTransport implements VoiceTransport {
  onopen: (() => void) | null = null;
  onclose: ((info?: VoiceTransportCloseInfo) => void) | null = null;
  onerror: ((error?: unknown) => void) | null = null;
  onmessage: ((data: string | ArrayBuffer | Blob) => void) | null = null;
  /** Called when the planner starts and stops being heard. */
  onplaying: ((playing: boolean) => void) | null = null;

  private inner: VoiceTransport | null = null;
  private sound = true;
  private serverStatus = "idle";
  private interrupted = false;
  /** Drop speech after hanging up until the server confirms the call ended. */
  private endingCall = false;
  private playing = false;
  /** What is planned to play, on the page's clock in seconds. The client plays each part right after the one before. */
  private parts: { start: number; levels: number[] }[] = [];
  private end = 0;
  /** Goes up when the speech is stopped, so that a part that is still being read or measured doesn't count. */
  private generation = 0;
  private reading: Promise<void> = Promise.resolve();
  private measuring: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly create: () => VoiceTransport,
    private readonly measure: Measure = measureSpeech,
  ) {}

  static forAgent(agent: string, name: string): SpeechTransport {
    return new SpeechTransport(() => new WebSocketVoiceTransport({ agent, name }));
  }

  get connected(): boolean {
    return this.inner?.connected ?? false;
  }

  /** Each connection gets its own socket, and one that was left can't report anything any more. */
  connect(): void {
    if (this.inner) return;
    const inner = this.create();
    this.inner = inner;
    inner.onopen = () => {
      // The socket also opens again by itself, and then no answer to an interrupt comes any more.
      this.reset();
      this.onopen?.();
    };
    inner.onclose = (info) => this.onclose?.(info);
    inner.onerror = (error) => this.onerror?.(error);
    inner.onmessage = (data) => this.receive(data);
    inner.connect();
  }

  disconnect(): void {
    const { inner } = this;
    if (!inner) return;
    this.inner = null;
    this.reset();
    this.forget();
    inner.onopen = inner.onclose = inner.onerror = inner.onmessage = null;
    inner.disconnect();
  }

  sendJSON(data: Record<string, unknown>): void {
    // The client stops the speech itself when the user talks over it or hangs up.
    if (data.type === "interrupt" || data.type === "end_call") this.forget();
    if (data.type === "end_call") this.endingCall = true;
    if (data.type === "interrupt" && this.serverStatus === "speaking") this.interrupted = true;
    this.inner?.sendJSON(data);
  }

  sendBinary(data: ArrayBuffer): void {
    this.inner?.sendBinary(data);
  }

  /** Stops what the planner is saying. The server only stops sending, so what has arrived is stopped here. */
  interrupt(): void {
    // While the server listens, it would drop what the user is saying.
    if (this.serverStatus === "speaking") this.sendJSON({ type: "interrupt" });
    this.silence();
  }

  /** Without sound, the planner's words still appear on the screen. */
  setSound(on: boolean): void {
    this.sound = on;
    if (!on) this.silence();
  }

  /** How loud the planner is right now, from 0 to 1. */
  level(): number {
    const now = performance.now() / 1000;
    const part = this.parts.findLast(({ start }) => start <= now);
    return part?.levels[Math.floor((now - part.start) / STEP_SECONDS)] ?? 0;
  }

  private receive(data: string | ArrayBuffer | Blob): void {
    if (typeof data === "string") {
      this.read(data);
      this.onmessage?.(data);
    } else if (this.sound && !this.interrupted && !this.endingCall) {
      this.pass(data);
    }
  }

  /**
   * Gives a part of the speech to the client, in order. A browser delivers it as
   * a Blob, which takes a moment to read. The client would do that itself, and
   * then play the part even when the speech was stopped in the meantime.
   */
  private pass(data: ArrayBuffer | Blob): void {
    const { generation } = this;
    this.reading = this.reading.then(async () => {
      try {
        const audio = data instanceof Blob ? await data.arrayBuffer() : data;
        if (generation !== this.generation) return;
        void this.follow(audio);
        this.onmessage?.(audio);
      } catch (error) {
        console.warn("Could not read the speech", error);
      }
    });
  }

  private reset(): void {
    this.serverStatus = "idle";
    this.interrupted = false;
    this.endingCall = false;
  }

  /** The messages after which the client stops playing. */
  private read(text: string): void {
    let message: { type?: string; status?: string; role?: string };
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message.type === "status") {
      this.serverStatus = message.status ?? "idle";
      if (this.serverStatus !== "speaking") this.interrupted = false;
      if (message.status === "idle") this.endingCall = false;
    }
    const stops =
      message.type === "playback_interrupt" ||
      (message.type === "transcript" && message.role === "user") ||
      (message.type === "status" && message.status === "idle");
    if (stops) this.forget();
  }

  private silence(): void {
    this.forget();
    this.onmessage?.(JSON.stringify({ type: "playback_interrupt" }));
  }

  /** Measures a part and notes when it plays. The parts are measured in order. */
  private follow(audio: ArrayBuffer): Promise<void> {
    const { generation } = this;
    this.measuring = this.measuring.then(async () => {
      try {
        const { seconds, levels } = await this.measure(audio);
        if (generation !== this.generation) return;
        const now = performance.now() / 1000;
        const start = Math.max(now, this.end);
        this.parts = [...this.parts.filter((part) => part.start + part.levels.length * STEP_SECONDS > now), { start, levels }];
        this.end = start + seconds;
        this.setPlaying(true);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.rest(), (this.end - now) * 1000);
      } catch (error) {
        // Only the picture needs this. The speech itself plays anyway.
        console.warn("Could not measure the speech", error);
      }
    });
    return this.measuring;
  }

  /** The speech is stopped. */
  private forget(): void {
    this.generation += 1;
    this.rest();
  }

  /** Nothing plays now. A part that is still being measured can follow. */
  private rest(): void {
    clearTimeout(this.timer);
    this.parts = [];
    this.end = 0;
    this.setPlaying(false);
  }

  private setPlaying(playing: boolean): void {
    if (this.playing === playing) return;
    this.playing = playing;
    this.onplaying?.(playing);
  }
}
