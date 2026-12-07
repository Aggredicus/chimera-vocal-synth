# Svara song library and recording-to-score workflow

Open **Sing → Song studio**. **Songs** contains a practice demo and locally imported or saved scores. Import a JSON file once; the title then appears in Songs. To retain edits, click Save to Songs. Export a portable JSON copy. Same-title saves replace the earlier copy. Up to 24 scores are retained on this browser, subject to its storage limits; no audio or video is stored in the library. Private browsing or disabled storage may make it session-only.

## From a recording to an editable song

1. Upload audio or video. Browser decoding of video containers varies; use an extracted WAV if needed. Alternatively, give the recording to a transcription assistant and request a version-1 JSON score in the format below.
2. Keep uncertain passages marked with low confidence; don't invent lyrics or a tonic. Identify the language from the source, rather than assuming all Hindustani music is Sanskrit. For a mixed voice/sitar recording, treat single-pitch estimates as candidates, not separated voices.
3. Import the JSON, check notes against the recording, enter verified lyrics, Calculate phonetics, and manually align syllables. An empty lyric uses the physical voice's fallback vowel. Reassign syllables is only a proportional guess.
4. Select the song from Songs and Perform with CHIMERA. The regular live head and pitch display use the Rust/WASM airway. Choose Sa and the desired reference tuning above the pitch roll.
5. Save to Songs after corrections. No external service is called by the app.

### Version-1 interchange

```json
{
  "format": "svara-chimera-score",
  "version": 1,
  "title": "Original practice phrase",
  "lyrics": "आ",
  "bpm": 90,
  "source": {"name": "manual exercise", "durationSeconds": 1.2, "method": "manual"},
  "notes": [
    {"midi": 50, "startSeconds": 0, "durationSeconds": 0.6, "confidence": 1, "syllableIndex": 0},
    {"midi": 57, "startSeconds": 0.6, "durationSeconds": 0.6, "confidence": 1, "syllableIndex": 0}
  ]
}
```

Use source-relative seconds, MIDI notes 24–108, confidence 0–1, nonnegative syllable indices and monotonically increasing start times. Existing score limits and validation apply. Version 1 quantizes to integer MIDI and holds gaps with the prior vowel; it cannot encode faithful rests, source-separated tracks or continuous meend curves. BPM is existing planner metadata, not a tempo-stretch operation.

## The string-length scale

For a uniform ideal string at unchanged tension and mass per unit length, f = sqrt(T/μ)/(2L). Set Sa to f₀ and L₀. A svara with frequency ratio r = f/f₀ has relative vibrating length L/L₀ = 1/r. The vertical coordinate is linear in this normalized length over the visible pitch range; time remains linear horizontally. Thus Pa (3/2) sits at 2/3 of Sa's length and upper Sa (2/1) at 1/2. Equal frequency intervals are not equal physical string distances. The actual telemetry trace uses its continuous F0, not a snapped svara.

The 5-limit grid is an explicitly chosen reference: 1, 16/15, 9/8, 6/5, 5/4, 4/3, 45/32, 3/2, 8/5, 5/3, 9/5, 15/8, 2. This is one rational chromatic model, not a claim that every rāga or singer uses these intonations. 12-TET is available as a comparison. The selected grid and tonic are visual references only; they do not retune the synthesizer or infer rāga. Green score events and amber live vocal F0 are distinguished. Dense labels are suppressed to avoid overlap, but grid lines remain.

## Copyright and privacy

No third-party recording, source-specific transcription, or lyrics are checked into the public repository. Import user-provided material on the device instead. Only the original practice example ships in code.

## Verification

The ratio tests cover inverse length, octave folding (including negative octaves), fifth placement, strict ordering and tonic translation. Run `bun run test`, `bun run typecheck`, `bun run lint:layout`, then a browser smoke test of the Songs selector, reload persistence, imported score performance, stop, and the Svara/Piano switch. No independent reviewer or native-engine run is implied by these tests.
