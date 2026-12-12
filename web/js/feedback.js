// Feedback mode: click any part of the app, write the change you want.
// Notes are saved on this laptop (data/feedback/requests.md) to send to Claude.

const $ = (id) => document.getElementById(id);
let on = false;
let target = '';
let image = null;
let hovered = null;

function describe(el) {
  const panel = el.closest('.panel, .drawer');
  const head = panel ? panel.querySelector('.panel-head span') : null;
  const where = head ? head.textContent.trim() : (el.closest('header') ? 'Top bar' : el.closest('#status') ? 'Status line' : 'Page');
  const ctl = el.closest('button, select, input, label, .seg, canvas, .panel-head');
  let what = '';
  if (ctl && ctl !== panel) {
    if (ctl.tagName === 'CANVAS') what = 'the picture';
    else if (ctl.classList.contains('panel-head')) what = 'the title bar';
    else {
      const lbl = ctl.tagName === 'SELECT' ? (ctl.title || ctl.closest('label')?.textContent.trim() || ctl.selectedOptions[0]?.textContent) : null;
      what = (lbl || (ctl.tagName === 'INPUT' ? ctl.closest('label')?.textContent || ctl.title : ctl.textContent.trim() || ctl.title) || ctl.id || ctl.tagName.toLowerCase()).trim().replace(/\s+/g, ' ').slice(0, 50);
      what = `"${what}" ${ctl.tagName === 'SELECT' ? 'menu' : ctl.tagName === 'INPUT' ? 'control' : 'button'}`;
    }
  }
  return what ? `${where} › ${what}` : where;
}

function isOurs(el) { return !!el.closest('#fb-toggle, #fb-box, #fb-drawer'); }

function setMode(v) {
  on = v;
  document.body.classList.toggle('fb-mode', on);
  $('fb-toggle').classList.toggle('on', on);
  $('fb-toggle').textContent = on ? 'done giving feedback' : 'feedback';
  $('fb-drawer').classList.toggle('hidden', !on);
  if (!on) { closeBox(); if (hovered) hovered.classList.remove('fb-hover'); }
  else refresh();
}

function openBox(x, y, label) {
  target = label; image = null;
  $('fb-target').textContent = label;
  $('fb-note').value = '';
  $('fb-shot').innerHTML = '';
  $('fb-msg').textContent = '';
  const box = $('fb-box');
  box.classList.remove('hidden');
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.max(8, Math.min(x + 12, innerWidth - w - 8)) + 'px';
  box.style.top = Math.max(8, Math.min(y + 12, innerHeight - h - 8)) + 'px';
  $('fb-note').focus();
}
function closeBox() { $('fb-box').classList.add('hidden'); }

async function save() {
  const note = $('fb-note').value.trim();
  if (!note) { $('fb-msg').textContent = 'Write what you would like changed.'; return; }
  const r = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, note, image }) });
  if (!r.ok) { $('fb-msg').textContent = 'Could not save: ' + (await r.text()); return; }
  closeBox();
  refresh();
}

async function refresh() {
  const r = await fetch('/api/feedback');
  const d = await r.json();
  $('fb-path').textContent = d.path;
  $('fb-count').textContent = d.items.length ? `${d.items.length} saved` : '';
  $('fb-copy').dataset.md = d.markdown;
  const list = $('fb-list');
  list.innerHTML = '';
  if (!d.items.length) list.innerHTML = '<p class="muted">Nothing yet. Click any panel, button or picture and write what you want different.</p>';
  for (const it of d.items.slice().reverse()) {
    const row = document.createElement('div');
    row.className = 'fb-item';
    row.innerHTML = `<div class="fb-item-head"><b></b><button class="btn small">delete</button></div><div class="fb-item-note"></div>`;
    row.querySelector('b').textContent = `${it.id}. ${it.target}`;
    row.querySelector('.fb-item-note').textContent = it.note + (it.image ? '  [screenshot]' : '');
    row.querySelector('button').onclick = async () => { await fetch('/api/feedback/' + it.id, { method: 'DELETE' }); refresh(); };
    list.appendChild(row);
  }
}

export function initFeedback() {
  $('fb-toggle').onclick = () => setMode(!on);
  $('fb-cancel').onclick = closeBox;
  $('fb-save').onclick = save;
  $('fb-general').onclick = (e) => openBox(e.clientX - 380, e.clientY, 'Whole app');
  $('fb-copy').onclick = async (e) => {
    try { await navigator.clipboard.writeText(e.target.dataset.md || ''); e.target.textContent = 'copied'; }
    catch { e.target.textContent = 'copy failed'; }
    setTimeout(() => { e.target.textContent = 'copy all'; }, 1500);
  };
  $('fb-note').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
    if (e.key === 'Escape') closeBox();
  });
  // paste a screenshot (Win+Shift+S, then Ctrl+V in the note box)
  $('fb-note').addEventListener('paste', (e) => {
    const file = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
    if (!file) return;
    e.preventDefault();
    const rd = new FileReader();
    rd.onload = () => { image = rd.result; $('fb-shot').innerHTML = `<img src="${image}" alt="screenshot">`; };
    rd.readAsDataURL(file);
  });
  document.addEventListener('mouseover', (e) => {
    if (!on) return;
    if (hovered) hovered.classList.remove('fb-hover');
    hovered = isOurs(e.target) ? null : e.target.closest('button, select, input, label, .seg, canvas, .panel-head, .panel, header, #status');
    if (hovered) hovered.classList.add('fb-hover');
  });
  // capture phase: in feedback mode a click picks a part of the app instead of using it
  for (const type of ['click', 'mousedown', 'pointerdown', 'change', 'input']) {
    document.addEventListener(type, (e) => {
      if (!on || isOurs(e.target)) return;
      e.preventDefault(); e.stopPropagation();
      if (type === 'click') openBox(e.clientX, e.clientY, describe(e.target));
    }, true);
  }
  document.addEventListener('keydown', (e) => { if (on && e.key === 'Escape' && $('fb-box').classList.contains('hidden')) setMode(false); });
}
