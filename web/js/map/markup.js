// The map screen's markup, kept out of index.html so the map is one self-contained part.
export const MAP_HTML = `<div id="km-app">
 <div class="km-top">
  <button id="km-close" title="back to playing (Esc)">← Back</button><h1>Map</h1>
  <div class="slots" id="km-slots"></div>
  <span class="grow"></span>
  <button id="km-allLinks" title="Show all links (L)">Links</button>
  <label style="display:flex;gap:6px;align-items:center;font-size:13.5px">Reach
   <select id="km-reach"><option>1</option><option>2</option><option>3</option></select></label>
  <button id="km-new">+ New</button><button id="km-mapBtn" class="primary">◆ Map</button>
 </div>
 <aside id="km-rail"></aside>
 <main id="km-stage"><div id="km-empty" class="empty-map">Nothing on the map yet. Press <b>◆ Map</b> (or <kbd>M</kbd>) on any screen to keep a moment, or <b>+ New</b> to add a concept, a note or a feeling.</div>
  <canvas id="km-gl"></canvas>
  <div id="km-labels"></div>
  <div id="km-tip"></div>
  <button id="km-handle" aria-label="Drag to another node to link">+</button>
  <div id="km-ring"></div>
  <div id="km-hint"><button id="km-hintX" aria-label="Hide help" style="float:right;min-height:24px;padding:0 7px;margin:0 0 4px 8px">✕</button>Hover a node to see its links. Click to select, <kbd>Shift</kbd>-click to add. Drag a node to nudge it, <kbd>P</kbd> pins it. Drag the <b style="color:var(--acc)">+</b> handle onto another node to link. <kbd>L</kbd> all links, <kbd>M</kbd> map a moment, double-click a raga to open it, <kbd>Ctrl Z</kbd> undo.</div>
 </main>
 <aside id="km-side"><p class="empty">Select a node to see what it holds.</p></aside>
 <footer>
  <span>Slice</span><b id="km-sliceName">none</b>
  <input type="range" id="km-sliceAt" min="0" max="100" value="50" aria-label="Slice position">
  <label style="display:flex;gap:6px;align-items:center">width <input type="range" id="km-sliceW" min="5" max="100" value="30" aria-label="Slice width"></label>
  <span id="km-kinds" style="display:flex;flex-wrap:wrap;gap:4px"></span>
  <span class="note"><span id="km-note"></span> · <button id="km-export" class="link" title="write every node as a Markdown file">Export as Markdown</button></span>
 </footer>
 <section id="km-raga" aria-label="Raga body">
  <div class="pl">
   <button id="km-rBack">← Back to the map</button>
   <div style="font-size:20px;margin:12px 0 2px;font-weight:600" id="km-rName">Yaman</div>
   <div class="kind" id="km-rMeta"></div>
   <select id="km-rPick" aria-label="Raga" style="margin:8px 0;width:100%"></select>
   <h2>Layers</h2>
   <div id="km-rLayers"></div>
  </div>
  <div class="st"><canvas id="km-rgl"></canvas><div id="km-rlabels"></div></div>
  <div class="pr">
   <h2 style="margin-top:0">Hear it</h2>
   <div style="display:flex;flex-wrap:wrap;gap:6px"><button id="km-pA">Aroha</button><button id="km-pV">Avaroha</button><button id="km-pP">Pakad</button><button id="km-pS">Stop</button></div>
   <h2>Raga lab</h2>
   <div id="km-lab"><p class="empty" style="color:var(--dim)">Click any swara, or any empty place on the circle, to change it.</p></div>
   <h2>Sits closest to</h2>
   <div class="near" id="km-near"></div>
   <button id="km-rSave" style="margin-top:10px">Save as my raga</button>
   <div id="km-rInfo"></div>
  </div>
 </section>
</div>`;
export const CAPTURE_HTML = `<div id="km-capture" role="dialog" aria-modal="true" aria-labelledby="km-capT">
 <div class="card">
  <h3 id="km-capT">◆ Map this moment</h3>
  <div class="from" id="km-capFrom">from: Live · 18:42 · Yaman · Sa = D</div>
  <div class="strip" id="km-strip"><canvas id="km-spec" width="1200" height="240"></canvas></div>
  <div style="display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:13.5px">
   <label style="display:flex;gap:6px;align-items:center">reach back <input type="range" id="km-len" min="2" max="120" value="8"> <b id="km-lenV">8 s</b></label>
   <button id="km-rec">● Start</button>
   <button id="km-takeOut" disabled>take out the boxed noise</button>
   <span style="color:var(--dim)">Drag the gold edges to trim. Drag on the strip to box a noise.</span>
  </div>
  <div class="f"><label for="km-cTitle">title</label><input type="text" id="km-cTitle" value="tivra Ma kept pulling up"></div>
  <div class="f"><label>feeling</label><div>
   <div class="rasas" id="km-cRasa"></div>
   <input type="text" id="km-cWord" placeholder="+ your word" style="margin-top:8px" autocomplete="off">
   <div class="sugg" id="km-sugg"></div></div></div>
  <div class="f"><label>intensity</label><div class="dots" id="km-cInt"></div></div>
  <div class="f"><label>link to</label><div style="display:flex;flex-wrap:wrap;gap:6px" id="km-cLinks"></div></div>
  <div class="f"><label for="km-cNote">note</label><input type="text" id="km-cNote" placeholder="optional"></div>
  <div class="acts2"><button id="km-cCancel">Cancel</button><button id="km-cSave" class="primary">Save</button><button id="km-cSaveOpen">Save &amp; show on map</button></div>
 </div>
</div>`;
export const POP_HTML = `<div id="km-pop"><div class="card" id="km-popCard"></div></div>`;
