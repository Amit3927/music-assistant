# What changed, build by build

Update with `.\.venv\Scripts\python.exe -m app.update` (see README, "Updating to a new build"). Your `data\` folder is never touched.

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
