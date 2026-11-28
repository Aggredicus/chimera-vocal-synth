# Song-to-CHIMERA Studio — first working vertical slice

**Built on the actual CHIMERA engine** (Rust vocal tract, FDTD airways, WASM AudioWorklet and shared anatomical telemetry). This increment is a **single dominant melody demonstration**, not a complete polyphonic source-separation or automatic song-to-lyrics system.

## How to use it

1. Open **Sing** and expand **Song → 3D voice studio**.
2. Select an owned or licensed audio recording (audio/wav, mp3, ogg, m4a, flac where your browser can decode it). The browser reads and analyzes it **locally**, with no server upload.
3. The pitch Worker estimates individual candidate notes from **the dominant monophonic pitch**. It does **not** identify lyrics or isolate singers from an arrangement. Prefer an isolated lead vocal or humming. In full pop mixes, the detected pitches may be bass or other instruments.
4. Enter the actual words or Sanskrit mantra in the **Lyrics** box, use **Reassign syllables**, then correct the note list: MIDI pitches, onset times, approximate hold durations, and associated syllable. The score accepts Devanagari via the CHIMERA Sanskrit frontend, as well as English.
5. Press **Perform with CHIMERA**. The estimated score, **not the audio waveform**, becomes a timed series of vocal gestures for the real physical engine. Watch the same simulated airway animate its own sound in 2D/3D.
6. Press **Record head video** for a portrait video using CHIMERA's existing recording pipeline (MP4 or WebM depending on browser support). Download an editable **JSON score** for re-import.
7. **Demo** works without an uploaded track, so the physical-synthesis and score workflow can be exercised offline.

## Technical components

- `src/song/performance.ts`: `svara-chimera-score` v1 JSON contract; bounds checks for pitch, time, tempo, note count, no external files, syllable assignment, chordless note sequence.
- `src/song/pitch.worker.ts`: worker-only, single-pitch YIN-style normalized difference. Pitch frames (~92ms hop) are voiced/energy-gated, median-smoothed and grouped into note events. It is **not a learned ASR** or polyphonic transcription model. Confidence is only a periodicity heuristic, not a calibrated probability of musical correctness.
- `src/ui/components/SongStudio.tsx`: upload, local browser decode, mono mix and approximate 11.025 kHz downsampling, audio reference player, live progress, score editor, JSON import/export, CHIMERA live playback, head video recording. The reference player is separate from the synthetic performance, not a secretly mixed stem.
- `src/ui/singing.ts`: `playPerformance` calls the existing Rust `planSong`, AudioWorklet `engine.schedule`, and the very same timeline / annotation / anatomy display used by `playTune`.
- `tests/song-studio.test.ts`: valid/invalid score, Sanskrit syllable mapping and synthetic sine-wave pitch recognition.
- `tests/song-studio-browser.ts`: end-to-end synthetic WAV file selection, local Worker pitch extraction, syllable assignment, audio Worklet physical voice start, narrow/wide browser viewport, 404/JS errors.

## Current limitations and honesty about accuracy

- Only one dominant pitched line is detected. Multiple simultaneous voices, chords, full mixes, percussion, pitch bends and unvoiced consonants **cannot** reliably be recovered by this heuristic. For isolated lead vocal only.
- Lyrics **must be entered or imported with a JSON score**; no automatic speech-to-text, lyric-to-audio alignment, or Sanskrit ASR is claimed yet.
- A gap between two detected notes is currently rendered as a **longer hold of the preceding vowel**, because CHIMERA's basic `planSong` takes sequential notes. The UI reports the total held-gap time; exact breaths and rests require a new silence-aware score planner.
- Tempo is user-editable and is used to convert durations into beats; a reliable beat map / automatic BPM detector is not yet built.
- Video export covers the single currently displayed anatomical head and the synthetic audio. Full multi-singer wireframe compositions, SATB layers and isolated multichannel rendering are not implemented.
- The score JSON contains lyrics and note metadata, not the uploaded recording. The original audio stays in browser memory for the tab and is not persisted or transmitted.
- A production-grade **song-to-choir** system will need an opt-in speech/music separation and transcription pipeline with separately licensed weights, a forced alignment editor, multi-voice score tracks, physical voice-render pooling, performance profiling, and multi-camera timeline/video export.
- Sanskrit vowels, ṛ, Vedic accents, timing and detailed articulation need native-speaker calibration, as documented in `svara-chimera-foundation.md`.

## Privacy and copyright

Uploaded audio is processed through the browser's local `File` and `AudioContext` APIs; the app has no media-upload endpoint, analytics addition or model-server dependency. Chrome/WebKit audio decoder behavior depends on supported file codecs. Analysis is limited to **80MB input and the first 180 seconds**, and the original file is never added to the repo, exported JSON or public Pages artifact.

Use music, lyrics and reference voices only when you own or have suitable permissions, particularly before distributing generated arrangements or videos. Preserve CHIMERA's MIT copyright and attribution; the upstream engine is retained, not rewritten.

## Next milestones

1. Real silent rests, phrase breaks, breath timings, pitch bends/vibrato and detailed waveform-onset alignment.
2. Optional on-device lyric transcription, word/phoneme forced alignment, human correction, and Sanskrit-trained recognition.
3. Polyphonic separation / multi-pitch analysis and **independent** SATB physical voice renders with controllable harmony and accurate sync.
4. Multi-head video arrangement composer: portrait/landscape layouts, wireframe realism options, cameras, overlay lyrics, synchronized stems and export.
5. Offline-first install packaging, large-file streaming/proxy analysis, benchmarks and mobile/Safari integration coverage.

See [CHIMERA foundation](svara-chimera-foundation.md) for the pronunciation model and further research roadmap.
