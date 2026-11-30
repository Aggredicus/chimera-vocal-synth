# Audio Stop responsiveness audit — 2026-11-29

## Reported defect

The user reports that a visible **Stop** button does not consistently stop CHIMERA's audio. This is a release-blocking usability issue, especially on Android after changing modes.

## Confirmed code-level gaps

1. `PrimaryButton` used `disabled={starting || !!busy}`, so the user could **not press Stop while a voice was starting or being prepared**.
2. Speak and Sing Stop functions cancelled their gesture-score plan, not all independent sources. Native `engine_stop_speech` only calls `cancel_score()`, leaving **sustained gate, Beatbox sequencing, resonant physical-airway state, and post-effect tails** potentially audible.
3. The existing browser QA checked an `AudioContext` was running and that sound could be made. It **never asserted post-output silence after Stop**.
4. Speech pads and utterances could finish awaiting AudioWorklet startup **after Stop**, then send another plan.
5. No persistent Stop action was available outside the current tab's primary action; the separate `Stop recording` control ends a video file, not necessarily the sound.

## Implemented changes

- An explicit `stopAll()` in the shared application store cancels all text, song, beat, breath and held-note state; invalidates pending held key and speech starts; resets the UI immediately.
- `AudioEngine.hardStop()` sends one `stopAll` message to the worklet. The worklet cancels the beat scheduler, planned articulation, and lung gate together.
- A separate **4 ms time-constant** final gain stage silences speaker, analysers and the audio feed used by the recorder. It keeps the AudioContext alive, so the next deliberate event (`gate>0`, `schedule`, `beatHit` or `beat playing=true`) can re-arm it without loading WASM again.
- The Stop button remains enabled and says Stop throughout a pending/preparing or active run. A **Stop all audio** button is visible in all four modes. Video-recording cancellation remains a separate action.
- An incrementing stop generation prevents speech and Sanskrit pronunciation requests awaiting startup from scheduling after Stop.
- Mode switches silence the previous mode before the next one begins. Repeated Stop actions are safe.
- Read-only `__chimeraAudioHealth()` includes `halted` and `stopVersion` to support objective regression testing; it does not collect microphone, lyrics or recording contents.

## New objective quality gate

`tests/audio-stop-responsiveness-browser.ts` executes against the actual compiled physical Rust/WASM worklet in Chromium at mobile **390×844** and desktop **1440×844** resolutions.

For each resolution:
- Try Stop during first speech/WASM preparation, assert control **remains enabled**, and assert no speech restarts after initialization.
- Repeat two full rounds of Play/Breathe, Speak/Sanskrit, Sing and Beatbox.
- Verify there was real audible post-fader signal before each stop (`peak > 0.008`, `RMS > 0.001`).
- After clicking each mode's Stop in round one, and the persistent global Stop in round two, measure post-fader audio instead of merely checking UI state. It must stay below `peak < 0.004` and `RMS < 0.001` in two consecutive observations, with measured stop time **≤350 ms** including browser test/polling overhead.
- Verify `halted === true` after Stop and `halted === false` when playing again; repeated Stop and mode changes must not produce sound without an explicit fresh start.
- Fail on AudioWorklet errors, JavaScript exceptions, stale sound or delayed output; emit per-mode signal/latency values.

This is a CI upper bound, not an assertion that sound needs 350 ms to fade. The intended gain fade is ~20 ms. CI timing includes browser automation, audio-block scheduling and analyser-window latency. True acoustic-device output, Bluetooth latency, Android DSP starvation and foreground/background behavior require physical-device tests.

## Release

Merge only after Rust/WASM, TypeScript, existing mobile/audio tests and the new stop-latency gate are successful. Do not confuse a passing static type check with audible behavior. Changes are in `fix/instant-audio-stop-and-response-qa`, reversible through one pull request.

After deployment, acceptance on the user's Android phone should include: Stop during Speak preparation, a long Sanskrit phrase, a prolonged Sing performance, Beatbox, held Play breath, and a cross-mode video recording. If Stop fails again, use **Audio status → Copy diagnostics** to capture `halted`, `stopVersion`, `peak`, `load` and the AudioContext state.

## Follow-up static review — 2026-11-30

- Beatbox pad hits now capture the stop generation before waiting for audio startup, and verify both that generation and the current mode before scheduling. A queued hit must not unmute the voice after Stop or a tab switch.
- The browser test deliberately holds AudioWorklet module initialization so cold-start cancellation is exercised even on fast hosts. It separately checks Speak's own Stop and Beatbox pad cancellation via global Stop and mode switch at both viewport sizes. After startup completes, the test samples sustained silence and the stop latch for one second. The 350 ms acoustic-signal gate applies to warm playback only, not time spent loading the worklet.
- CI now explicitly runs `cargo test --workspace` before building WASM. The existing TypeScript, build, browser and audio checks remain mandatory for deployment.
- These are code-level findings and test definitions, not passing runtime results. CI and physical Android acceptance must still be verified before treating the fix as released.
