# Svara × CHIMERA — physical voice foundation

This development branch begins the Svara vocal synthesis rebuild **inside CHIMERA itself**. Unlike Svara Lab's older standalone source/filter PCM instrument, this uses the existing Rust physical-model voice: changing articulatory geometry shapes the airway and its sound, and telemetry from that same model drives the 2D/3D head. CHIMERA is MIT-licensed, copyright © 2026 Jameson Hodge. Retain upstream copyright notices and inspect each bundled third-party asset's license.

## Delivered first milestone

- A native Rust Devanagari language frontend, routed with English, Korean, and Russian through CHIMERA's existing lyric-to-syllable architecture.
- Twenty-five Sanskrit varga consonants (velar, palatal, retroflex, **new dental**, labial); voiceless stop aspiration expressed through the planner's VOT controls; voiced aspirates through its breathy-voice flag; homorganic nasals and distinct dental tongue/teeth targets.
- Devanagari dependent vowels/mātrās, inherent a, long vowels, virāma/conjuncts, anusvāra, visarga, chandrabindu, and danda chant punctuation.
- Speak accepts Sanskrit Devanagari. Its Sanskrit phonetic chart plays any selected consonant with a selected vowel via the **actual CHIMERA acoustic engine**, with IPA chart retained.
- Sing accepts Sanskrit lyrics, uses its existing keyed melody and note planner, and offers Shiva and peace-mantra examples. Existing Record video and physical anatomy telemetry are available.
- Original English features, body options, voice and 3D rendering remain in place.

This milestone does **not** yet implement arbitrary song uploads, automated lyrics recognition, transcription to notes, polyphonic SATB separation, or a multi-head performance arranger. It does not validate Sanskrit pronunciation by trained speakers. The screenshot supplies only a visual reference, not any audio or video to analyze.

## Accuracy boundaries

- Traditional Devanagari Sanskrit spelling retains implicit a (not Hindi-style schwa deletion). Palatal stops use CHIMERA's calibrated alveolo-palatal affricate approximation. Rhotic/central vowels stand in for Sanskrit syllabic ṛ/ḷ; these require additional articulatory targets.
- Vedic pitch accents, full Sanskrit prosody, rare phonemes, recitation style and nasal allophones remain research tasks. Mantra presets are text samples; not authentic chanting renditions.
- The original CHIMERA fork is based on a November 13 snapshot while upstream has advanced. Synchronize upstream separately after preserving this branch and performing conflict/regression checks; do not silently overwrite Sanskrit changes.

## Future song-to-choir pipeline

1. **Upload** an owned/licensed audio file (WAV, MP3, FLAC, OGG or MP4). Decode and keep local by default. User-provided MIDI/MusicXML and timed lyrics take priority over inferred values.
2. **Separate stems** with an opt-in local model such as Demucs or BS-RoFormer. A generic vocal stem does not inherently separate soprano/alto/tenor/bass voices. Flag unresolved overlaps.
3. **Recover lyrics** with music-aware speech recognition, optional user-provided corrections and word/phoneme forced alignment. Sanskrit requires language-specific models, not English-only recognition.
4. **Recover notes** with mono/multi-pitch tracking (pYIN/CREPE/Basic Pitch as candidates), beat grid, onset/end detection and confidence estimates. A blended choir cannot always be assigned correctly to independent singers; support manual correction.
5. **Edit a canonical performance score:** each voice has track ID, language, body preset, note events, syllable/IPA timeline, pitch curves, expression, start/end and confidence. The same performance events drive CHIMERA's gesture scheduler and scene animation.
6. **Perform with independent physical voices** for lead and harmonies, not pitch-shifted copies. Profile per-voice CPU, enable offline rendering, create stems and a mixed master.
7. **Animate and export video** using CHIMERA's existing 3D anatomy and DuetPage/recording patterns: configurable one/two/three/four/many heads, wireframe or realistic views, karaoke captions, oscilloscope and spectrogram; 9:16 portrait and 16:9 landscape.
8. **Add Sanskrit chant modes** for classical and Vedic accents, metrical patterns, svaras, rāgas and tāla. Use properly licensed reference phoneme recordings, expert listening, acoustic measurements and public-domain source texts.

## Integration contract proposal

Format: svara-chimera-score v1 (proposed, NOT yet implemented). Each project records source media hash/rights metadata, timing/tempo, individual singing voices, language/script, phonemes, note pitches, durations and confidence; user corrections are stored separately from automatic estimates.

## Quality gates

- Cargo tests for all 25 phonemes, physically distinct dental/retroflex targets, aspiration/murmur settings, matras, virama, anusvara and Vedic omissions.
- Frozen dependency TypeScript check and Rust-to-WASM build on CI before production.
- Browser smoke tests on Android Chrome, desktop browsers and Safari. Confirm audio worklet latency, numerical stability, loading, memory, no data upload and no regressions to existing English playback.
- Listen to blinded reference contrasts with Sanskrit speakers. Evaluate dental/retroflex, aspiration, breathy voice, sibilants, vowel length and multisyllable chanting before claiming authentic accuracy.

## References

- CHIMERA source and architecture: https://github.com/jamesondh/chimera-vocal-synth
- Language frontends: https://github.com/jamesondh/chimera-vocal-synth/blob/main/docs/language-front-ends.md
- Five Sanskrit articulation places: https://sanskritguide.com/03_Chapter_3_Five_Birthplaces_of_Sound.html
- Music extraction research: https://github.com/lachlanchen/Musia and https://github.com/jckuan/A-Cappella-Transcription
- Svara Lab: https://github.com/Aggredicus/Svara-Lab

Copyright boundary: do not bundle third-party copyrighted music, lyrics, reference voices or model weights without proper rights/licensing. Physical voice generation is not equivalent to cloning a particular singer.
