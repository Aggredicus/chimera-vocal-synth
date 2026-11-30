# Svara × CHIMERA | Mobile keyboard, phonetic preview and audio session QA

## Scope

This branch addresses the 2026-11-29 Android screenshot and follow-up request to restore the five-way selection preview. The goal is **not** to replace CHIMERA's acoustic Rust/WASM engine, nor to change license boundaries. The keyboard interaction and animation are independently implemented in the MIT fork with the original GPL Svara Lab design used as a visual/behavioral reference.

### Keyboard interaction

- Every key has one centred, large Devanagari character and four smaller directional characters. Main glyph geometry is pinned at 50%/50% rather than depending on the width of neighboring glyphs.
- Pointer-down opens an animated directional preview immediately; the central glyph is highlighted. Dragging moves the highlight live. Releasing on a directional swipe inserts that glyph and closes the preview.
- Holding at the centre for at least 330 ms then releasing leaves the five-way modal open, so the user can choose by a separate tap. Escape/cancel dismisses it safely.
- Pin, Unpin, Fold, Lock and cross-mode text destination controls remain intact; preview must fit within narrow mobile viewports.

### Explicit phonetic preparation

- **Speak**: editing is cheap. The calculated IPA preview and skipped-IPA-symbol indicators update only on clicking `Calculate phonetics`; pressing Speak still creates the current speech plan once as needed.
- **Sing**: setting lyrics stores the draft without running `lyricsToSyllables`. `Calculate phonetics` prepares the preview. A live piano key prepares a stale draft once on demand, and performing a complete song plans the current lyrics once.
- **Song Studio**: text and note edits no longer re-run phonetic analysis and score-to-voice conversion on each change. `Calculate phonetics` refreshes the preview and held-gap estimate; Reassign and Perform explicitly prepare the latest version when invoked.
- Song playback no longer stalls on downloading optional English G2P dictionaries, using existing local rules where necessary.
- Continuous animation and physically modeled airflow **remain active while the engine plays**; these are essential to the simulator and are different from text/phonetic preview recalculation.

### Recording and Play stability

- One independent global head-video control appears in the top bar for **Play, Speak, Sing and Beatbox**; it records the live canvas and CHIMERA's protected audio output and saves a local file.
- Recording does **not automatically start or stop the voice**. Users start a sound in the selected view, tap Record, change modes if desired, then tap Stop and Save.
- Concurrent recorders are blocked to avoid overwritten MediaRecorder owners or sharing a stale canvas capture.
- Play and Beatbox piano keys now request/recover an AudioContext before playing, not only Sing. Async start is associated with the session and press identity to avoid restoring a note after release or mode switch.
- This reduces known dead-start hazards but cannot guarantee that browser/device-specific audio interruptions and audible distortion are eliminated.

### Automated QA

- Existing Rust/WASM build and TypeScript checks.
- Existing voice/stem-browser and mobile playback tests.
- New `tests/keyboard-record-phonetics-browser.ts`: cold Play note/breath audio amplitude, recording across mode switches, centred glyph geometry, live five-way modal, long-press selection, manual Sing and Song Studio phonetics, and overflow/JavaScript errors, on 390px and 1440px Chrome.
- Updated old Sing tests to request Calculate when asserting the phoneme preview.

### Manual Android acceptance

On the Pixel/Android Chrome browser, test Speak, Play, Beatbox, and Sing sequentially, keep a Play note or breath going for a while, then record a head video and change modes while recording. Next open the compact Sanskrit keyboard, try quick taps, slow holds, left/right/up/down flicks, and check alignment. Enter a substantial Sanskrit mantra and confirm the IPA/phonetic previews do not change until Calculate is clicked. If the engine goes silent, use `Audio status → Copy diagnostics`.

**Release policy:** Keep this PR unmerged until current-head CI passes and its generated Pages build is available. The public site remains on the last green deployed revision meanwhile.
