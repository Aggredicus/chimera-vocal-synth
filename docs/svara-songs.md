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

Use source-relative seconds, MIDI notes 24–108, confidence 0–1, nonnegative syllable indices and monotonically increasing start times. Existing score limits and validation apply. Version 1 remains backward-compatible: integer MIDI is the note anchor; optional pitchCurve samples carry continuous Hz. Legacy scores hold gaps with the prior vowel; expressive scores add approximate breath attenuation in clear gaps. This is not source separation or a faithful rest/phoneme alignment engine. BPM is existing planner metadata, not a tempo-stretch operation.

## The string-length scale

For a uniform ideal string at unchanged tension and mass per unit length, f = sqrt(T/μ)/(2L). Set Sa to f₀ and L₀. A svara with frequency ratio r = f/f₀ has relative vibrating length L/L₀ = 1/r. The vertical coordinate is linear in this normalized length over the visible pitch range; time remains linear horizontally. Thus Pa (3/2) sits at 2/3 of Sa's length and upper Sa (2/1) at 1/2. Equal frequency intervals are not equal physical string distances. The actual telemetry trace uses its continuous F0, not a snapped svara.

The 5-limit grid is an explicitly chosen reference: 1, 16/15, 9/8, 6/5, 5/4, 4/3, 45/32, 3/2, 8/5, 5/3, 9/5, 15/8, 2. This is one rational chromatic model, not a claim that every rāga or singer uses these intonations. 12-TET is available as a comparison. The selected grid and tonic are visual references only; they do not retune the synthesizer or infer rāga. Green score events and amber live vocal F0 are distinguished. Dense labels are suppressed to avoid overlap, but grid lines remain.

## Copyright and privacy

No third-party recording, source-specific transcription, or lyrics are checked into the public repository. Import user-provided material on the device instead. Only the original practice example ships in code.

## Verification

The ratio tests cover inverse length, octave folding (including negative octaves), fifth placement, strict ordering and tonic translation. Run `bun run test`, `bun run typecheck`, `bun run lint:layout`, then a browser smoke test of the Songs selector, reload persistence, imported score performance, stop, and the Svara/Piano switch. No independent reviewer or native-engine run is implied by these tests.

## Continuous pitch (meend, gamaka, āndolan)

Each note can have `pitchCurve`: an ordered array of 2–512 points, e.g. `[{"at":0,"hz":146.83,"confidence":0.9},{"at":0.5,"hz":165.2,"confidence":0.8},{"at":1,"hz":146.83,"confidence":0.9}]`. At is the fraction of the note's measured duration. The total limit is 2400 points and all frequencies must be 40–1200 Hz. Transposing scales the Hz values; changing duration stretches the curve. Clear in the note table returns that note to ordinary singing. Old scores still load. 

The local worker samples candidate F0 about every 25 ms, using normalized difference minima and fractional-lag refinement. It does not classify ornaments or separate overlapping voices. The imported pitch curves become strong, overlapping cosine-ramped F0 gestures on the existing voice clock, suppressing added vibrato in covered spans. The engine still blends base pitch and follows the target with its existing 30 ms response, so the amber output need not exactly match the green reference. Unobserved longer gaps receive breath attenuation, not guaranteed digital silence. The full gesture schedule must fit the existing 4000-record limit; split longer works. No ABI, native planner or engine change is required. 

For a recording already displaying colored pitch lines, an assistant may trace its moving playhead and map the labeled grid to approximate frequencies. Such a score is a diagram-derived estimate, not acoustic F0; identify the tonic, octave assumptions, track identity and any ambiguity. Keep recording-specific scores private. The browser continues to support a single physical voice; separate vocal and instrumental scores are not a simultaneous duet.


## Two-source guided separation and audition

When a recording has two known continuous pitch guides (e.g. vocal and sitar), the offline Python tool can extract soft-masked estimates from the original audio. It is not a general-purpose blind separator or a neural model.

```sh
python -m pip install numpy scipy
ffmpeg -i input.mp4 -vn -ac 1 -c:a pcm_f32le input.wav
python tools/separate-svara.py input.wav voice.chimera.json sitar.chimera.json output
python -m unittest discover -s tests -p 'test_svara_separation.py'
```

Input is a mono WAV (8–48 kHz, 0.5–60 seconds) and two existing version-1 contour scores with shared source time origin. Longer recordings should be split. The tool estimates independent octave and timing corrections from spectral harmonic evidence, searches offsets from −0.4 to +0.4 seconds, and builds soft spectral masks for each trajectory. Shared harmonics and unexplained sound are preferentially assigned to a residual. Inverse STFT uses the original mixture phase; the three stems sum approximately to the original waveform, which verifies reconstruction but does not establish separation quality. Calibration and RMS diagnostics are in report.json. Original sources, guide data and produced stems stay off git.

Open Sing → Song Studio → Voice / sitar stems. Import vocal.wav, sitar.wav, and optionally residual.wav. Play stems starts the decoded buffers at a single Web Audio clock time; individual gains, solo controls, Voice + sitar, All stems, and Stop support comparative listening. The original-audio mixer is separate from the physical voice synthesizer. It does not yet drive two simultaneous synthesized instruments or draw a combined live contour; use the existing individual score player for synthesized vocal contours. This is an audition aid, not a DAW.

For overlapping pitches, especially unison, a mono mixture is underdetermined; neither source can be independently verified without reference stems. Percussive attacks, breath, and sympathetic strings may leak or remain in residual. The method requires two guides; it does not automatically label or discover two performers from arbitrary mixed recordings. No browser build or native engine test is implied by the standalone numerical experiment.
