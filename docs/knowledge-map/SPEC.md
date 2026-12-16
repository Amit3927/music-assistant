# Knowledge map: design spec

Status: **draft, round 3** (locked: §1 §2 §4 §5 §6 §7 §8 §9 §12; open: §3, §4.4, new parts of §6, §11). Design only. No app code until Amit approves.
Every round edits this file. Decisions go in [DECISIONS.md](DECISIONS.md).
Section numbers (§1, §2 …) stay fixed so feedback can point at them.
🔒 = locked (scored 9+); changed only if you reopen it.

---

## §1 What it is, in one paragraph 🔒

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

## §2 The pieces (nodes) 🔒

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
| **Sitting** | One practice sitting. Its moments are its children: closed, it's one node; open it and they spread around it. Only if you save it. | Made when you save a sitting |

Every node also carries:
- **when** you made it, and from **which screen**
- **source**: link back to the exact place (song + time range, or your saved audio)
- **values** on any dimensions it has (see §4)
- **your words**: a title and an optional note

The kinds are a closed list so the map stays structured. New kinds are added
only through a decision in DECISIONS.md.

---

## §3 The lines (links)

### §3.1 Kinds

A **link** joins two nodes and always says what kind of relation it is, with
a strength from 1 to 5 (default 3).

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

A link can also carry a **feeling** (a rasa, or your word), which changes how
it looks (§3.4).

### §3.2 Quiet by default, everything on demand

The map shows **nodes only** until you ask for more. This rule applies to
every layer of detail (links, labels, values, suggestions), not just links:

| You do | You see |
|---|---|
| nothing | nodes only, no lines, no labels |
| hover a node | its title, and its links fade in for as long as you hover |
| click a node | it's selected: its links and its direct neighbours stay lit, everything else dims to 30 % |
| shift-click more nodes | the links *between* the selected nodes, so you see how a group comes together |
| press **L** | all links on, briefly; press again to hide |
| widen the "reach" dial (1, 2, 3 steps) | neighbours of neighbours light up, to see the bigger picture |

So the screen is never a hairball, but the whole web is one key away.

### §3.3 Adding a link takes one gesture

- **Drag** from one node to another. On release, a small ring of the 8 link
  kinds appears around the cursor; flick toward one. Done.
- Or select two nodes and press **K**, then pick.
- Suggested links (the raga and taal that were set, the song a part came
  from) are **not drawn** at all until you select the node; then they show
  as faint dotted lines with a ✓ to accept. Ignore them and they never
  appear again.

### §3.4 Links show feeling without words

No text or legend needed to read a link. Its feeling is in how it looks and
moves, chosen so the body reads it the way the ear reads a raga:

| Rasa | Line | Motion along it |
|---|---|---|
| shringara | soft warm curve | slow glow travelling both ways |
| hasya | light, slightly springy | small bounces |
| karuna | sags under its own weight | slow drip downward |
| raudra | jagged, thick | fast hard pulses |
| vira | taut, straight, bright | steady forward pulse |
| bhayanaka | thin, trembling | flicker |
| bibhatsa | knotted, broken in places | stalls and restarts |
| adbhuta | spirals around the straight path | sparkles |
| shanta | perfectly still, thin | none |

Links move only while you hover or select them; otherwise they hold their
shape still, so a resting map is calm. Each rasa also keeps one fixed colour across the whole app, the same as its
nodes, so you learn it once. Thickness = strength. The direction of travel
along the line = the link's direction. A link with no feeling is a plain
thin grey line.

### §3.5 Physics: nodes have bodies

Nodes are solid. They never overlap and never sit on top of a line:

- Each node has a **size** (from the size channel) and a small personal
  space around it. If two nodes would collide, they push apart just enough
  to touch, no more.
- Each node is held to its **true place** (from the lens axes, §4.3) by a
  spring. It can be nudged off that place by collisions only a little, and a
  faint stem shows where its true place is, so you never misread a value.
- Links are springs too, but **weak**: they bend toward each other, never
  pull a node away from its true place.
- Everything settles in about a second and then **stops**. No floating, no
  idle drift. The same lens with the same nodes always settles the same way.
- When you drag a node it moves like it has weight; let go and it slides
  back to its true place (or stays, if you pin it with **P**).
---

## §4 Dimensions: the 3D space, and more 🔒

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
| time of day (prahar) | the 8 prahars of a day | the raga's traditional time, or when you played |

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
Default lens: X = time, Y = pitch centre, Z = your strongest rasa.
No floating, self-arranging layout that drifts (you said fuzzy, drifting
views don't work for you). The one exception is an optional **cluster** lens
that groups nodes by their links; it is computed once, frozen, and only moves
when you press re-arrange.

Nodes with no value on an axis sit on a labelled "no value" plane at the edge
instead of disappearing.

### §4.4 Edit everything on the map itself

You experiment on the board, not in a settings page:

- A **dimension rail** down the side of the map lists every dimension as a
  chip. Drag a chip onto X, Y, Z, colour, size or slice to change the view;
  the nodes glide to their new places (physics, §3.5).
- Click a chip to edit it in place: its name, range, or formula. Type a new
  formula and see the map move as you type.
- **+ dimension** sits at the end of the rail.
- Select some nodes and the rail sorts itself: the dimensions on which those
  nodes **differ most** come to the top. That's the "what matters here" view:
  it tells you which axes would pull your selection apart.
- Any value on a node (intensity, a hand-set slider) can be dragged right on
  the node's card; the node moves as you drag.
- Undo (**Ctrl+Z**) for every change.

---

## §5 Feelings: the nine rasas and your own words 🔒

### §5.0 One source

All shastra references come from **one text: Bharata's Natyashastra**, the
root that later texts build on. Every term is shown with its present-day
meaning in Hindustani usage and its nearest Western music term, so you
never need a second book. Example:
`nyasa (Natyashastra) · nyas swara, the resting note (Hindustani) · a point
of rest, like a cadence note (Western)`.

### §5.1 Two layers

- **Fixed palette**: the nine rasas, each with its colour:
  shringara (love), hasya (mirth), karuna (sorrow), raudra (fury),
  vira (courage), bhayanaka (fear), bibhatsa (disgust), adbhuta (wonder),
  shanta (stillness). The core Natyashastra names the first eight; shanta
  is kept as the ninth and marked "8 + 1" wherever it's shown.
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
- **Traditional pairings**: the Natyashastra pairs swaras with rasas (Ga and
  Ni with karuna; Ma and Pa with hasya and shringara; Sa and Re with vira,
  raudra and adbhuta; Dha with bibhatsa and bhayanaka). These show as a
  reference beside your tag, never as a rule. Chapter and verse are cited in
  the glossary before build.
- **Your drift over time**: a lens that shows how your use of a word has
  moved over months.

---

## §6 Capture from every screen 🔒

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

**Length and clean-up, right on the card** (from R01 answer 2):
- A strip at the top of the card shows the captured sound as a small
  spectrogram. A **length slider** sets how far back to reach (default 8 s,
  up to the 20 min the spectrogram keeps).
- Or press ◆ Map once to **start** and again (or the big stop button) to
  **stop**: the clip is exactly what you played between.
- Drag the two edges of the strip to trim. Draw a box over a noise (a fan, a
  chair creak) and press **take out**; it uses the same tool as the stem
  workbench, so the rest of the sound is untouched.

**One engine, no extra code** (from §6 feedback): a captured node's values
come from the analysis that the screen has *already* done (pitch, swaras,
raga closeness, cycle, layers). Placing it on the map uses only the
dimension engine of §4. The map adds no analysis of its own.

**Humming and saying bols** (from R01 answer 7): a **hum** capture listens to
your voice and splits it into **tones** (held pitches become swaras, using
the same pitch tracker as Live) and **beats** (short sounds like "dha", "ta",
a click of the tongue become strikes on the rhythm sculpture's three voices).
Each spoken sound is named with the **nearest standard bol** (dha, dhin, na,
tin, ta, te, ke, ka, ge, ghe …). If you can't make a sound the way it's
written, click the bol and pick what you meant; the app remembers that *your*
sound means that bol from then on.
The result is a Moment with a swara line and a Pattern, linked together. No
instrument needed.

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

## §7 Living with the map 🔒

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

## §8 Storage: on your laptop, readable forever 🔒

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

## §9 How we iterate (token-light loop) 🔒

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

## §10 Open questions for you (round 3)

Round 2 answers are folded in: shanta as 8 + 1 (§5.1), raga facts from
present-day Hindustani practice (§11), links move only when touched (§3.4),
spoken beats named as the nearest bol and correctable (§6).

1. **Unscored in round 2**: §3, §4.4 and the new parts of §6 had no score.
   Are they fine (9+, lock them), or do you want changes?
2. **Raga lab sound**: when you change a raga in the lab (§11.3), should it
   play straight away (a short phrase over the tanpura), or only when you
   press play?
3. **Which ragas to start with**: all the ragas the app already knows (the
   thaat-grouped list), or a smaller set you care about first?

---

## §11 Ragas in full detail

Raga facts come from present-day Hindustani practice (the Bhatkhande system
the app already uses), since ragas came after the Natyashastra. Rasa
references still come only from the Natyashastra (§5.0).

### §11.1 Everything that makes a raga

Each of these is a separate layer you can switch on, explore and change:

| Layer | What it is | How it looks in the raga body |
|---|---|---|
| **Swaras** | which of the 12 are used; komal / tivra | bodies on the circle at their true place |
| **Varjit** | swaras left out (in aroha, avaroha or both) | empty holes |
| **Jati** | how many swaras up and down (audav 5, shadav 6, sampurna 7) | counted by the bodies on each spiral |
| **Aroha / avaroha** | the way up and the way down | rising and falling spirals |
| **Vakra** | crooked movement that turns back | a spiral that loops back on itself |
| **Vadi / samvadi** | the most and second most important swara | heaviest and second-heaviest bodies |
| **Strong / weak** (bahutva / alpatva) | swaras dwelt on vs only touched | mass and glow |
| **Nyas** | resting swaras where phrases end | gravity wells |
| **Pakad / chalan** | the signature phrase and typical movements | the brightest paths |
| **Shruti** | where exactly a swara sits (e.g. Yaman's Ga vs Bhairav's komal Re, slightly low) | tiny offset from the plain place, in cents |
| **Ornaments** | andolan, meend, kan, gamak | sway, glide, touching moon, rapid shake |
| **Register** | purvang (lower half) or uttarang (upper half) emphasis, and which saptak it lives in | where the mass sits, low or high |
| **Thaat** | the parent scale family | the raga's neighbourhood in the raga lens |
| **Prahar** | traditional time of day | a light from the side, like the sun at that hour |
| **Close relatives** | ragas with the same swaras but other phrases (Bhupali / Deshkar, Marwa / Puriya / Sohini) | their bodies ghosted beside it; the phrases that tell them apart light up |
| **Your playing** | your moments in this raga | your trails through the body |

### §11.2 Explore

- Turn layers on one at a time to learn what each one adds.
- Click any swara to hear it over the tanpura; click a path to hear the phrase.
- Put two ragas side by side, or one inside the other, and see what differs.

### §11.3 Experiment: the raga lab

Every layer is editable, right on the raga body:

- Drag a swara to a new shruti, remove it, make it komal; move the weight
  from one swara to another; draw a new pakad by dragging a path.
- The body reshapes with physics as you change it, and the nearest known
  ragas are shown by how close they sit: "this is now very close to
  Bihag".
- Save it, and it becomes **your own raga** on the map, linked to the one it
  *grew from*. Your moments can use it like any other raga.

---

## §12 Design rules (apply to every section) 🔒

From your round 1 notes: every action, graphic and detail follows logic,
physics and practicality, with finesse.

1. **Quiet by default, detail on demand.** Show the least that tells the
   truth; reveal more by hover, select, or a key (§3.2).
2. **No legends needed.** Meaning lives in place, shape, weight and motion,
   not in labels you have to decode.
3. **Physics.** Things have bodies: they don't overlap, they have weight,
   they settle and then stop.
4. **Stable.** Same input, same picture. Nothing drifts on its own.
5. **Consistent.** A rasa's colour and motion, a swara's place on the
   circle, are the same on every screen.
6. **One engine.** The map reuses the analysis the app already does. No
   second copy of any logic.
7. **Earn its place.** If an element doesn't help you hear or see something,
   it goes.
8. **Everything is editable and undoable** right where you see it.
