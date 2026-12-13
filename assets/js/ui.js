// Small shared UI helpers: icons, toasts, modals, formatting.
import { asset } from './content.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const icon = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" x="6" y="5" width="4.2" height="14" rx="1.2"/><rect fill="currentColor" x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>',
  next: P('<path d="M6 5l9 7-9 7z" fill="currentColor"/><path d="M18 5v14"/>'),
  prev: P('<path d="M18 5L9 12l9 7z" fill="currentColor"/><path d="M6 5v14"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  folder: P('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>'),
  disc: P('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3a9 9 0 0 1 9 9"/>'),
  lock: P('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
  globe: P('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>'),
  key: P('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2"/>'),
  pin: P('<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>'),
  more: P('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  share: P('<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>'),
  download: P('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
  upload: P('<path d="M12 20V9M7 13l5-5 5 5M5 4h14"/>'),
  trash: P('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>'),
  bell: P('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  search: P('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  close: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  chat: P('<path d="M4 5h16v11H9l-5 4z"/>'),
  layers: P('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  image: P('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  move: P('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M10 13.5h5M13 11l2.5 2.5L13 16"/>'),
  copy: P('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'),
  refresh: P('<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>'),
  loop: P('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>'),
  volume: P('<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
  logout: P('<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15M10 16l4-4-4-4M14 12H4"/>'),
  star: P('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>'),
  back: P('<path d="M15 5l-7 7 7 7"/>'),
  history: P('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  piano: P('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M13 5v14M18 5v14"/><path d="M6.5 5v7M11 5v7M15.5 5v7" stroke-width="3"/>'),
  sparkle: P('<path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7z"/>'),
};

export function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}
export function fmtBytes(b) {
  b = Number(b) || 0;
  if (b < 1024) return `${b} B`;
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return `${b.toFixed(b < 10 ? 1 : 0)} ${u[i]}`;
}
export function timeAgo(d) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  const t = [[60, 'min'], [3600, 'h'], [86400, 'd'], [604800, 'w']];
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  void t;
  return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ── Toasts ──────────────────────────────────────────────────
let toastWrap;
export function toast(msg, kind = 'info', ms = 3200) {
  if (!toastWrap) {
    toastWrap = document.createElement('div');
    toastWrap.className = 'toasts';
    toastWrap.setAttribute('role', 'status');
    document.body.appendChild(toastWrap);
  }
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  t.textContent = msg;
  toastWrap.appendChild(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 400); }, ms);
}

// ── Modals ──────────────────────────────────────────────────
export function modal({ title = '', body = '', wide = false, onMount } = {}) {
  const root = document.createElement('div');
  root.className = 'modal-root';
  root.innerHTML = `
    <div class="modal-scrim" data-close></div>
    <div class="modal glass ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="modal-head"><h3>${esc(title)}</h3>
        <button class="icon-btn" data-close aria-label="Close">${icon.close}</button></header>
      <div class="modal-body"></div>
    </div>`;
  const bodyEl = root.querySelector('.modal-body');
  if (typeof body === 'string') bodyEl.innerHTML = body; else bodyEl.appendChild(body);
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('in'));
  const close = () => { root.classList.remove('in'); document.removeEventListener('keydown', onKey); setTimeout(() => root.remove(), 260); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
  const api = { root, body: bodyEl, close };
  onMount?.(api);
  setTimeout(() => bodyEl.querySelector('input:not([type=hidden]),textarea,select')?.focus(), 60);
  return api;
}

export function confirmDialog(title, text, { okText = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title,
      body: `<p class="muted">${esc(text)}</p>
        <div class="modal-actions"><button class="btn-ghost" data-no>Cancel</button>
        <button class="${danger ? 'btn-danger' : 'btn-solid'}" data-yes>${esc(okText)}</button></div>`,
    });
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    m.body.querySelector('[data-yes]').onclick = () => finish(true);
    m.body.querySelector('[data-no]').onclick = () => finish(false);
    m.root.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => finish(false)));
  });
}

export function promptDialog(title, { label = '', value = '', okText = 'Save', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title,
      body: `<form class="stack"><label class="field"><span>${esc(label)}</span>
        <input name="v" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="120" required></label>
        <div class="modal-actions"><button type="button" class="btn-ghost" data-no>Cancel</button>
        <button class="btn-solid">${esc(okText)}</button></div></form>`,
    });
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    m.body.querySelector('form').onsubmit = (e) => { e.preventDefault(); finish(e.target.v.value.trim() || null); };
    m.body.querySelector('[data-no]').onclick = () => finish(null);
    m.root.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => finish(null)));
  });
}

// ── Popover menus ───────────────────────────────────────────
export function popMenu(anchor, items) {
  document.querySelectorAll('.pop-menu').forEach((m) => m.remove());
  const m = document.createElement('div');
  m.className = 'pop-menu glass';
  m.setAttribute('role', 'menu');
  items.filter(Boolean).forEach((it) => {
    if (it === '-') { m.appendChild(Object.assign(document.createElement('hr'))); return; }
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitem');
    b.className = it.danger ? 'danger' : '';
    b.innerHTML = `${it.icon || ''}<span>${esc(it.label)}</span>`;
    b.onclick = (e) => { e.stopPropagation(); m.remove(); it.action(); };
    m.appendChild(b);
  });
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  let left = Math.min(r.right - w, window.innerWidth - w - 12); left = Math.max(12, left);
  let top = r.bottom + 6; if (top + h > window.innerHeight - 12) top = r.top - h - 6;
  m.style.left = `${left}px`; m.style.top = `${Math.max(12, top)}px`;
  setTimeout(() => {
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off); } };
    document.addEventListener('pointerdown', off);
  });
  return m;
}

// ── 3D tilt on hover (cards) ────────────────────────────────
export function tilt(el, max = 10) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-y * max).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(x * max).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
  });
  el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
}

// Deterministic soft gradient for items with no cover
export function fallbackCover(seed = '') {
  let h = 0; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pink = 330 + (h % 22), peach = 12 + ((h >> 6) % 22), x = 15 + (h % 55), y = 10 + ((h >> 4) % 45);
  return `radial-gradient(70% 70% at ${x}% ${y}%, rgba(255,255,255,.95), transparent 55%), radial-gradient(90% 90% at 90% 95%, hsl(${peach} 100% 72%), transparent 60%), radial-gradient(80% 80% at ${100 - x}% 20%, hsl(${pink} 95% 66%), transparent 62%), linear-gradient(140deg, #f3f1f5, #d9d4dd)`;
}

export function coverStyle(url, seed) {
  const d = asset('defaultCover');
  if (!url && d) url = d;
  return url ? `background-image:url('${esc(url)}')` : `background-image:${fallbackCover(seed)}`;
}

export function vinylHTML(url, seed, { spinning = false, size = '' } = {}) {
  return `<div class="vinyl ${spinning ? 'spin' : ''} ${size}">
      <div class="vinyl-disc"><div class="vinyl-label" style="${coverStyle(url, seed)}"></div></div>
      <div class="vinyl-sleeve" style="${coverStyle(url, seed)}"><span class="sleeve-shine"></span></div>
    </div>`;
}

export function folderHTML(url, seed, size = '') {
  return `<div class="folder3d ${size}">
      <div class="folder-back"><div class="folder-tab"></div></div>
      <div class="folder-paper p1"></div><div class="folder-paper p2"></div>
      <div class="folder-face" style="${coverStyle(url, seed)}"><span class="folder-glare"></span></div>
    </div>`;
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
