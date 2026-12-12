# Music Assistant (prototype v0)

A private practice space that listens to you play and lets you see sound in
depth: the frequencies, the swaras you land on, how far you bend from them,
the overtones of every note, and the shape of your rhythm. It thinks in ragas,
taal and the ear. It never uses chord names, never plays a click, and never
gives you a score.

Everything runs on your laptop. The server listens on `127.0.0.1` only, so
nothing is reachable from outside, and nothing is uploaded anywhere. The only
time it touches the internet is to download the stem separation model once,
if you install that part.

## What you see

| View | What it shows |
|---|---|
| **Spectrogram** | Every frequency in the room as it happens, low at the bottom. Faint lines mark the swaras of your raga across all octaves (white = Sa, green = inside the raga, red = outside). The white ticks on the right edge are the harmonics of the note you're holding. Hover anywhere to read the frequency and the nearest swara. |
| **Now** | The swara you're on, and a needle showing how many cents (¢, 1/100 of a semitone) you are above or below its true place. |
| **Raga map** | Your pitch as a trail over time across swara lanes. Green lanes are inside the raga, red lanes are its boundaries. The trail turns green on a swara inside the raga, red on one outside, and pale while you're gliding between them. |
| **Swara wheel** | Swaras placed around a circle at their real distance from Sa. The glow is where you dwell; the arcs are how you move from swara to swara (your chalan). Click a swara to move it inside or outside your boundary and make your own raga. |
| **Overtones** | The first 16 harmonics of the note you're holding: their strength relative to the fundamental, which swara each one lands on (3rd = Pa, 5th = Ga, 7th = komal Ni…), and how far the pure harmonic sits from the fretted grid. A dot above or below a bar shows the string pulling that harmonic sharp or flat. |
| **Rhythm sculpture** | See below. |
| **Noticed** | Short observations, at most one every 12 seconds: where your phrases come to rest, which swara you're circling, a swara outside the raga that keeps coming up, a note you always play a little sharp, glides, which ragas your notes sit closest to, a 7-pulse shape running across your cycle, your tone getting brighter or darker. It doesn't teach or grade. Untick "on" to silence it. |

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

Open **Songs**, load an MP3, WAV, FLAC or OGG, and tick "split into stems".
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

## Recording

The round button in the top right records you, quietly, with no questions.
Press it again to stop. Each take is saved in `data/sessions/` as a WAV file
plus a small JSON file with the pitch and strikes. Nothing is saved unless
you press it.

## Setup on Windows 11

You need Python and this folder. No audio interface needed: the laptop's
built-in mic works with an acoustic guitar.

1. **Install Python 3.12** from <https://www.python.org/downloads/windows/>.
   On the first screen of the installer, tick **"Add python.exe to PATH"**.
2. **Get the code.** Either install Git and run
   `git clone https://github.com/Amit3927/music-assistant.git`, or on the GitHub
   page click **Code → Download ZIP** and unzip it somewhere like
   `Documents\music-assistant`.
3. **Run `setup_windows.bat`** (double-click it). It creates a private Python
   environment in the `.venv` folder and installs what's needed. When it asks
   about stem separation, answer `y` if you want reference songs split into
   stems (about 300 MB download, needs an internet connection once).
4. **Run `run_windows.bat`.** Your browser opens at <http://127.0.0.1:8765/>.
   Keep the black window open while you play; close it to stop.
5. Press **Start listening**, stay quiet for a second and press **quiet room**
   so it ignores the room's hum, set **Sa** (or play for 30 seconds and press
   **find Sa**), pick a raga, and play.

If you prefer the command line (Command Prompt, in the project folder):

```bat
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m pip install -r requirements-stems.txt
.venv\Scripts\python -m app.main
```

Use `py -m pip`, or the `.venv\Scripts\python -m pip` form above, rather than a
bare `pip`, which often isn't on the PATH on Windows.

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

- **"Couldn't open the mic"**: check the privacy setting above, close other
  apps that hold the mic (Zoom, Teams), and try another entry in the mic list.
- **Port in use**: run `run_windows.bat --port 8800`.
- **A song won't load**: M4A/AAC needs ffmpeg on the PATH; otherwise convert it
  to MP3 or WAV first.
- **Stems unavailable**: run
  `.venv\Scripts\python -m pip install -r requirements-stems.txt`, then restart.

## How it's built

- `app/` is the Python engine: `dsp.py` (spectrum, YIN pitch, overtones, strike
  detection), `live.py` (mic capture and recording), `library.py` and
  `stems.py` (songs and Demucs), `main.py` (the local FastAPI server).
- `web/` is the browser interface: plain JavaScript modules and a local copy of
  three.js (MIT license) for the 3D sculpture. No build step, no CDN.
- Tests: `.venv\Scripts\python -m pytest` and `node tests/periodicity.test.mjs`.

## Not in v0 yet

A jam partner that plays along, effects and synth layering, slowing a song
down without changing its pitch, and tracking how your playing changes over
weeks.
