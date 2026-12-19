# Music Assistant (prototype v0)

A private practice space that listens to you play and lets you see sound in
depth: the frequencies, the swaras you land on, how far you bend from them,
the overtones of every note, and the shape of your rhythm. It thinks in ragas,
taal and the ear. Chord names stay hidden unless you turn them on. It never plays a click, and never
gives you a score.

Everything runs on your laptop. The server listens on `127.0.0.1` only, so
nothing is reachable from outside, and nothing is uploaded anywhere. The only
time it touches the internet is to download the stem separation model once,
if you install that part.

## What you see

| View | What it shows |
|---|---|
| **Spectrogram** | Two ways to draw the sound (select in the panel head). **notes + overtones** (default): each note is a bar on its swara row, thicker when louder, labelled with its swara; its overtones are thin bars above it, labelled 2×, 3×…; other strong pitches sounding at the same time (the rest of a chord) are small blue marks (red if outside the raga). A strip below shows the energy in five bands: low, body, mid, presence and air. **heat map**: every frequency in the room as colour, with the white ticks on the right edge for the harmonics of the note you hold. Faint lines mark the swaras of your raga across all octaves (white = Sa, green = inside, red = outside). Hover anywhere to read the frequency and the nearest swara. |
| **Now** | The swara you're on, and a needle showing how many cents (¢, 1/100 of a semitone) you are above or below its true place. |
| **Raga map** | **fretboard** (default): your guitar neck (pick your tuning) with every raga note as a green disc labelled with its swara, Sa ringed, notes outside the raga crossed out. The note you play glows at every place it can be played. The ladder on the right lists the raga low to high with the semitone gap to each next note, and the strip below lists your last notes and their steps. **lanes**: your pitch as a trail over time across swara lanes. Green lanes are inside the raga, red lanes are its boundaries. The trail turns green on a swara inside the raga, red on one outside, and pale while you're gliding between them. |
| **Swara wheel** | Swaras placed around a circle at their real distance from Sa. Every swara sounding now lights up at once (no delay), and white lines join the ones sounding together. The strip beside it shows the last 6 seconds, one row per swara, so a chord shows as stacked bars. The fill is where you dwell; the arcs are how you move from swara to swara (your chalan). Click a swara to move it inside or outside your boundary and make your own raga. |
| **Overtones** | The first 16 harmonics of the note you're holding: their strength relative to the fundamental, which swara each one lands on (3rd = Pa, 5th = Ga, 7th = komal Ni…), and how far the pure harmonic sits from the fretted grid. A dot above or below a bar shows the string pulling that harmonic sharp or flat. |
| **Rhythm sculpture** | See below. |
| **Noticed** | Short observations, at most one every 12 seconds: where your phrases come to rest, which swara you're circling, a swara outside the raga that keeps coming up, a note you always play a little sharp, glides, which ragas your notes sit closest to, a 7-pulse shape running across your cycle, your tone getting brighter or darker. It doesn't teach or grade. Untick "on" to silence it. |

### Chords (optional)

Chord names are off by default. Tick **chords** on the Swara wheel and the Now
panel names the chord you're strumming, matched against a bank of 456 shapes
(38 kinds, from power chords and triads through 7ths, 9ths, 11ths, 13ths,
altered and sus chords, on all 12 roots). Under the name it shows the notes
that make it up, both as Western notes and as swaras from your Sa, plus other
names the same notes also fit. When a song is open, click the chord box to
switch between hearing you and hearing the song.

It reads the strongest pitches in the sound, so it works best on a clean
strum. Low strings ringing on, or a single melody note, can give a partial
match (a power chord or a bare triad).

### Pure or fretted

"Pure" places each swara where the ear tunes it against a drone (simple
ratios like 3/2 for Pa and 5/4 for Ga). "Fretted" uses the guitar's equal
grid. On a fretted guitar your Ga will read about +14¢ against pure Ga: that's
the fret, not you. Switch between the two to hear and see the difference.

### Rhythm without a click

There is no metronome and no "on time / late". Instead the app finds the cycle
in your own playing and wraps time around it:

- Every strike (a strum, a tap on the table, a knock on the guitar body, or a
  bol you say out loud like "dha", "na", "ka") becomes a point on a ring.
- Each cycle is a new ring stacked on the one before, so the sculpture grows
  into a tower.
- When you strike the same place in the cycle again, the two points join into a
  pillar. Patterns you repeat become glowing columns; new ideas stay loose
  points. If your pulse drifts, the pillars lean and twist, which shows the flow
  of time rather than an error.
- Strikes are sorted into three voices by sound: **low** (thump, dha, ge),
  **ring** (strum, na, tin) and **click** (knock, ka, te), at three radii.
- Rhythms running across the main cycle (say a 7-grouping over 16 pulses, or
  3 against 2) appear as separate tilted orbits outside the tower, each with a
  moon that travels at that layer's speed. Their brightness is how present that
  layer is in what you just played.

Controls: choose **Discover** to let it find the cycle, or pick a taal
(Teentaal, Jhaptaal, Rupak, Ektaal and others, plus odd counts like 7, 9, 11,
13) and it uses your own pulse for the matras and marks sam (X), khali (0) and
the vibhag claps. **hold** freezes the cycle length; **sam** (or the space bar)
puts sam where you just struck. **from above** turns the tower into a taal clock.

Drumming in your head: no kit needed. Tap on the desk, the laptop's palm rest,
or say bols near the mic. You can also use the keyboard: **F** or **J** = low,
**D** or **K** = ring, **S** or **L** = click.

## Reference songs

Open **☰ → Reference songs**, load an MP3, WAV, FLAC or OGG, and tick "split into stems".
It splits the song on your laptop's CPU into drums, bass, guitar, piano,
vocals and other (Demucs `htdemucs_6s`), then analyses each stem. Expect a few
minutes per song; you can keep playing while it works.

Then open the song and:

- mute, solo and set the level of each stem;
- pick which stem the views follow: its spectrogram appears under yours, its
  pitch trail (blue) runs beside yours on the raga map, its overtones stand
  next to yours, and its drums can feed the rhythm sculpture ("song" or "both");
- set an A–B loop to sit inside one phrase;
- press "use it" to take the song's Sa as yours.

Songs and stems are kept in `data/library/` on your laptop. Delete them from
the list with ✕.

### Fixing the stems by hand

The machine split is a guess, and drums are where it misses most (guitar
ringing inside the drum stem, a snare left in "other"). Press
**✂ fix the stems by hand** under the player to open the workbench:

- pick a stem at the top. "song, stem lit" shows the whole song with the part
  this stem holds lit in orange, so sound in the wrong place stands out;
- choose what should happen, then drag on the picture: a **box** (a time range
  and a pitch range), a **time slice** (all pitches, to crop in time) or a
  **band** (a pitch range for the whole song).
  - *give to*: everything in the box goes to this stem (or only what one stem holds there);
  - *take out of*: this stem lets go of it, to the stems that already hold that sound or to one you pick;
  - *keep only hits in*: the stem keeps its sharp attacks and lets go of the ringing part;
  - *pull hits into*: sharp attacks the other stems hold move into this stem;
- select an edit and press **before**, **after** or **what changes** (keys 1, 2, 3).
  The three loop together, so you can switch while listening;
- **apply to the whole song** renders every stem again; the player and all
  views then use your stems. "use machine split" switches back at any time;
- **export WAV** saves the stem (or the selected edit's time range) as a
  24-bit WAV at the song's own sample rate, in the song's `exports` folder.

Nothing is lost on the way: outside your boxes every sample stays exactly as
it was, and inside them sound only moves from one stem to another, so the
stems still add up to the song. Edits are a list you can switch off, reorder
or delete; the machine split is never overwritten. Songs split from build 19
on also keep a lossless (FLAC) copy of each stem, which the workbench uses.

## Pattern analyser

The **Pattern** panel shows how a piece is built, cycle by cycle (avartan by avartan). It works on the song open in Songs ("reference song") and on the last minutes of your own playing ("you, live").

- **Build-up strip** (top): one column per cycle and one row per kit piece and layer, so you see things come in and drop out. Letters on top (A, B, A′…) group cycles that sound alike. Click a column to look at it, double-click to play from there.
- **Cycle grid**: the matras of one, two or four cycles side by side, with sam marked X and vibhag lines. Every kit piece has its own row: crash/splash, china, ride, hi-hat, bells/cowbell, pads/tabla, snare, high tom, low tom, floor tom, kick, gong. Each dot sits where the hit really fell, so you can see it lean early or late, and a thin line shows how long it rings. Each pitched layer gets a row of notes with their swara (or C D E) and the step from the note before. A "sound" row per layer shows four bars per beat: loud, bright, tail (ring after the hit: reverb, delay, sustain) and grit (noise or distortion).
- **tracks**: show all tracks, or click one (drums, bass, guitar…) to look at it alone. Each row's name is written on the row, in its colour.
- **Dissect**: all tracks one above the other on the same matra grid, or one track large. Each pitched track shows its pitch line on swara lines with every note labelled and the step from the one before; each track also shows overtones 1–8, loudness, and its attacks with how many ms early (blue) or late (orange) of the grid they fall. Lines between tracks join attacks that land together and notes on the same swara (teal) or a Ma/Pa apart (gold). The count on top is how many tracks play on each beat. "⟲ loop this" plays the cycles on screen (or a mark you click) and speed 50 / 75 % slows it down without changing pitch.
- **Stacked**: pick one layer (the whole kit, one piece, or a layer's notes) and see every cycle under the one before, like a taal notebook.
- **Cycle length** is found from the repeats. You can pick another one, a taal or any number of beats, move sam a beat at a time, and halve or double the beat if the one found isn't the one you feel. Split each matra into 1–4 steps.
- **Tunnel** (3D): every cycle is a ring and the rings run into depth. Matras go round each ring (sam at the top, clockwise), every kit piece has its own radius (gong and kick inside, cymbals outside) and each pitched layer its own band further out, its notes as arcs whose radius follows the pitch. A groove that repeats makes a smooth tube; a fill, a new layer or a shifted accent breaks it. Your marks show as coloured arcs. Drag to turn, wheel to zoom, click a bead to look at it.
- **Kit** (3D): a big kit seen from the stool. Each piece lights up when it's struck and glows as long as it rings; round it on the floor, the current cycle as a clock with its hits as beads and a hand for now.
- **Marks**: drag across the grid to mark a stretch, name it and give it a colour. Marks are saved with the song (`data/library/<song>/pattern_user.json`; live marks in `data/pattern/`) and listed on the right; ⟲ loops that stretch.
- **Fixing the kit**: which kit piece a hit is gets guessed from where it sits in pitch, how noisy or pitched it is and how long it rings, so close pieces get mixed up. Right-click a dot to move it to the right piece or remove it; shift-click an empty cell to add one. Your fixes are saved too. The kit comes from the drums stem when the song was split, otherwise from the full mix (less clear).

## Chord flow (Practice → chord flow)

The seven chords of a thaat sit at fixed places: **away** on the left (Ma, Re), **home** in the middle (Sa, with its shadows Ga and Dha), **pull** on the right (Pa, Ni). Arrows show where the chord you are on likes to go next; the hints say why (a swara a half step from a note of the next chord leans into it). Name chords as Sa Re Ga, C Dm, I ii V or all; pick the thaat with **mode** in the top bar or the thaat box.

- Tap chords or press **1**–**7** to hear them and build a loop; **Backspace** takes the last one off. **Space** = app plays, **L** = you lead (tap, press, or strum it with listening and chords on), **E** = by ear (**R** hears it again).
- **Shapes and moves** puts one playable shape on the neck and keys, the next chord as rings, and the move of each finger and note between them.
- **Hear your loop in** replays the loop in another thaat and says what changed. Feelings are rasa tendencies, not rules: re-tag any chord in the panel on the right.

## Practice (no guitar needed)

The **Practice** button at the top opens a guitar neck and a keyboard you play with the mouse, or with the computer keys (A W S E D F T G Y H U J K go up from Sa). Everything uses the Sa, raga and tuning chosen at the top. Notes sound as a plucked string or a soft key; **tanpura** adds a Sa–Pa drone so you hear each note against Sa.

- **explore**: click anything to hear it and see its name, how far it is from Sa, and every other place on the neck where the same note lives. "show the raga" lights the raga's notes and crosses the others.
- **find it**: a swara is named; click a place where it lives.
- **name it**: a place on the neck or a key lights up and sounds; pick its name.
- **by ear**: Sa sounds, then a mystery note; click where it is.
- **steps**: the first note is shown and sounds, then a second; click where it went. The answer says the step in plain numbers (up 4, down 1).
- **raga walk**: click the raga up from Sa to Sa above and back down; the walked notes stay lit.

During a question the neck and keys are blank except Sa, which keeps its ring. After an answer every place the note lives lights up with its name. Options: only the raga's notes, any octave counts, frets 0–5 / 0–12 / 0–15, names as swara, C D E or both. A right answer moves on by itself; "show me" gives the answer; N or Space asks the next one, R plays it again, Esc closes. The count (right on the first try) is for this sitting only and isn't saved.
## Knowledge map

A 3D map of what you play, hear and think, linked in one place. The design is in `docs/knowledge-map/SPEC.md`.

- **◆ Map** (top of every screen, or press **M**): saves the last seconds of playing as a moment. Drag the slider for how far back (it stops where you pressed stop), draw a box on the strip to cut noise, pick a feeling (the nine rasas) or type your own word and take a suggestion from the Natyashastra. The raga, pitch, cycle and loudness come from the analysis already running; nothing is worked out twice.
- **Play bar** (build 29): under the top bar on every screen. Pick a song, Space plays and pauses, ← → jump 5 s, shift-drag on the bar (or [ and ]) loops a stretch, 50% / 75% slows it down. The bar shows the song's parts and chords; hover it for details.
- **Dashboard** (build 27): **Customise screens** switches screens on and off and sets their width, height and order; or hide a screen with ✕, drag a title to move it, drag the corner to resize. Switch layouts (Play, Study a song, Everything) or keep your own with **Save as…**; they live in `data/ui/layout.json`. Settings and tools are under **☰**. **Ctrl+K** finds anything. The line at the bottom explains whatever you point at.
- **Guitar map** (build 28, a screen; on the "Study a song" layout or from **+ Screens**): open a song and it maps the guitar stem (or any track you choose) over the whole song. Every note sits on a swara ladder with Sa lit as home, phrases that come back are grouped so you can see how they loop (arcs), each place a phrase lands on Sa gets a ◆, chords are coloured by their job (home, near home, away, pull) and a curve shows how far the guitar is from Sa. Below: each phrase with the fret for every note and a "loop it" button, and what each note and each chord does in the song. Click the picture to jump there. It follows the Sa you set in the top bar. Build 30 adds a seek bar to zoom and scroll, chord moves (→ away, ✓ resolves home), lines through each phrase with every step named, a "what's happening" panel at the playhead and the story of the stretch you're looking at.
- **Knowledge map** (top bar): every moment, pattern, raga, concept, feeling and note as a shape drawn from its own sound. Drag dimension chips onto X, Y, Z, colour, size and slice; make your own dimensions, also from formulas. Links stay hidden until you hover or select; drag the **+** handle onto another node to link, **L** shows all of them. Double-click a raga to open its body and the raga lab.
- Everything is saved on this laptop in `data\map\` (`map.db`, clips in `clips\`). "Export as Markdown" writes one file per node with `[[links]]`, so the folder opens in Obsidian.

## Finding problems

- **Ctrl+Shift+D** opens a debug panel: live frames per second, the engine's state, how long the map takes to draw, the slowest server calls and the latest page errors.
- Every server error, slow call (over 2 s) and page error goes to `data\logs\app.log`. Send that file when something breaks.
- In the browser console (F12), `ma.map`, `ma.data` and `ma.timings` show the map's live state.

## Recording

The round button in the top right records you, quietly, with no questions.
Press it again to stop. Each take is saved in `data/sessions/` as a WAV file
plus a small JSON file with the pitch and strikes. Nothing is saved unless
you press it.

## Setup on Windows 11

You need Python and this folder. No audio interface needed: the laptop's
built-in mic works with an acoustic guitar. Setup uses only PowerShell
commands, so it works with Smart App Control turned on (you don't need to turn
it off).

1. **Install Python** (3.11 to 3.14; every package used has a ready-made Windows build for these) from <https://www.python.org/downloads/windows/>
   (the installer is signed, so Smart App Control allows it). On the first
   screen, tick **"Add python.exe to PATH"**.
2. **Get the code**, either way:
   - **ZIP:** on the GitHub page click **Code → Download ZIP**. Before you
     extract it, right-click the ZIP → **Properties** → tick **Unblock** at the
     bottom → **OK**. Then extract it to `Documents\music-assistant`, so the
     README sits directly inside that folder.
   - **Git** (if you have it): `git clone https://github.com/Amit3927/music-assistant.git`
     in your Documents folder. Files cloned with Git aren't marked as
     downloaded, so there's nothing to unblock.
3. **Open PowerShell** (Start → type "PowerShell") and paste these lines,
   one at a time:

   ```powershell
   cd "$HOME\Documents\music-assistant"
   Get-ChildItem -Recurse | Unblock-File
   py -m venv .venv
   .\.venv\Scripts\python.exe -m pip install --upgrade pip
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

   The `Unblock-File` line is a second safety net in case the ZIP wasn't
   unblocked. Optional, for splitting songs into stems (about 300 MB download,
   needs the internet once):

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r requirements-stems.txt
   ```

4. **Start it**, every time you want to play:

   ```powershell
   cd "$HOME\Documents\music-assistant"
   .\.venv\Scripts\python.exe -m app.main
   ```

   Your browser opens at <http://127.0.0.1:8765/>. Keep the PowerShell window
   open while you play; close it (or press Ctrl+C) to stop.
5. Press **Start listening**, stay quiet for a second and press **quiet room**
   so it ignores the room's hum, set **Sa** (or play for 30 seconds and press
   **find Sa**), pick a raga, and play.

These commands call the environment's `python.exe` directly, so there's no
"activate" script to run, and PowerShell's script policy doesn't matter. If
`py` isn't found, Python wasn't added to PATH: re-run the installer, choose
**Modify**, and tick "Add Python to environment variables".

The `setup_windows.bat` and `run_windows.bat` files do the same thing for
anyone whose Windows allows them. If Smart App Control blocks them, use the
commands above.

If Smart App Control blocks a file inside `.venv` while installing or starting
(a message naming a `.pyd` or `.dll`), copy the message and the file name;
that's a different fix.

### Updating to a new build

Your recordings, songs, map, feedback and logs live in `data\` and are never touched by an update.

1. Close the app (its PowerShell window).
2. On GitHub click **Code → Download ZIP** (or download a build from **Releases**). Leave it in Downloads; there's no need to unblock or extract it.
3. In PowerShell:

   ```powershell
   cd C:\music-assistant\music-assistant-main
   .\.venv\Scripts\python.exe -m app.update
   ```

   It shows the build you have and the build in the ZIP, saves the current code in `backups\`, puts the new code in place, installs packages only if they changed, and checks the new build starts. If it doesn't, it puts the old one back by itself.
4. Start the app as usual; the build number is at the top left.

Going back a build: `.\.venv\Scripts\python.exe -m app.update --rollback`. A ZIP somewhere else: add its path after `app.update`. What changed in each build is in `CHANGELOG.md`.

### Getting a good signal from the laptop mic

- **Let apps use the mic:** Settings → Privacy & security → Microphone → turn on
  "Let desktop apps access your microphone".
- **Turn off the mic's "enhancements"**, which squash guitar tone and cut quiet
  notes: Settings → System → Sound → your microphone → turn off "Audio
  enhancements" (and "Voice clarity" or noise suppression if listed).
- Sit about 30–50 cm from the laptop, with the sound hole pointing at it.
- If notes don't register, lower the **gate** slider; if room noise
  triggers strikes, press **quiet room** again or raise it.
- Pick another input in the mic list if your laptop has more than one.

## Troubleshooting

### It isn't hearing me: run the mic check

The level bar next to the mic list moves when sound arrives. If it stays
empty, close the app's PowerShell window and run, in the project folder:

```powershell
.\.venv\Scripts\python.exe -m app.miccheck
```

Strum or talk while it tests each input for 3 seconds. It prints every input
with a number, how loud each one heard you, and which one to use. Pick that
number in the app's mic list (entries start with the same number). To test a
single input, add its number: `.\.venv\Scripts\python.exe -m app.miccheck 3`.

The PowerShell window running the app also prints the input and sample rate
it opened, or the reason it couldn't open one.

- **"Couldn't open the mic"**: check the privacy setting above, close other
  apps that hold the mic (Zoom, Teams), and try another entry in the mic list.
- **Port in use**: start it with `.\.venv\Scripts\python.exe -m app.main --port 8800`.
- **A song won't load**: M4A/AAC needs ffmpeg on the PATH; otherwise convert it
  to MP3 or WAV first.
- **Stems unavailable**: run
  `.\.venv\Scripts\python.exe -m pip install -r requirements-stems.txt`, then restart.

## How it's built

- `app/` is the Python engine: `dsp.py` (spectrum, YIN pitch, overtones, strike
  detection), `live.py` (mic capture and recording), `library.py` and
  `stems.py` (songs and Demucs), `main.py` (the local FastAPI server).
- `web/` is the browser interface: plain JavaScript modules and a local copy of
  three.js (MIT license) for the 3D sculpture. No build step, no CDN.
- Live-audio diagnosis (app closed): `.\.venv\Scripts\python.exe -m app.diagnose 5` with your input number.
- App-path check (app closed): `.\.venv\Scripts\python.exe -m app.diagnose live 5` runs the exact mic helper the app uses for 30 s and prints each channel's level every second, so you can see whether the mic goes silent or stops on its own.
- **Start/stop**: the big button at the top, or press Enter.
- **Spectrogram history**: keeps the last 20 minutes. When you stop, it shows your whole take. Mouse wheel zooms in time, drag moves, double-click (or "live") goes back to live. Hover to read frequency, swara, how long ago and what you were playing.
- **Swara wheel**: shows what sounds now and the chord you strum as a gold shape with its name beside the wheel. "live" clears on silence, "hold" keeps the last chord.
- **Your track**: a note ladder (each note on its swara row, joined to the next by the step in semitones and its swara/interval name), the chord progression with how far the root moved, and counts of every step and root move.
- **Raga map**: lanes stay put (pick low, mid, high or wide); green lanes are the raga's notes with an "on it" strip, hatched red ✕ lanes are off-limits and flash red when you hit them; the right column shows where you are, with an arrow when you are above or below the window.
- **Raga chooser** ("choose raga" on the raga map): every raga grouped by thaat, thaats in a chain that changes one note at a time, each raga's allowed and off-limits notes, up/down movement, strongest notes and time of day, plus the ragas that fit your last minute of playing.
- **Song shape**: a 3D picture with one fixed layout for everything: time left to right, swara as height, layers in depth (you, vocals, guitar, piano, bass, other, drums, mix). Chords ride on top, beats and sam on the floor, and lines join layers sounding the same note or a fifth apart. "reference song" draws a whole song from Songs; your playing lands on the same clock while it plays. The old cycle tower is under "cycle".
- **⤢** on any panel makes it fill the window (Esc to go back).
- **Tuner**: **☰ → Tuner** opens a guitar tuner (standard, drop, open and lowered tunings, A4 reference adjustable). It finds the nearest string, or click a string to tune only that one.
- **Feedback mode**: click "feedback", then click any part of the app and write the change you want (Ctrl+V pastes a screenshot). Notes are saved in `data\feedback\requests.md`; send that file to Claude or use "copy all".
- WASAPI inputs open in exclusive mode first, which takes the sound straight from the driver and skips Windows voice effects (noise suppression, Voice Clarity) that fade a sustained guitar out. Other apps cannot use the mic while the app listens this way. The status line shows "exclusive mode" or "shared mode".
- Tests: `.\.venv\Scripts\python.exe -m pytest`, and `node tests/<name>.test.mjs` for each file in `tests` (`kmap.test.mjs` covers the map's physics, formulas and word suggestions).
- The knowledge map: `app/knowledge.py` (storage, noise cutting) and `app/map_api.py` (its routes, timings, log); `web/js/map/` (one file per part: view, physics, links, shapes, values, capture, raga body, store) and `web/js/debug.js`.

## Not in v0 yet

A jam partner that plays along, effects and synth layering, slowing a song
down without changing its pitch, and tracking how your playing changes over
weeks.
