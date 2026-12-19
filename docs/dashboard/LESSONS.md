# Dashboard redesign: what we take from other tools

Asked by Amit on 2026-12-19: a decluttered dashboard where he adds and removes screens, with physical motion and an easy-to-see, professional look.

| Tool | What it does well | What we take |
|---|---|---|
| muted.io | One small, playful view per idea; colour carries the note | One colour per swara, the same in every screen |
| Tonality | Tabs for big areas; search finds any chord or setting; hold a tab for help | Dashboard / Practice / Map tabs; Ctrl+K finds any screen, layout or setting |
| Sonic Visualiser | Panes on one shared time axis, the same data shown in several ways | Time screens share one playhead (in the build) |
| Ableton Live | Info view: one line at the bottom explains whatever you point at | Help line at the bottom instead of tooltips |
| Melodyne | Notes drawn as solid shapes you can read at a glance | Spectrogram notes drawn as solid bars |

Design rules: an 8 px grid, three text sizes, tabular numbers, one accent (teal) for "now" and "on", the same panel header everywhere, 32 to 44 px targets.

Motion: one spring (stiffness 420, damping 34, damping ratio about 0.83) for every move. It overshoots a little, then rests and stops. Nothing drifts. Reduced-motion turns it off.
