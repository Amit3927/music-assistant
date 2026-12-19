# What changed, build by build

Update with `.\.venv\Scripts\python.exe -m app.update` (see README, "Updating to a new build"). Your `data\` folder is never touched.

## Build 27 (2026-12-19): a calm dashboard you arrange yourself
- The top bar keeps only Start listening, the level, Sa and raga, the Dashboard / Practice / Knowledge map tabs, ◆ Map and ☰. Mic, gate, names, tuner, songs, record, freeze and feedback are in the ☰ sheet.
- Screens: hide any with ✕, bring them back from **+ Screens**, drag a title to move, drag the corner to resize. Hidden screens stop drawing.
- Layouts: Play, Study a song, Everything, plus your own with "Save as…". They're kept in `data\ui\layout.json`, so updates keep them.
- Ctrl+K finds any screen, layout, setting or tool. One help line at the bottom explains whatever you point at.
- Every move (screens, sheet, drawers, tabs, the Now and tuner needles) runs on one spring: quick, a small overshoot, then still.
- Spectrogram: each swara of the raga is labelled on the left with its Western note and Hz; the pointer readout shows swara, note, Hz and cents.

## Build 25 (2026-12-16): first packaged release
- One-command upgrade from a downloaded ZIP (`python -m app.update`). It backs up the current code, keeps `data\` and `.venv\`, installs packages only when they changed, checks the new build starts and puts the old one back if it doesn't. `--rollback` goes back a build.
- The map's database records its own version, so later builds can upgrade it in place without losing anything.

## Build 24: Practice inside the full app
- Practice (clickable neck and keyboard) and the knowledge map together in one top bar.

## Build 23: knowledge map
- 3D map of moments, patterns, ragas, concepts, feelings and notes, each drawn from its own sound. Quiet links, physics that settles, lenses and your own dimensions.
- ◆ Map (or M) on every screen keeps the last seconds of playing, with noise cutting and rasa or free-word feelings.
- Raga body and raga lab.
- Debugging: Ctrl+Shift+D panel, `data\logs\app.log`.

## Build 22: Practice screen
- Clickable guitar neck and 3-saptak keyboard: explore, find it, name it, by ear, steps, raga walk, tanpura.

## Build 21: Dissect view, raga map as a fretboard, note spectrogram
## Build 20: Pattern analyser (kit lanes, cycle grid, 3D tunnel and kit)
## Build 19: Stem workbench (fix stems by hand)
## Builds 15–18: safe song import (MP3 via ffmpeg, no crashes), readable song views
## Builds 8–14: laptop mic made reliable on Windows; start button, 20-minute spectrogram, swara wheel, raga chooser, your track
## v0 (2026-12-12): live spectrogram, pitch as swaras, overtones, strikes, raga map, recording
