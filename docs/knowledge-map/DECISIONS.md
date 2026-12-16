# Knowledge map: decisions

One line per decision. Never edit an old line; add a new one that says
"replaces Dn". Spec section in brackets.

| # | Date | Decision | § |
|---|---|---|---|
| D1 | 2026-12-16 | Design first. No app code until Amit approves the spec. | §9 |
| D2 | 2026-12-16 | One holistic map across playing, songs, patterns, practice and notes. | §1 |
| D3 | 2026-12-16 | Feelings are both a fixed palette (nine rasas, plus bhavas) and free words. | §5.1 |
| D4 | 2026-12-16 | Free words get autocorrect-style shastra suggestions; never auto-replaced. | §5.2 |
| D5 | 2026-12-16 | 3D from the start, with any number of extra dimensions you can add. | §4 |
| D6 | 2026-12-16 | Positions are stable per lens; no drifting layouts. | §4.3 |
| D7 | 2026-12-16 | Fully local storage, exportable to Markdown at any time. | §8 |
| D8 | 2026-12-16 | No prompts: capture happens only when Amit presses ◆ Map. | §6 |
| D9 | 2026-12-16 | Iterate by section number with scores out of 10; a section locks at 9+. | §9 |
| D10 | 2026-12-16 | Every link has a named kind; auto links stay "suggested" until accepted. | §3 |
| D11 | 2026-12-16 | Links hidden by default; shown on hover/select/key. Same rule for all detail. (R01 §3) | §3.2 |
| D12 | 2026-12-16 | Add a link with one drag plus a flick to its kind; suggested links show only on select. | §3.3 |
| D13 | 2026-12-16 | A link's feeling is read from its shape, motion and colour; no text or legend. | §3.4 |
| D14 | 2026-12-16 | Nodes are solid bodies: no overlap, sprung to their true place, settle then stop. Refines D6. | §3.5 |
| D15 | 2026-12-16 | Dimensions are edited on the map (rail of chips, drag to axes, live formulas). | §4.4 |
| D16 | 2026-12-16 | Default lens: X time, Y pitch centre, Z strongest rasa. | §4.3 |
| D17 | 2026-12-16 | One shastra: Natyashastra, glossed with present-day Hindustani and Western terms. | §5.0 |
| D18 | 2026-12-16 | Capture length by slider or start/stop; trim and noise removal on the card. | §6 |
| D19 | 2026-12-16 | Map adds no analysis of its own; it reuses the existing engines. | §6 |
| D20 | 2026-12-16 | Hum capture splits voice into tones (swaras) and beats (strikes). | §6 |
| D21 | 2026-12-16 | Sittings are parent nodes; their moments are children. | §2 |
| D22 | 2026-12-16 | Laptop only. | §8 |
| D23 | 2026-12-16 | Ragas open into a "raga body" with physical meaning (place, weight, gravity, paths). | §11 |
| D24 | 2026-12-16 | Design rules §12 apply to every section. | §12 |
| D25 | 2026-12-16 | Nine rasas shown as "8 + 1": shanta kept, marked as later than the core text. | §5.1 |
| D26 | 2026-12-16 | Raga facts from present-day Hindustani (Bhatkhande); rasa from Natyashastra only. | §11 |
| D27 | 2026-12-16 | Links move only while hovered or selected; a resting map is calm. | §3.4 |
| D28 | 2026-12-16 | Spoken beats named as the nearest standard bol; Amit can correct and it learns his sound. | §6 |
| D29 | 2026-12-16 | Ragas show every layer that defines them; all layers editable in a raga lab. | §11 |
| D30 | 2026-12-16 | R03: all sections scored 10; spec locked. Next phase: clickable mockups. | §9 |
| D31 | 2026-12-16 | Defaults (unanswered, easy to flip): raga lab plays on press only; starts with all known ragas. | §11.3 |
| D32 | 2026-12-16 | Mockup: dragging a node nudges it; links are drawn from a + handle on the selected node, or K with two selected. | §3.3 |
| D33 | 2026-12-16 | Nodes are drawn from their own sound (moment = pitch trail, pattern = ring of strikes, raga = its swaras); far away they become plain dots. Amit's pick over sky and calm orbs. | §4 |
| D34 | 2026-12-16 | Build 23: one app. The map is a screen of the app, stored in data/map (SQLite + clips), and reuses the live engine's frames; no second analysis. Raga nodes are made the first time something links to them. | §8 |
| D35 | 2026-12-16 | Debugging built in: Ctrl+Shift+D panel, data/logs/app.log, /api/debug, `ma` in the browser console. | §8 |
