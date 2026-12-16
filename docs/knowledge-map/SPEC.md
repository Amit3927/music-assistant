# Knowledge map: design spec

Status: **draft, round 1**. Design only. No app code until Amit approves.
Every round edits this file. Decisions go in [DECISIONS.md](DECISIONS.md).
Section numbers (§1, §2 …) stay fixed so feedback can point at them.

---

## §1 What it is, in one paragraph

One map that holds everything you play, hear, think and feel. A strum you
liked, a phrase from a Tool song, a thought about Bhairav, the feeling of a
7-over-4 groove, a note you wrote at night: each is a point in a 3D space.
Points are joined by lines that say *how* they relate ("this evokes that",
"this grew out of that"). You can add as many dimensions as you like and
choose which three you stand inside, the way a mathematician picks axes.
Nothing goes in unless you put it there.

What it is **not**: a file browser, a to-do list, or a score of how well you
played.

---

## §2 The pieces (nodes)

Every point on the map is a **node**. Each node has one *kind*:

| Kind | What it is | Made from |
|---|---|---|
| **Moment** | A slice of your own playing: a few seconds with its audio, pitch trail, swaras, rhythm. | Live screen, Practice |
| **Song part** | A slice of a reference song or one of its stems. | Songs, stem workbench, Dissect |
| **Pattern** | A rhythmic shape: a cycle, a layer, a polyrhythm, a fill. | Pattern screen, rhythm sculpture |
| **Swara / phrase** | A single swara, a movement between swaras (chalan), or a pakad. | Swara wheel, Your track, raga map |
| **Raga / taal** | A raga or a taal as a whole. Built in, so they're already on the map. | Library (pre-filled) |
| **Concept** | An idea in words: "tension that doesn't resolve", "Adam Jones' riff turns". | Typed by you anywhere |
| **Feeling** | A rasa, a bhava, or your own word (see §5). | Picked or typed |
| **Note** | Free writing. Can be long. | Typed by you anywhere |
| **Sitting** | One practice sitting, holding the moments made during it. Only if you save it. | Made when you save a sitting |

Every node also carries:
- **when** you made it, and from **which screen**
- **source**: link back to the exact place (song + time range, or your saved audio)
- **values** on any dimensions it has (see §4)
- **your words**: a title and an optional note

The kinds are a closed list so the map stays structured. New kinds are added
only through a decision in DECISIONS.md.

---

## §3 The lines (links)

A **link** joins two nodes and always says what kind of relation it is.
Links have a direction where it matters, and a strength from 1 to 5 that you
set (default 3).

| Link | Reads as | Direction |
|---|---|---|
| **evokes** | A brings up feeling or memory B | A → B |
| **resembles** | A sounds or feels like B | both ways |
| **contrasts** | A is the opposite pole of B | both ways |
| **grew from** | A was developed out of B | A → B |
| **part of** | A sits inside B (a phrase in a raga, a moment in a sitting) | A → B |
| **uses** | A is built on B (a moment uses Yaman, a groove uses Jhaptaal) | A → B |
| **answers** | A resolves or replies to B | A → B |
| **question** | A raises something about B you want to explore | A → B |

Some links are made for you, always marked as **suggested** (dotted) until you
accept them: a moment is linked to the raga and taal that were set, a song
part to its song, a phrase to the swaras in it. You can delete any of them.
The app never makes a link silently.

---

## §4 Dimensions: the 3D space, and more

### §4.1 What a dimension is

A **dimension** is a named scale every node can have a value on. Some come
built in; you can add your own.

Built-in, measured from the sound when there is sound:

| Dimension | Range | Comes from |
|---|---|---|
| time | your date and time | the clock |
| pitch centre | swara, Sa to upper Sa | pitch tracker |
| raga closeness | 0 (outside) to 1 (inside) | raga map |
| cycle length | matras | pattern / periodicity |
| layering | how many rhythmic layers sound at once | pattern |
| brightness | dark to bright | spectrum |
| loudness | soft to loud | level |
| intensity | 1 to 10 | **you** set it |

Built-in, from feelings (§5): one dimension per rasa, 0 to 1, so a node can
be 0.7 karuna and 0.3 shanta at once.

### §4.2 Your own dimensions, "like math"

You can add a dimension in one of three ways:

1. **Hand-set**: a slider you fill in yourself, e.g. "how Tool-like", 0 to 10.
2. **Formula**: built from others, e.g.
   `tension = (1 − raga closeness) × intensity` or
   `drift = layering ÷ cycle length`. Plain arithmetic, nothing more.
3. **Axis between two nodes**: pick two nodes as poles ("Bhairav morning" and
   "Schism"). Every other node gets a value for how close it is to each pole.

Each dimension has a name, a range, and an owner (built-in or you). Deleting
one never deletes nodes.

### §4.3 How many dimensions turn into a 3D picture

You stand in **three axes** at a time, and four more channels carry extra
dimensions:

| Channel | Carries | Example |
|---|---|---|
| X, Y, Z | any 3 dimensions you choose | time, pitch centre, karuna |
| colour | one dimension or the node kind | rasa |
| size | one dimension | intensity |
| **slice** | one dimension shown as a slider; only nodes inside the slice are solid, the rest fade | slide through "cycle length" |
| filter | show only some kinds, links or values | only feelings and moments |

A choice of axes + channels + filter is a **lens**. You can save lenses by
name ("Raga by feeling", "Rhythm over months") and switch between them.

Positions are **stable**: the same lens always puts a node in the same place.
No floating, self-arranging layout that drifts (you said fuzzy, drifting
views don't work for you). The one exception is an optional **cluster** lens
that groups nodes by their links; it is computed once, frozen, and only moves
when you press re-arrange.

Nodes with no value on an axis sit on a labelled "no value" plane at the edge
instead of disappearing.

---

## §5 Feelings: the nine rasas and your own words

### §5.1 Two layers

- **Fixed palette**: the nine rasas, each with its colour:
  shringara (love), hasya (mirth), karuna (sorrow), raudra (fury),
  vira (courage), bhayanaka (fear), bibhatsa (disgust), adbhuta (wonder),
  shanta (stillness). The Natyashastra lists the first eight; shanta was
  added later (Abhinavagupta), and we treat it as the ninth.
- **Deeper palette**, for when you want precision: each rasa's lasting
  feeling (sthayi bhava: rati, hasa, shoka, krodha, utsaha, bhaya, jugupsa,
  vismaya, shama), the 33 passing feelings (vyabhichari bhavas: nirveda,
  glani, chinta, autsukya, vishada, harsha and the rest), and the 8 bodily
  signs (sattvika bhavas: stambha, romancha, vepathu …).
- **Your words**: anything you type ("restless", "underwater", "the hum
  before a storm"). Your word becomes a Feeling node of its own.

### §5.2 Autocorrect-style suggestions

When you type a feeling, a small strip under the box offers matches from the
shastras, like a phone keyboard suggests words:

```
  restless_
  ┌──────────────────────────────────────────────────────────┐
  │ autsukya (eager longing) · chapalata (fickleness) ·      │
  │ avega (agitation) → leans to: bhayanaka, vira            │
  └──────────────────────────────────────────────────────────┘
     [keep my word]   [link to one]   [replace with one]
```

- **Keep my word**: your word stays, no link.
- **Link to one**: your word stays, and a *resembles* link joins it to the
  bhava you picked. Over time your private vocabulary gets mapped onto the
  shastra without losing your words.
- **Replace**: use the shastra term instead.

It never auto-replaces. The suggestion list comes from a small local glossary
(each bhava with an English gloss and a few everyday words) stored in the
app, plus your own past choices: once you link "restless" to autsukya, it's
suggested first next time. No internet needed.

### §5.3 Self-correcting

"Self-correct" here means *you* correct, with the map's help:

- **Mismatch hint**: if you tag a moment karuna but its measured values sit
  where your other karuna moments rarely are (very bright, loud, fast), a
  quiet note says so and shows the nearest feelings. You decide.
- **Traditional pairings**: old texts pair swaras with rasas (for example,
  Ga and Ni with karuna; Ma and Pa with hasya and shringara; Sa and Re with
  vira, raudra and adbhuta). These show as a reference beside your tag, never
  as a rule. (Sources to be checked and cited before build; see §10.)
- **Your drift over time**: a lens that shows how your use of a word has
  moved over months.

---

## §6 Capture from every screen

One action everywhere: **◆ Map** (button, and the **M** key). It grabs the
moment with its context and opens a small card:

```
  ◆ Map this moment              from: Live, 18:42, 8 s
  ─────────────────────────────────────────────────────
  title   [ tivra Ma kept pulling up        ]
  feeling [ karuna ▾ ] [ + your word        ]  intensity ●●●●○
  link to [ Yaman (suggested) ✕ ] [ + search the map ]
  note    [                                 ]
                          [ save ]   [ save & open map ]
```

Everything except **save** is optional. Esc cancels. Nothing pops up unless
you press it (you asked for no prompts).

What each screen puts on the card automatically:

| Screen | Grabs |
|---|---|
| Live (spectrogram, Now, wheel, overtones) | the last N seconds of audio, the swaras, raga, Sa, pitch centre, brightness |
| Rhythm sculpture | the cycle, taal, layers present, strikes |
| Songs / tracks / song shape | song, stem, time range |
| Stem workbench | the stem as you edited it, time and frequency box |
| Dissect | the attack or section selected |
| Pattern | the selected lanes, cycle, marks |
| Practice | the notes or phrase you played or clicked |
| Noticed | the observation itself becomes a Concept node, linked to the moment |
| Feedback mode | stays separate (it's about the app, not your music) |

You can also capture from the map itself (new Concept, Note, Feeling with no
sound).

---

## §7 Living with the map

- **Open a node**: plays its audio or song part, shows its swaras, rhythm,
  feelings, note and all its links. Jump back to the source screen at the
  exact place.
- **Walk**: follow links from node to node, like following a thought.
- **Ask the map** (no AI needed): "moments I tagged adbhuta in Jhaptaal",
  "song parts that resemble this one", "things that grew from Schism".
- **Where to go next** (gentle, only on request): nodes with many questions
  and no answers, feelings you name often but rarely play, ragas linked to
  feelings but never captured. Guidance only, no plans or streaks.

---

## §8 Storage: on your laptop, readable forever

- One file `data\map\map.db` (SQLite, built into Python, no install).
  Tables: nodes, links, dimensions, values, lenses, glossary.
- Audio is not copied: a node points to the song or saved clip it came from.
  Short clips you capture live are saved in `data\map\clips\` (OGG, written
  in blocks).
- **Export to Markdown** (button, any time): one `.md` file per node with its
  values at the top and links as `[[other node]]`. The folder opens in
  Obsidian or any text editor, so your map is never locked in this app.
- Nothing leaves the laptop. Backup = copy the `data\map` folder.

---

## §9 How we iterate (token-light loop)

The goal is "perfect 10" with as little re-reading as possible.

**Files** (all in `docs/knowledge-map/`):
- `SPEC.md`: this file. Always current, kept under ~400 lines. Old text is
  replaced, not kept (history lives in git).
- `DECISIONS.md`: one line per decision, numbered D1, D2 …, never edited
  after, only added to or marked "replaced by Dn".
- `rounds/R01.md`, `R02.md` …: your feedback for one round, in the format
  below. Short.

**Each round**:
1. You write feedback, by section number, with a score out of 10 for each
   section you touched and one overall score:
   ```
   R02  overall 6/10
   §4.3 7 – slice is great; want two slices at once
   §5.2 5 – too many choices in the strip; show 3 max
   §6   8
   new: emotions should carry a time arc (start → end)
   ```
   You can write this in the app's feedback mode or just type it in chat.
2. Claude reads only `SPEC.md`, `DECISIONS.md` and that round file, never
   the whole app or old chats.
3. Claude edits the sections you scored, adds decisions, and replies with a
   short list: what changed, by section, and questions if any.
4. Repeat. A section is **locked** at 9 or 10 and isn't reworked unless you
   reopen it.

**Phases** (we move on only when you say so):
1. **Spec** (now): words and small sketches until the spec is a 9+.
2. **Look**: clickable mockups of the 3D map and the capture card, fake data,
   no engine changes. Scored the same way.
3. **Build** in small builds, one section at a time, starting with storage +
   capture (§6, §8), then the 3D map (§4), then feelings (§5).

---

## §10 Open questions for you

1. **Sitting nodes**: should a saved sitting group its moments on the map
   (one node with children), or should moments just carry a date?
2. **Clip length**: when you press ◆ Map in Live, how many seconds back
   should it grab? (Proposal: 8 s, changeable.)
3. **Default lens**: when the map opens, which 3 axes? (Proposal: X = time,
   Y = pitch centre, Z = your strongest rasa.)
4. **Feelings on links**: should a link itself be able to carry a feeling
   ("this resolves into that *with relief*")?
5. **Shastra references**: is the Natyashastra + Sangita Ratnakara enough,
   or do you want other texts (Abhinavabharati, Brihaddeshi, a specific
   gharana's view of raga-rasa)?
6. **Ragas and time of day**: show the traditional prahar of each raga as a
   built-in dimension?
7. **Drums in your head**: should a Pattern node also hold the bols you say,
   so you can capture rhythm with no sound from the kit at all?
8. **Phone**: ever want to add notes from your phone, or laptop only? (Laptop
   only keeps it simplest and fully private.)
