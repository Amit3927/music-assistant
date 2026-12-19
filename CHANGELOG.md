# What changed, build by build

Update with `.\.venv\Scripts\python.exe -m app.update` (see README, "Updating to a new build"). Your `data\` folder is never touched.

## Build 30 (2026-12-19): guitar map, zoom in and see why
- A seek bar over the whole song: drag its window to scroll, drag the window's edges to zoom, or pick 10 s, 30 s, 1 min or whole. It follows the song while it plays.
- Chords you can read: only held chords get a name; quick passing chords hide behind a switch. Every change says what it does: → away, → pull, ✓ resolves home.
- Connections: a line runs through each phrase with every step named (step, skip, a fifth, octave). Filled notes belong to the chord under them, outlined notes lean outside it, and each chord's own notes are tinted behind it.
- **What's happening** at the playhead: part, chord and its job, the note (fret, role, inside the chord or not), which phrase and which play of it, the tension, in one sentence.
- **The story** of the stretch you're looking at: every chord change, phrase start and landing on Sa. Click one to go there.
- Cleaner from real stems: blips, very quiet notes and strays far from the playing are dropped; chords are voted over about 4 s; a phrase played again with a note or two changed now counts as the same phrase.

## Build 29 (2026-12-19): one play bar, and choose your screens in one place
- A play bar under the top bar, on every screen: pick a song (or Load a song…), play and pause (**Space** while a song is open), jump 5 s (**← →**), and a seek bar with the song's parts on top and its chords below, coloured by job. Hover it for the time, part and chord.
- Loop a stretch by shift-dragging on the bar, or with **[** and **]**. Slow to 50% or 75% without changing the pitch (it plays your loop, or the next minute).
- Beside the buttons: where you are now, e.g. "Part B · Gm, Gm is away → A in 2 s".
- **Customise screens** (top right) opens one panel: a switch for each screen, its width (S, M, L, Full), its height (short to very tall) and its place (↑ ↓), with a small preview. The dashboard changes behind it as you go.
- The Guitar map and every other view follow the same player.

## Build 28 (2026-12-19): guitar map
- A new screen, **Guitar map**, on the "Study a song" layout (or add it from **+ Screens**). Open a song and it maps the guitar stem over the whole song in one picture.
- Every note on a swara ladder (swaras, Western or both), Sa rows lit as home, ◆ where a phrase lands on Sa.
- Phrases that come back are grouped; pick one to see arcs joining every time it plays, its notes with the fret for each and that note's job, and "loop it" to loop the next play with A and B.
- Chords the guitar makes, coloured by job: home, near home, away, pull. What each note and each chord does in this song, how often, and where it usually goes next.
- Parts of the song that sound alike, lettered A, B, C, and a tension curve: how far the guitar sits from Sa and how hard its notes lean.
- Click anywhere on the picture to jump there; the white line follows the song.

## Build 27 (2026-12-19): a calm dashboard you arrange yourself
- The top bar keeps only Start listening, the level, Sa and raga, the Dashboard / Practice / Knowledge map tabs, ◆ Map and ☰. Mic, gate, names, tuner, songs, record, freeze and feedback are in the ☰ sheet.
- Screens: hide any with ✕, bring them back from **+ Screens**, drag a title to move, drag the corner to resize. Hidden screens stop drawing.
- Layouts: Play, Study a song, Everything, plus your own with "Save as…". They're kept in `data\ui\layout.json`, so updates keep them.
- Ctrl+K finds any screen, layout, setting or tool. One help line at the bottom explains whatever you point at.
- Every move (screens, sheet, drawers, tabs, the Now and tuner needles) runs on one spring: quick, a small overshoot, then still.
- Spectrogram: each swara of the raga is labelled on the left with its Western note and Hz; the pointer readout shows swara, note, Hz and cents.

## Build 26 (2026-12-19): chord flow
- Practice → **chord flow**: the seven chords of any thaat at fixed places: away on the left, home in the middle, pull on the right. Names as Sa Re Ga, C Dm, I ii V, or all at once.
- **mode** in the top bar: pick a thaat by its Western mode name (Dorian · Kafi, Lydian · Kalyan, …) or let it follow the raga. It opens chord flow.
- Tap a chord (or press 1–7) to hear it and add it to your loop. Hints show where each chord likes to go next and why (which swara leans a half step into which), and the feeling it tends to carry (a rasa you can re-tag).
- **App plays** loops it with a strum or keys at your pace. **You lead** waits for you to tap or strum the lit chord (the mic counts when listening and chords are on). **By ear** plays home, then a chord: find where it lives.
- **Shapes and moves**: one playable shape on the neck (open, middle or high), the next chord's shape as rings, and a line on each string for where that finger goes; on the keys, the three notes and where each slides. "Every place" shows all the spots instead.
- Paths people walk, "hear your loop in" any thaat (what changes and why), the chord's shape on the 12-swara circle, saved loops, and ◆ Map to keep a loop on your knowledge map, linked to its thaat.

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
