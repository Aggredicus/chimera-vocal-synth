/**
 * Main-thread side of the audio engine: AudioContext + worklet node + analyser, coalesced
 * parameter messages (at most one per animation frame per kind) and telemetry fan-out.
 */
import workletUrl from "../worklet/processor.ts?worker&url";
import { chimeraModule } from "../wasm/chimera.ts";
import { preferPlaybackSession } from "./session.ts";
import type { ToWorklet, FromWorklet, TelemetryMessage, PlannedMessage } from "../worklet/protocol.ts";
import type { BodyMix } from "../wasm/types.ts";
import type { HumanArtic } from "../wasm/types.ts";
import type { VoiceSource } from "../wasm/types.ts";

type Listener = (t: TelemetryMessage) => void;

export class AudioEngine {
  ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  analyser: AnalyserNode | null = null;
  /** unsmoothed, short-window analyser for the spectrogram */
  analyserFast: AnalyserNode | null = null;
  /** long time-domain window for the waveform scope */
  analyserScope: AnalyserNode | null = null;
  private master: GainNode | null = null;
  /** Final 4-ms time-constant stop fader, shared by speakers, analysers and recorded audio. */
  private stopGain: GainNode | null = null;
  private halted = false;
  private stopSerial = 0;
  /** Async preparations must check this before scheduling after an awaited start. */
  get stopVersion(): number { return this.stopSerial; }
  private safety: DynamicsCompressorNode | null = null;
  private initializing: Promise<void> | null = null;
  /** "close mic" chain: proximity bass, presence, compression (beatboxers cup the mic) */
  private micIn: AudioNode | null = null;
  private micOn = false;
  latest: TelemetryMessage | null = null;
  /** performance.now() when `latest` arrived */
  private latestAt = 0;
  /** load of the most recent telemetry of either kind */
  load = 0;
  sampleRate = 48000;
  private listeners = new Set<Listener>();
  private pendingArtic: Partial<HumanArtic> | null = null;
  private pendingTipFree: boolean | undefined;
  private pendingSource: Partial<VoiceSource> | null = null;
  private flushScheduled = false;
  private readyListeners = new Set<() => void>();
  private plannedListeners = new Set<(p: PlannedMessage) => void>();
  private resetListeners = new Set<() => void>();
  /** most recent planned utterance (for timelines) */
  lastPlan: PlannedMessage | null = null;
  private speakId = 0;
  error: string | null = null;
  lastError: string | null = null;
  restartCount = 0;

  /** Read-only, small diagnostic snapshot: no media data and no control commands.
   * Available to QA at window.__chimeraAudioHealth() on a local device. */
  constructor() {
    if (typeof window !== "undefined") Object.defineProperty(window, "__chimeraAudioHealth", {
      configurable: true, value: () => this.audioHealth(),
    });
  }

  audioHealth(): { running: boolean; error: string | null; load: number; rms: number; peak: number;
    context: string; worklet: boolean; sampleRate: number; micFX: boolean; telemetryAgeMs: number | null;
    lastError: string | null; restarts: number; halted: boolean; stopVersion: number } {
    const a = this.analyserFast;
    const info = {
      running: this.running, error: this.error, load: this.load, context: this.ctx?.state ?? "not started",
      worklet: !!this.node, sampleRate: this.sampleRate, micFX: this.micOn,
      telemetryAgeMs: this.latestAt ? Math.max(0, Math.round(performance.now() - this.latestAt)) : null,
      lastError: this.lastError, restarts: this.restartCount, halted: this.halted, stopVersion: this.stopSerial,
    };
    if (!a) return { ...info, rms: 0, peak: 0 };
    const b = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(b);
    let peak = 0, rms = 0;
    for (const v of b) { if (Number.isFinite(v)) { peak = Math.max(peak, Math.abs(v)); rms += v * v; } }
    return { ...info, rms: Math.sqrt(rms / b.length), peak };
  }

  /** The human voice's clock now (s), extrapolated from the latest telemetry; null if none. */
  voiceClock(): number | null {
    if (!this.latest) return null;
    return this.latest.t.clock + Math.min(0.25, (performance.now() - this.latestAt) / 1000);
  }

  private tap: MediaStreamAudioDestinationNode | null = null;

  /** What the speakers play, as a media stream (to record a clip); null before start(). */
  recordStream(): MediaStream | null {
    if (!this.ctx || !this.master) return null;
    if (!this.tap) {
      this.tap = this.ctx.createMediaStreamDestination();
      this.stopGain?.connect(this.tap);
    }
    return this.tap.stream;
  }

  get running(): boolean {
    return !!this.ctx && !!this.node && !this.error && this.ctx.state === "running";
  }

  /** Idempotent startup: callers may race while loading the first worklet.
   * A fatal worklet error requires an entirely fresh graph; a resumed empty context
   * would otherwise claim "running" yet be silent forever. */
  /** Never strand the button in "Starting..." if Safari/Android leaves resume pending
   * after a tab background/foreground transition. Each later tap is allowed to retry. */
  private async resumeContext(ctx: AudioContext): Promise<void> {
    if (ctx.state === "running") return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Audio resume timed out; tap again to retry")), 3000);
        }),
      ]);
      if ((ctx.state as AudioContextState) !== "running") throw new Error("Audio remains suspended; tap again to retry");
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  async start(): Promise<void> {
    if (this.initializing) return this.initializing;
    const job = this.startOrRecover();
    this.initializing = job;
    try { await job; }
    finally { if (this.initializing === job) this.initializing = null; }
  }

  private async startOrRecover(): Promise<void> {
    if (this.ctx && this.node && !this.error && this.ctx.state !== "closed") {
      if (this.ctx.state !== "running") await this.resumeContext(this.ctx);
      return;
    }
    // A worklet that traps no longer processes messages; discarding the entire graph is
    // essential before constructing a new voice. Stop all old outputs, including a recorder tap.
    if (this.ctx) {
      this.signalReset();
      this.restartCount++;
      const old = this.ctx;
      try { this.node?.disconnect(); this.master?.disconnect(); this.stopGain?.disconnect(); this.micIn?.disconnect(); this.safety?.disconnect(); }
      catch { /* stale/disconnected nodes */ }
      this.node = null; this.ctx = null; this.master = null; this.stopGain = null; this.safety = null; this.micIn = null;
      this.tap = null; this.analyser = null; this.analyserFast = null; this.analyserScope = null;
      this.latest = null; this.lastPlan = null; this.load = 0;
      // Preserve the next user tap's transient activation: waiting for old.close()
      // before new AudioContext.resume() can strand Android/Safari in a suspended state.
      void old.close().catch(() => {});
    }
    this.error = null;
    // 48 kHz whatever the device runs at (the browser resamples): the airway's cost grows with
    // the square of its rate, and a 192 kHz device took ~3x the CPU of 48 kHz and starved the
    // worklet (load 120-150%, no sound; issue #33)
    preferPlaybackSession();
    const ctx = new AudioContext({ latencyHint: "interactive", sampleRate: 48000 });
    // resume now, while the tap that called start() is still the current gesture: iOS Safari
    // refuses a resume() that comes after the awaits below (the context stays suspended, silent)
    const resumed = ctx.resume().catch(() => {});
    this.ctx = ctx;
    this.sampleRate = ctx.sampleRate;
    let node: AudioWorkletNode;
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      // the worklet instantiates the engine from the module compiled at startup (main.tsx)
      node = new AudioWorkletNode(ctx, "chimera", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { module: chimeraModule() } });
    } catch (e) {
      // without its worklet the context is empty: forget it, so a retry builds the graph again
      // instead of resuming a context with nothing in it (and reporting that the audio started)
      this.ctx = null;
      void ctx.close().catch(() => {});
      throw e;
    }
    this.node = node;
    const master = ctx.createGain();
    // Separate user volume (master) from fixed internal headroom/peak safety.
    master.gain.value = 0.8;
    this.master = master;
    const stopGain = ctx.createGain();
    stopGain.gain.value = this.halted ? 0 : 1;
    this.stopGain = stopGain;
    const safety = ctx.createDynamicsCompressor();
    safety.threshold.value = -16;
    safety.knee.value = 6;
    safety.ratio.value = 10;
    safety.attack.value = 0.003;
    safety.release.value = 0.16;
    this.safety = safety;
    const headroom = ctx.createGain();
    headroom.gain.value = 0.7;
    safety.connect(headroom).connect(master);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.6;
    this.analyser = analyser;
    const fast = ctx.createAnalyser();
    fast.fftSize = 2048;
    fast.smoothingTimeConstant = 0;
    this.analyserFast = fast;
    const scope = ctx.createAnalyser();
    scope.fftSize = 16384;
    this.analyserScope = scope;
    // close-mic chain: proximity effect (low shelf), presence peak, fast compressor, make-up
    const shelf = ctx.createBiquadFilter();
    shelf.type = "lowshelf";
    shelf.frequency.value = 120;
    shelf.gain.value = 5;
    const presence = ctx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 3500;
    presence.Q.value = 0.8;
    presence.gain.value = 2;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -28;
    comp.knee.value = 8;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    const makeup = ctx.createGain();
    // Previously 2.2x makeup plus a +9dB shelf could overload the output.
    makeup.gain.value = 1.0;
    shelf.connect(presence).connect(comp).connect(makeup).connect(safety);
    this.micIn = shelf;
    node.connect(this.micOn ? shelf : safety);
    // Place the hard-stop fader after master volume, before BOTH speaker and
    // recording/analyser taps. Muting only the speaker can leave a video recording noisy.
    master.connect(stopGain);
    stopGain.connect(ctx.destination);
    stopGain.connect(analyser);
    stopGain.connect(fast);
    stopGain.connect(scope);
    node.onprocessorerror = () => {
      if (this.node !== node) return;
      this.error = "The audio processor stopped; restart a voice to recover";
      this.lastError = this.error;
      this.signalReset();
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
    };
    node.port.onmessage = (e: MessageEvent<FromWorklet>) => {
      if (this.node !== node) return; // no stale message may poison a replacement
      const m = e.data;
      if (m.type === "telemetry") {
        this.latest = m;
        this.latestAt = performance.now();
        this.load = m.load;
        for (const l of this.listeners) l(m);

      } else if (m.type === "planned") {
        this.lastPlan = m;
        for (const l of this.plannedListeners) l(m);
      } else if (m.type === "ready") {
        for (const l of this.readyListeners) l();
      } else if (m.type === "error") {
        this.error = m.message;
        this.lastError = m.message;
        this.signalReset();
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        console.error("worklet:", m.message);
      }
    };
    // The first resume ran immediately in the touch handler. Its promise may never
    // settle on a suspended mobile audio session; the bounded retry above is definitive.
    void resumed;
    await this.resumeContext(ctx);
  }

  onTelemetry(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Notify voice owners when their active worklet is lost. Cancel stale buttons/recordings. */
  onReset(l: () => void): () => void {
    this.resetListeners.add(l);
    return () => this.resetListeners.delete(l);
  }

  private signalReset(): void {
    for (const l of this.resetListeners) {
      try { l(); } catch (error) { console.warn("Audio reset listener:", error); }
    }
  }

  onPlanned(l: (p: PlannedMessage) => void): () => void {
    this.plannedListeners.add(l);
    return () => this.plannedListeners.delete(l);
  }

  /** Send a gestural plan (times relative to now). Returns the request id. */
  schedule(plan: { gestures: import("../wasm/types.ts").Gesture[]; segments: import("../wasm/types.ts").PlannedSegment[]; end: number }, replace = true): number {
    const id = ++this.speakId;
    if (plan.gestures.length) this.resumeSound();
    this.send({ type: "schedule", gestures: plan.gestures, segments: plan.segments, end: plan.end, id, replace });
    return id;
  }

  stopSpeech(): void {
    this.send({ type: "stopSpeech" });
  }

  /**
   * Invalidate every sound producer and silence the actual post-DSP signal in a
   * few milliseconds. Canceling a score alone cannot stop a sustained gate,
   * resonating airway, or queued beat. Safe to call before audio has started.
   */
  hardStop(): void {
    this.stopSerial++;
    this.halted = true;
    this.lastPlan = null;
    const ctx = this.ctx, fader = this.stopGain;
    if (ctx && fader) {
      const t = ctx.currentTime;
      fader.gain.cancelScheduledValues(t);
      fader.gain.setTargetAtTime(0, t, 0.004);
    }
    // This message reaches the worklet as a single atomic stop for beat, score
    // and breath; the output fader protects against any queued tail.
    this.send({ type: "stopAll" });
  }

  /** Only a real new sound event unmutes; mode changes or Stop never do. */
  private resumeSound(): void {
    if (!this.halted) return;
    this.halted = false;
    const ctx = this.ctx, fader = this.stopGain;
    if (!ctx || !fader) return;
    const t = ctx.currentTime;
    fader.gain.cancelScheduledValues(t);
    fader.gain.setTargetAtTime(1, t, 0.008);
  }

  /** The output's RMS over the fast analyser's window (~40 ms); 0 before start(). */
  level(): number {
    const a = this.analyserFast;
    if (!a) return 0;
    const buf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(buf);
    let s = 0;
    for (const x of buf) s += x * x;
    return Math.sqrt(s / buf.length);
  }

  /**
   * Resolves once the output has stayed below `floor` for `hold` s, or after `max` s: a clip
   * mustn't open on the tail of what was sounding (a stopped song keeps ringing for a moment).
   */
  async quiet(floor = 0.003, hold = 0.15, max = 2): Promise<void> {
    const t0 = performance.now();
    let since = t0;
    while (performance.now() - t0 < max * 1000) {
      const t = performance.now();
      if (this.level() >= floor) since = t;
      else if (t - since >= hold * 1000) return;
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  onReady(l: () => void): () => void {
    this.readyListeners.add(l);
    return () => this.readyListeners.delete(l);
  }

  private send(m: ToWorklet): void {
    this.node?.port.postMessage(m);
  }

  /** Route the voice through the close-mic chain (on) or straight to the output (off). */
  setMic(on: boolean): void {
    if (on === this.micOn) return;
    this.micOn = on;
    if (!this.node || !this.master || !this.micIn || !this.safety) return;
    this.node.disconnect();
    this.node.connect(on ? this.micIn : this.safety);
  }

  setBeat(m: { steps?: import("../wasm/types.ts").BeatStep[] | (import("../wasm/types.ts").BeatStep | null)[]; bpm?: number; swing?: number; playing?: boolean }): void {
    if (m.playing === true) this.resumeSound();
    this.send({ type: "beat", ...m });
  }

  /** End the sung note (open-ended gestures) with this tag. */
  release(tag: number): void {
    this.send({ type: "release", tag });
  }

  /** Gestures planned on the main thread, times relative to arrival + lead (live playing). */
  scheduleGestures(gestures: import("../wasm/types.ts").Gesture[], lead = 0.006): void {
    if (gestures.length) this.resumeSound();
    this.send({ type: "schedule", gestures, segments: [], end: 0, id: ++this.speakId, replace: false, lead });
  }

  beatHit(id: string, note?: number, accent?: number): void {
    this.resumeSound();
    this.send({ type: "beatHit", id, note, accent });
  }

  setVolume(v: number): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.8)), this.ctx.currentTime, 0.02);
  }

  setBody(body: BodyMix): void {
    this.send({ type: "body", body });
  }

  gate(level: number): void {
    if (level > 0) this.resumeSound();
    this.send({ type: "gate", level });
  }

  /** Coalesced: many calls within a frame become one message. */
  setArtic(values: Partial<HumanArtic>, tipFree?: boolean): void {
    this.pendingArtic = { ...(this.pendingArtic ?? {}), ...values };
    if (tipFree !== undefined) this.pendingTipFree = tipFree;
    this.scheduleFlush();
  }

  setSource(values: Partial<VoiceSource>): void {
    this.pendingSource = { ...(this.pendingSource ?? {}), ...values };
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    const flush = () => {
      this.flushScheduled = false;
      if (this.pendingArtic || this.pendingTipFree !== undefined) {
        this.send({ type: "artic", values: this.pendingArtic ?? {}, tipFree: this.pendingTipFree });
        this.pendingArtic = null;
        this.pendingTipFree = undefined;
      }
      if (this.pendingSource) {
        this.send({ type: "source", values: this.pendingSource });
        this.pendingSource = null;
      }
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush);
    else setTimeout(flush, 16);
  }
}

export const engine = new AudioEngine();
