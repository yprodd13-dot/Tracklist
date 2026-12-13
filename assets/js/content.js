// Site-wide content layer: text replacements, images/logo, theme colours + fonts,
// and a click-to-edit mode for admins (open any page with ?tl-edit=1).
import { sb, isConfigured } from './supa.js';

const CACHE = 'tl-content-v1';
const ATTRS = ['placeholder', 'title', 'aria-label'];
const SKIP = '[data-user],script,style,textarea,code,pre,input,select,option,.tl-edit-ui,.pl-title,.pl-sub';

let C = { texts: {}, assets: {}, theme: {} };
try { C = { ...C, ...JSON.parse(localStorage.getItem(CACHE) || '{}') }; } catch { /* no cache */ }

const listeners = new Set();
export const getContent = () => C;
export const onContent = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const asset = (k) => C.assets?.[k] || null;

export const FONT_CHOICES = {
  display: ['Unbounded', 'Syne', 'Bricolage Grotesque', 'Archivo Black', 'Space Grotesk', 'Clash Display (fallback: Syne)', 'Righteous', 'Bungee', 'Monoton'],
  body: ['Manrope', 'DM Sans', 'Inter Tight', 'Outfit', 'Plus Jakarta Sans', 'Space Grotesk', 'Figtree', 'Sora'],
};

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// ── text replacement ─────────────────────────────────────────
const orig = new WeakMap();      // text node -> original text
const shown = new WeakMap();     // text node -> what we last wrote
const attrOrig = new WeakMap();  // element -> { attr: original }

function skip(el) { return !el || !!el.closest(SKIP); }

function applyText(n) {
  if (skip(n.parentElement)) return;
  const cur = n.nodeValue;
  let o = orig.get(n);
  if (o === undefined || cur !== shown.get(n)) { o = cur; orig.set(n, o); }
  const key = norm(o);
  if (!key) return;
  const rep = C.texts?.[key];
  const out = rep == null ? o : (o.match(/^\s*/)[0] + rep + o.match(/\s*$/)[0]);
  shown.set(n, out);
  if (cur !== out) n.nodeValue = out;
}

function applyAttrs(el) {
  if (el.closest('[data-user],.tl-edit-ui')) return;
  let rec = attrOrig.get(el);
  ATTRS.forEach((a) => {
    if (!el.hasAttribute(a)) return;
    const cur = el.getAttribute(a);
    rec ||= {};
    if (rec[a] === undefined || (rec['_' + a] !== undefined && cur !== rec['_' + a])) rec[a] = cur;
    const rep = C.texts?.[norm(rec[a])];
    const out = rep == null ? rec[a] : rep;
    rec['_' + a] = out;
    if (cur !== out) el.setAttribute(a, out);
  });
  if (rec) attrOrig.set(el, rec);
}

function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) { applyText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  if (root.nodeType === 1) applyAttrs(root);
  let n;
  while ((n = tw.nextNode())) { if (n.nodeType === 3) applyText(n); else applyAttrs(n); }
}

export function originalOf(node) { return orig.get(node) ?? node.nodeValue; }

// ── theme + assets ───────────────────────────────────────────
function loadFont(name) {
  if (!name) return;
  const fam = name.replace(/\s*\(.*\)$/, '');
  const id = 'tl-font-' + fam.replace(/\W+/g, '-');
  if (document.getElementById(id)) return;
  const l = document.createElement('link');
  l.id = id; l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam)}:wght@400;500;600;700;800;900&display=swap`;
  document.head.appendChild(l);
}

export function applyTheme(theme = C.theme || {}) {
  const r = document.documentElement.style;
  const map = { colorA: '--a', colorB: '--b', colorInk: '--ink', bg1: '--bg-1', bg2: '--bg-2' };
  Object.entries(map).forEach(([k, v]) => { if (theme[k]) r.setProperty(v, theme[k]); else r.removeProperty(v); });
  if (theme.fontDisplay) { loadFont(theme.fontDisplay); r.setProperty('--f-display', `'${theme.fontDisplay.replace(/\s*\(.*\)$/, '')}', 'Unbounded', sans-serif`); } else r.removeProperty('--f-display');
  if (theme.fontBody) { loadFont(theme.fontBody); r.setProperty('--f-body', `'${theme.fontBody}', 'Manrope', system-ui, sans-serif`); } else r.removeProperty('--f-body');
}

function applyAssets() {
  const a = C.assets || {};
  document.querySelectorAll('.brand-mark').forEach((m) => {
    m.classList.toggle('has-logo', !!a.logo);
    m.style.backgroundImage = a.logo ? `url('${a.logo}')` : '';
  });
  if (a.favicon) {
    document.querySelectorAll('link[rel="icon"]').forEach((l) => { l.href = a.favicon; l.removeAttribute('type'); });
  }
  document.body?.classList.toggle('has-bg-image', !!a.background);
  if (a.background) document.documentElement.style.setProperty('--bg-image', `url('${a.background}')`);
  else document.documentElement.style.removeProperty('--bg-image');
}

let observer = null, editOn = false, textsOn = true;
function applyAll() {
  applyTheme(); applyAssets(); if (textsOn) walk(document.body);
  listeners.forEach((fn) => { try { fn(C); } catch (e) { console.error(e); } });
}

function startObserver() {
  if (observer) return;
  observer = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') applyText(m.target);
      else if (m.type === 'attributes') applyAttrs(m.target);
      else m.addedNodes.forEach((n) => walk(n));
    }
    if (C.assets?.logo && document.querySelector('.brand-mark:not(.has-logo)')) applyAssets();
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export async function refreshContent() {
  if (!isConfigured) return C;
  const { data } = await sb.from('site_settings').select('value').eq('key', 'content').maybeSingle();
  C = { texts: {}, assets: {}, theme: {}, ...(data?.value || {}) };
  try { localStorage.setItem(CACHE, JSON.stringify(C)); } catch { /* full */ }
  applyAll();
  return C;
}

export async function saveContent(next) {
  C = { texts: {}, assets: {}, theme: {}, ...next };
  const { error } = await sb.from('site_settings').upsert({ key: 'content', value: C, updated_at: new Date().toISOString() });
  if (error) throw error;
  try { localStorage.setItem(CACHE, JSON.stringify(C)); } catch { /* full */ }
  applyAll();
  return C;
}

// ── click-to-edit mode (admins only) ─────────────────────────
function caretNode(x, y) {
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r?.startContainer; }
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p?.offsetNode; }
  return null;
}

function editDialog({ original, current, onSave }) {
  const wrap = document.createElement('div');
  wrap.className = 'tl-edit-ui tl-edit-dialog';
  wrap.innerHTML = `<div class="tl-edit-card" role="dialog" aria-label="Edit text">
      <p class="tl-edit-label">Original text</p><p class="tl-edit-orig"></p>
      <label class="tl-edit-label" for="tl-edit-input">Show this instead</label>
      <textarea id="tl-edit-input" rows="3"></textarea>
      <p class="tl-edit-hint">This changes the text everywhere it appears on the site. Leave empty to go back to the original.</p>
      <div class="tl-edit-actions"><button type="button" data-x>Cancel</button><button type="button" data-ok>Save</button></div></div>`;
  wrap.querySelector('.tl-edit-orig').textContent = original;
  const ta = wrap.querySelector('textarea'); ta.value = current;
  document.body.appendChild(wrap); ta.focus(); ta.select();
  const close = () => wrap.remove();
  wrap.querySelector('[data-x]').onclick = close;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('[data-ok]').onclick = async () => { await onSave(ta.value.trim()); close(); };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) wrap.querySelector('[data-ok]').click(); if (e.key === 'Escape') close(); });
}

async function setText(key, val) {
  const texts = { ...(C.texts || {}) };
  if (!val || val === key) delete texts[key]; else texts[key] = val;
  try { await saveContent({ ...C, texts }); flash('Saved'); }
  catch (e) { flash('Could not save: ' + (e.message || e), true); }
}

let flashEl;
function flash(msg, bad) {
  flashEl ||= Object.assign(document.createElement('div'), { className: 'tl-edit-ui tl-edit-flash' });
  flashEl.textContent = msg; flashEl.classList.toggle('bad', !!bad);
  document.body.appendChild(flashEl); clearTimeout(flash.t);
  flash.t = setTimeout(() => flashEl.remove(), 2200);
}

function onEditClick(e) {
  if (!editOn || e.target.closest('.tl-edit-ui')) return;
  let el = e.target;
  // inputs: edit their placeholder
  if (el.matches('input[placeholder],textarea[placeholder]')) {
    e.preventDefault(); e.stopPropagation();
    const o = attrOrig.get(el)?.placeholder ?? el.placeholder;
    editDialog({ original: o, current: C.texts?.[norm(o)] ?? o, onSave: (v) => setText(norm(o), v) });
    return;
  }
  const node = caretNode(e.clientX, e.clientY);
  if (!node || node.nodeType !== 3 || !norm(node.nodeValue)) {
    // icon-only buttons: edit their label
    const lab = el.closest('[aria-label],[title]');
    if (lab && !lab.closest('[data-user]')) {
      e.preventDefault(); e.stopPropagation();
      const a = lab.hasAttribute('aria-label') ? 'aria-label' : 'title';
      const o = attrOrig.get(lab)?.[a] ?? lab.getAttribute(a);
      editDialog({ original: o, current: C.texts?.[norm(o)] ?? o, onSave: (v) => setText(norm(o), v) });
    }
    return;
  }
  if (node.parentElement?.closest('[data-user]')) { flash('That text belongs to a user, so it can’t be edited here', true); e.preventDefault(); e.stopPropagation(); return; }
  e.preventDefault(); e.stopPropagation();
  const key = norm(originalOf(node));
  editDialog({ original: key, current: C.texts?.[key] ?? key, onSave: (v) => setText(key, v) });
}

async function maybeEditMode() {
  const p = new URLSearchParams(location.search);
  if (p.get('tl-edit') === '1') sessionStorage.setItem('tl-edit', '1');
  if (p.get('tl-edit') === '0') sessionStorage.removeItem('tl-edit');
  if (sessionStorage.getItem('tl-edit') !== '1' || !isConfigured) return;
  const { data: isAdmin } = await sb.rpc('is_admin');
  if (!isAdmin) { sessionStorage.removeItem('tl-edit'); return; }
  editOn = true;
  document.body.classList.add('tl-editing');
  const bar = document.createElement('div');
  bar.className = 'tl-edit-ui tl-edit-bar';
  bar.innerHTML = `<span class="tl-edit-dot"></span><b>Edit mode</b><span>Click any text to change it</span>
    <button type="button" data-pause>Pause</button><button type="button" data-done>Done</button>`;
  document.body.appendChild(bar);
  bar.querySelector('[data-pause]').onclick = (ev) => {
    editOn = !editOn; ev.currentTarget.textContent = editOn ? 'Pause' : 'Resume';
    document.body.classList.toggle('tl-editing', editOn);
  };
  bar.querySelector('[data-done]').onclick = () => { sessionStorage.removeItem('tl-edit'); location.href = location.href.replace(/([?&])tl-edit=1&?/, '$1').replace(/[?&]$/, ''); };
  document.addEventListener('click', onEditClick, true);
}

export function initContent({ texts = true } = {}) {
  applyTheme();
  const go = () => {
    applyAssets();
    if (texts) { walk(document.body); startObserver(); }
    refreshContent().catch(() => {});
    if (texts) maybeEditMode().catch(() => {});
  };
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
}
