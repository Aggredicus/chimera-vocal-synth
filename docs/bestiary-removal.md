# Removal of Bestiary — 2026-11-28

Bestiary has been removed from the maintained **Svara × CHIMERA** fork at the user's request. This is a feature removal, not a temporary hidden tab.

## Removed

- Bestiary navigation, dedicated creature panel/canvas/tubes and specimen gallery
- Creature choice, calls, pitch-key routing and params from the React state and voice-mode transitions
- Creature-specific AudioWorklet commands, telemetry and output switching
- Rust creature vocal synthesis implementations (songbird, seal, alligator and elephant), syrinx/valve sources, generated tables and WebAssembly creature exports
- Creature CLI rendering command and implementation
- Bestiary CSS, design mockups and their generator entries, Rust/browser tests and creature golden output
- Obsolete CI and E2E assertions that attempted to enter Bestiary

## Preserved

- **Play**, **Speak**, **Sing**, **Beatbox** and the Song Studio
- CHIMERA's Rust human vocal-tract physics, source/filter coupling, physical articulation visualizer and its WebAssembly AudioWorklet
- Sanskrit Devanagari phoneme frontend and mantra features
- Existing audio safety/recovery and recording tools
- Body choices, notes, MIDI, voice/source controls and mobile layouts

## Verification before merge

1. Native Rust tests and TypeScript type checking
2. Build the CHIMERA WASM physical voice and Vite GitHub Pages bundle
3. Browser tests on 390px Android-style and 1440px desktop viewports, including mode switching, speech and beatbox functions, source audio and video recording
4. **Post-master audible-output measurements**, not merely checking that an AudioContext is running, for all four retained modes
5. Confirm the Bestiary tab and creature-only UI no longer exist

## Restoring later

This is reversible: the merged pull request preserves a complete Git history. Revert the removal commit/PR if the animal-voice technology is needed again. Upstream CHIMERA's own animal research and historic diagrams remain separately accessible from its MIT repository; this fork removes them from its released app and source tree.

**Historical docs:** Older design/research documents may describe Bestiary as part of the upstream design. They are marked as historical, not instructions or claims about this fork.

**Scope:** This change intentionally avoids redesigning the human audio engine during removal. The separate ongoing audio-issue investigation and compact Sanskrit keyboard branch are preserved for subsequent testing and integration.
