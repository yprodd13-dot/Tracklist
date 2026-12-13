import { sb, isConfigured, setupBanner } from './supa.js';
import { mergeWelcome } from './defaults.js';
import { icon, esc, tilt, folderHTML, vinylHTML } from './ui.js';
import { openAuth } from './auth.js';
import { mountBlobScene } from './scene3d.js';
import { initContent, getContent, onContent, asset } from './content.js';
initContent();

const params = new URLSearchParams(location.search);
const preview = params.get('preview') === '1';
let scene = null, sceneLoading = false, lastS = null, freeLimit = 30;

function applyTheme(s) {
  const t = getContent().theme || {};
  s.colorA = t.colorA || s.colorA; s.colorB = t.colorB || s.colorB; s.colorInk = t.colorInk || s.colorInk;
  const r = document.documentElement.style;
  r.setProperty('--a', s.colorA); r.setProperty('--b', s.colorB); r.setProperty('--ink', s.colorInk);
  s.labelImage = asset('recordLabel');
  document.body.classList.remove('layout-center', 'layout-panel', 'layout-split');
  document.body.classList.add(`layout-${['center', 'panel', 'split'].includes(s.layout) ? s.layout : 'split'}`);
}

function render(s) {
  lastS = s;
  applyTheme(s);
  document.querySelectorAll('[data-bind]').forEach((el) => {
    const v = s[el.dataset.bind];
    if (typeof v === 'string') el.textContent = v.replaceAll('{limit}', freeLimit);
  });
  document.querySelector('.announce').hidden = !s.announcement;

  document.getElementById('featureGrid').innerHTML = s.features.map((f, i) => `
    <article class="bento-card ${i === 0 ? 'bento-wide' : ''} ${i === 3 ? 'bento-tall' : ''}">
      <span class="orb-icon">${icon[f.icon] || icon.sparkle}</span>
      <h3>${esc(f.title)}</h3><p>${esc(f.text)}</p>
    </article>`).join('');
  document.querySelectorAll('.bento-card').forEach((el) => tilt(el, 5));

  document.getElementById('steps').innerHTML = s.steps.map((st, i) => `
    <li class="step"><span class="step-num">${i + 1}</span><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join('');

  const demos = [
    { kind: 'project', name: 'late night ideas', meta: '12 tracks' },
    { kind: 'folder', name: 'drill pack v2', meta: '4 projects' },
    { kind: 'project', name: 'sample flips', meta: '7 tracks', spin: true },
    { kind: 'folder', name: 'for the artist', meta: '3 projects' },
    { kind: 'project', name: 'voice memos', meta: '5 tracks' },
  ];
  document.getElementById('showcaseRail').innerHTML = demos.map((d, i) => `
    <figure class="shelf-item" style="--i:${i}">
      ${d.kind === 'project' ? vinylHTML(asset('showcase' + (i + 1)), d.name, { spinning: d.spin }) : folderHTML(asset('showcase' + (i + 1)), d.name)}
      <figcaption><b>${esc(d.name)}</b><span>${d.meta}</span></figcaption>
    </figure>`).join('');
  document.querySelectorAll('.shelf-item > .vinyl, .shelf-item > .folder3d').forEach((el) => tilt(el, 18));

  const canvas = document.getElementById('scene');
  canvas.hidden = !s.show3d;
  if (s.show3d) {
    if (scene) scene.update(s);
    else if (!sceneLoading) { sceneLoading = true; mountBlobScene(canvas, s).then((sc) => { scene = sc; document.body.classList.add('scene-ready'); }); }
  }
}

function waveBars() {
  const w = document.querySelector('.np-wave'); if (!w) return;
  let h = ''; for (let i = 0; i < 46; i++) { const v = 0.25 + Math.abs(Math.sin(i * 0.55) * 0.5 + Math.sin(i * 1.7) * 0.25); h += `<i style="height:${Math.min(100, v * 100).toFixed(0)}%" class="${i < 25 ? 'on' : ''}"></i>`; }
  w.innerHTML = h;
}

async function init() {
  setupBanner(); waveBars();
  let saved = null;
  if (isConfigured) {
    const { data } = await sb.from('site_settings').select('key, value').in('key', ['welcome', 'limits']);
    (data || []).forEach((r) => { if (r.key === 'welcome') saved = r.value; if (r.key === 'limits' && r.value?.free_tracks) freeLimit = r.value.free_tracks; });
  }
  render(mergeWelcome(saved));
  onContent(() => { if (lastS) render(lastS); });

  const { data: { session } } = isConfigured ? await sb.auth.getSession() : { data: { session: null } };
  const signedIn = !!session && !preview;
  document.querySelectorAll('[data-when="in"]').forEach((el) => (el.hidden = !signedIn));
  document.querySelectorAll('[data-when="out"]').forEach((el) => (el.hidden = signedIn));
  document.querySelectorAll('.nav-actions [data-auth]').forEach((el) => (el.hidden = signedIn));

  const next = params.get('next') || 'app.html';
  document.querySelectorAll('[data-auth]').forEach((b) => b.addEventListener('click', () => openAuth(b.dataset.auth, next)));
  if (!signedIn && params.get('auth')) openAuth(params.get('auth') === 'signin' ? 'signin' : 'signup', next);

  const nav = document.querySelector('.capsule-nav');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 24);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  if (preview) {
    document.body.classList.add('is-preview');
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || e.data?.type !== 'tl-welcome') return;
      render(mergeWelcome(e.data.settings));
    });
    parent?.postMessage({ type: 'tl-welcome-ready' }, location.origin);
  }
}

init();
