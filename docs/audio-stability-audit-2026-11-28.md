# Audio stability and repeated-voice quality audit — 2026-11-28

## Reported symptoms and code-level findings

Users reported intermittent **voice functions becoming unavailable after another voice** and **progressively harsher/clipping audio** on a mobile browser. Root cause cannot be conclusively inferred without a device recording and browser diagnostic log, but we confirmed several problematic paths in code:

1. **Fatal or suspended AudioWorklet is not recoverable.** Previously `AudioEngine.start()` trusted any existing `AudioContext`, even if its worklet had thrown, and the app's `started` state short-circuited future starts. The UI could keep offering Stop for a silent voice. Fixed with single-flight start, explicit running/error state, complete graph teardown and restart on a subsequent gesture, and a visible **Restart audio** control.
2. **Old audio-related state survives an engine failure.** Speech and singing had no notification that the audio graph was replaced. Fixed with `onReset` notifications that cancel old speech plans, song runs, recording hooks, and pending requests. A body/mode change also releases holds and stops outgoing creature calls.
3. **Text preparation races with mode changes.** Speak can wait for dictionary loading; after entering another mode, a late callback could still schedule a speech plan. Fixed with a monotonic cancellation revision and a mode check after async initialization.
4. **Mobile audio resumes can wait indefinitely.** The browser may leave `AudioContext.resume()` unresolved after an app background/foreground transition, keeping the initiating control disabled. Recovery now places a 3-second bound on the awaited resume so the UI becomes actionable again and the next user gesture can retry.
5. **Output gain creates avoidable clipping risk.** Native CHIMERA already has an internal peak limiter, but the close-mic Web Audio path subsequently applied a +9dB bass shelf, +3dB presence filter, and **2.2× makeup gain**, without a shared final compressor before the speaker/recorder tap. Reduced effects to +5dB shelf, +2dB presence and unity makeup; inserted a fixed shared compressor (−16dB threshold, 10:1, 3ms attack, 160ms release) and 0.7 output trim **before** the user's volume control. Both the normal and close-mic routes go through the same protection.
6. **Numerical instability can feed invalid PCM into the browser.** The worklet now detects non-finite native samples and silences/fails the affected block, allowing full engine reconstruction. Values beyond full-scale receive a final safety mapping, although physically realistic output stays within its earlier internal limiter.

## Output graph

```
Rust airway → WASM AudioWorklet → normal ──────────────────┐
                                  close-mic: shelf → EQ → compression → unity makeup
                                                     └────┘
             → shared output compressor → -3.1 dB trim (0.7×) → user volume
             → speakers / spectrum analysers / MediaRecorder capture
```

The protection is deliberately downstream of the acoustic simulator: **no DSP substitutes for the physical glottis/tract**, and the 2D/3D anatomy still reads the same telemetry. Normal playback therefore retains CHIMERA's sound while avoiding a dangerously amplified signal chain.

## Diagnostics

- Read-only browser function `window.__chimeraAudioHealth()` reports `{ running, error, load, rms, peak }`. It measures **post-protection** output; no audio samples, user media or device identifiers are stored/transmitted.
- Top bar displays a user-invoked **Restart audio** button if the worklet reports a fault or audio startup fails. A near-full-scale warning appears if measured peak exceeds 0.97. This is not an automatic infinite restart loop.
- Do not call a peak lower than 1.0 “no distortion”; actual DAC/speaker levels, codec, CPU underruns and physical synthesis timbre remain separate matters.

## Automated regression gate

CI build compiles the original Rust FDTD → WASM pipeline, TypeScript, Vite, Sanskrit phonetics, uploaded-song score and audio playback. New Chrome-based QA on **390px** and **1440px** viewports:

- Repeats **Speak → Sing → Play → Beatbox → Bestiary → Speak** across three cycles, plus recording cancellation followed by another Sanskrit voice and male/female/child body changes. Uses actual user-facing controls and starts the physical engine every time.
- Checks that the engine remains running with no reported worklet error, no unhandled JS errors, no viewport overflow and finite, bounded post-output peak.
- A separate test explicitly suspends the real AudioContext, verifies next-voice resume, injects an authentic `processorerror` callback via a **test-only browser constructor wrapper** and clicks **Restart audio** to verify that an entirely new node is created and another Sanskrit phone plays. No debug controls or test injection methods are shipped in the live app.

## Results and limitations

Initial repeated-mode CI from commit `f4583de`: **PASS** with peak maxima **0.308** (390px) and **0.290** (1440px), compared to digital full scale 1.0, and no blocked function. Run [46179767544](https://github.com/Aggredicus/chimera-vocal-synth/actions/runs/46179767544). This is measured after the master limiter on generated browser audio; it does not prove the original device-specific clipping is gone.

Additional recovery tests are required to pass before merging. A 5–15 minute real-device Android test should run each mode, imported scores, body presets and video recording, then inspect the diagnostic values and subjective speaker/headphone results. Real-device iOS Safari and Android Chrome audio interrupt/background/resume behavior is not conclusively reproduced by desktop Chromium emulation.

## Performance/reversibility

- Preserve original Svara Lab and its Pages site.
- Keep fixes isolated on `fix/audio-session-stability-and-headroom`; merge only after CI passes.
- No new media endpoints, login, tracking, external model downloads or user-data collection.
- If any new processing audibly flattens plosives, tune the compressor thresholds after **licensed reference recording comparisons** rather than removing numerical safety.

## Manual Android acceptance checklist

1. Start Speak with Sanskrit क/ख/घ/ङ and rapid alternation. Switch to Sing and hear a tune.
2. Open Song Studio; play its demo and an audio-derived performance. Cancel a head-video recording and try another voice.
3. Switch to Beatbox with Mic FX toggled; stop, switch to Bestiary, play a call; return to Speak.
4. Repeat the sequence at least 5 times, including backgrounding the app and returning. No phantom Stop, silence, frozen waveform or cumulative distortion should result.
5. Observe output peaks and engine load; take note of anything near full scale or recurrent errors. Compare headphones and speaker with phone's system volume moderate.
