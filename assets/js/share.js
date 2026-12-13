import { sb, publicUrl, errText, isConfigured, setupBanner } from './supa.js';
import { icon, esc, toast, tilt, fmtTime, fmtBytes, timeAgo, coverStyle, vinylHTML, folderHTML } from './ui.js';
import { player, isMidi } from './player.js';
import { mountVinyl3D } from './vinyl3d.js';
let hero3d = null;
import { initContent } from './content.js';
initContent();

const $ = (s, r = document) => r.querySelector(s);
let data = null, session = null, slug = '', pw = null;
const pwKey = () => `tl-pw:${slug}`;

function parse() {
  const [s, child] = location.hash.replace(/^#/, '').split('/');
  return { s: decodeURIComponent(s || ''), child: child || null };
}
function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const c of node.children || []) { const f = findNode(c, id); if (f) return f; }
  return null;
}
function pathTo(node, id, trail = []) {
  if (node.id === id) return [...trail, node];
  for (const c of node.children || []) { const p = pathTo(c, id, [...trail, node]); if (p) return p; }
  return null;
}

async function load() {
  const p = parse();
  if (p.s !== slug) { slug = p.s; pw = sessionStorage.getItem(pwKey()); }
  if (!slug) return showStatus('not_found');
  const { data: res, error } = await sb.rpc('get_share', { p_slug: slug, p_password: pw });
  if (error) return showStatus('error', errText(error));
  data = res;
  if (res.status === 'password') return showPassword(res);
  if (res.status !== 'ok') return showStatus(res.status);
  render();
}

function showStatus(kind, msg = '') {
  const copy = {
    not_found: ['This link doesn’t exist', 'It may be private, deleted, or the link was replaced with a new one.'],
    expired: ['This link has expired', 'The owner set it to stop working after a date or a number of plays.'],
    error: ['Something went wrong', msg],
  }[kind] || ['Unavailable', ''];
  $('#share').innerHTML = `<div class="gate glass"><div class="vinyl sm"><div class="vinyl-disc"><div class="vinyl-label"></div></div></div>
    <h1>${esc(copy[0])}</h1><p class="muted">${esc(copy[1])}</p><a class="btn-gradient" href="./"><span>Go to Tracklist</span></a></div>`;
  document.title = `${copy[0]} · Tracklist`;
}

function showPassword(res) {
  document.title = `${res.name} · Tracklist`;
  $('#share').innerHTML = `<form class="gate glass" id="pwForm">
      <span class="gate-lock">${icon.lock}</span>
      <p class="eyebrow-serif">${esc(res.kind)}${res.owner ? ` by <span data-user>${esc(res.owner)}</span>` : ''}</p>
      <h1 data-user>${esc(res.name)}</h1>
      <p class="muted">This ${esc(res.kind)} is password protected.</p>
      <label class="field"><span>Password</span><input name="pw" type="password" autocomplete="off" required></label>
      <p class="form-error" role="alert">${pw ? 'Wrong password. Try again.' : ''}</p>
      <button class="btn-gradient btn-block"><span>Unlock</span></button></form>`;
  $('#pwForm').onsubmit = (e) => {
    e.preventDefault(); pw = e.target.pw.value; sessionStorage.setItem(pwKey(), pw); load();
  };
}

function navActions() {
  $('#navActions').innerHTML = session
    ? `<a class="btn-gradient" href="app.html"><span>Your library</span><i aria-hidden="true">→</i></a>`
    : `<a class="btn-ghost" href="./?auth=signin&next=${encodeURIComponent('s.html' + location.hash)}">Sign in</a>
       <a class="btn-gradient" href="./?auth=signup&next=${encodeURIComponent('s.html' + location.hash)}"><span>Get started</span><i aria-hidden="true">→</i></a>`;
}

function saveButton() {
  if (data.is_owner) return `<a class="btn-ghost" href="app.html">${icon.layers}Open in your library</a>`;
  if (data.saved) return `<button class="btn-ghost" disabled>${icon.star}In your library</button>`;
  return `<button class="btn-chrome-pill" id="saveBtn">${icon.star}Save to library</button>`;
}

function render() {
  const root = data.tree;
  const { child } = parse();
  const node = (child && findNode(root, child)) || root;
  const trail = pathTo(root, node.id) || [root];
  document.title = `${node.name} · Tracklist`;
  const visual = node.kind === 'folder'
    ? folderHTML(node.cover_url, node.id, 'lg')
    : vinylHTML(node.cover_url, node.id, { size: 'lg', spinning: player.playing && player.current?.projectId === node.id });
  const count = node.kind === 'folder' ? `${node.children.length} item${node.children.length === 1 ? '' : 's'}` : `${node.tracks.length} track${node.tracks.length === 1 ? '' : 's'}`;
  const crumbs = trail.length > 1 ? `<nav class="crumbs share-crumbs">${trail.map((n, i) => `${i ? '<span class="crumb-sep">/</span>' : ''}<a class="crumb" data-user href="#${encodeURIComponent(slug)}${i ? '/' + n.id : ''}">${esc(n.name)}</a>`).join('')}</nav>` : '';

  $('#share').innerHTML = `${crumbs}
    <section class="share-hero">
      <div class="share-visual" data-id="${node.id}">${visual}</div>
      <div class="share-text">
        <p class="eyebrow-serif">${esc(node.kind)} by <span data-user>${esc(data.owner || 'a producer')}</span></p>
        <h1 data-user>${esc(node.name)}</h1>
        ${node.description ? `<p class="muted" data-user>${esc(node.description)}</p>` : ''}
        <div class="chips"><span class="chip">${node.kind === 'folder' ? icon.folder : icon.disc}${count}</span>
          <span class="chip">${icon.play}${node.play_count || 0} plays</span>
          <span class="chip">${data.allow_download ? icon.download + 'Downloads allowed' : icon.lock + 'Listen only'}</span></div>
        <div class="item-actions">
          ${node.kind === 'project' && node.tracks.length ? `<button class="btn-gradient" id="playAll"><span>${icon.play}Play</span></button>` : ''}
          ${saveButton()}
          <button class="icon-btn" id="copyLink" aria-label="Copy link">${icon.copy}</button>
        </div>
      </div>
    </section>
    ${node.kind === 'folder'
      ? (node.children.length ? `<div class="grid">${node.children.map(childCard).join('')}</div>` : '<p class="muted center pad">This folder is empty.</p>')
      : (node.tracks.length ? `<ol class="tracklist share-tracks">${node.tracks.map((t, i) => trackRow(t, i)).join('')}</ol>` : '<p class="muted center pad">No tracks yet.</p>')}
    <p class="share-foot muted sm">Shared with <a href="./">Tracklist</a>${data.expires_at ? ` · link expires ${new Date(data.expires_at).toLocaleString()}` : ''}</p>`;

  tilt($('.share-visual > *'), 10);
  hero3d = null;
  if (node.kind === 'project') {
    const box = $('.share-visual');
    mountVinyl3D(box, { cover: node.cover_url, labelText: node.name.slice(0, 12).toUpperCase() }).then((h) => {
      if (!h) return; if (!box.isConnected) { h.destroy(); return; }
      hero3d = h; h.setSpinning(player.playing && player.current?.projectId === node.id);
    });
  }
  $('#copyLink').onclick = () => { navigator.clipboard.writeText(location.href.split('#')[0] + '#' + slug); toast('Link copied', 'ok'); };
  $('#saveBtn')?.addEventListener('click', save);
  $('#playAll')?.addEventListener('click', () => playFrom(node, 0));
  document.querySelectorAll('.card[data-child]').forEach((el) => {
    el.onclick = () => { location.hash = `${encodeURIComponent(slug)}/${el.dataset.child}`; };
    el.onkeydown = (e) => { if (e.key === 'Enter') el.click(); };
    tilt(el.querySelector('.card-visual > *'), 12);
  });
  if (node.kind === 'project') bindTracks(node);
}

function childCard(c) {
  const visual = c.kind === 'folder'
    ? folderHTML(c.cover_url, c.id)
    : vinylHTML(c.cover_url, c.id);
  const n = c.kind === 'folder' ? `${c.children.length} items` : `${c.tracks.length} tracks`;
  return `<article class="card card-${c.kind}" data-child="${c.id}" tabindex="0"><div class="card-visual">${visual}</div>
    <div class="card-meta"><div class="card-title"><b data-user>${esc(c.name)}</b></div><span class="card-sub">${n}</span></div></article>`;
}

function trackRow(t, i) {
  const on = player.current?.id === t.id;
  return `<li class="track ${on ? 'now' : ''}" data-track="${t.id}">
    <button class="track-play" aria-label="Play ${esc(t.title)}">${on && player.playing ? icon.pause : icon.play}<span class="track-num">${i + 1}</span></button>
    <div class="track-main"><b class="track-title" data-user>${esc(t.title)}</b>
      <span class="muted sm">${isMidi(t) ? icon.piano + 'MIDI' : (t.mime || '').includes('wav') ? 'WAV' : 'MP3'} · ${fmtBytes(t.size)}</span></div>
    <span class="track-plays muted sm">${icon.play}${t.play_count || 0}</span>
    <button class="icon-btn" data-c aria-label="Comments" aria-expanded="false">${icon.chat}<em class="mini-count">${t.comments.length || ''}</em></button>
    ${data.allow_download ? `<a class="icon-btn" href="${publicUrl('audio', t.path)}?download=${encodeURIComponent(t.file_name)}" aria-label="Download ${esc(t.title)}">${icon.download}</a>` : ''}
    <div class="track-comments" hidden></div>
  </li>`;
}

function bindTracks(node) {
  document.querySelectorAll('.track').forEach((row, i) => {
    const t = node.tracks[i];
    row.querySelector('.track-play').onclick = () => { if (player.current?.id === t.id) player.toggle(); else playFrom(node, i); };
    row.querySelector('[data-c]').onclick = (e) => {
      const box = row.querySelector('.track-comments');
      box.hidden = !box.hidden; e.currentTarget.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) drawComments(box, node, t);
    };
  });
}

function drawComments(box, node, t, at = null) {
  box.innerHTML = `${t.comments.length ? `<ul class="comments">${t.comments.map((c) => `<li><button class="chip chip-sm" data-seek="${c.at_seconds}">${fmtTime(c.at_seconds)}</button>
      <div data-user><b>${esc(c.author_name)}</b><p>${esc(c.body)}</p><span class="muted sm">${timeAgo(c.created_at)}</span></div></li>`).join('')}</ul>` : '<p class="muted sm">No comments yet. Be the first.</p>'}
    <form class="comment-form">
      ${session ? '' : '<input name="name" placeholder="Your name" maxlength="40" aria-label="Your name">'}
      <input class="time-input" name="at" value="${fmtTime(at ?? (player.current?.id === t.id ? player.time() : 0))}" aria-label="Time in the track">
      <input name="body" placeholder="Leave a note at this time" maxlength="1000" required aria-label="Comment">
      <button class="btn-solid">Post</button></form>`;
  box.querySelectorAll('[data-seek]').forEach((b) => (b.onclick = () => {
    const sec = Number(b.dataset.seek);
    if (player.current?.id === t.id) player.seek(sec); else playFrom(node, node.tracks.indexOf(t), sec);
  }));
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target; const [mm, ss] = f.at.value.split(':').map(Number);
    const atSec = (mm || 0) * 60 + (ss || 0);
    const { error } = await sb.rpc('add_comment', { p_slug: slug, p_track: t.id, p_at: atSec, p_body: f.body.value, p_name: f.elements.namedItem('name')?.value || null, p_password: pw });
    if (error) return toast(errText(error), 'error');
    t.comments.push({ author_name: session ? 'You' : (f.elements.namedItem('name')?.value || 'Guest'), at_seconds: atSec, body: f.body.value, created_at: new Date().toISOString() });
    t.comments.sort((a, b) => a.at_seconds - b.at_seconds);
    player.setComments(t.id, t.comments);
    const counter = box.closest('.track').querySelector('.mini-count'); if (counter) counter.textContent = t.comments.length;
    drawComments(box, node, t); toast('Comment posted', 'ok');
  };
}

function playFrom(node, index, seekTo = null) {
  const queue = node.tracks.map((t) => ({
    id: t.id, title: t.title, subtitle: `${node.name} · ${data.owner || ''}`, url: publicUrl('audio', t.path), mime: t.mime, file_name: t.file_name,
    cover: node.cover_url, seed: node.id, projectId: node.id, comments: t.comments,
    downloadUrl: data.allow_download ? `${publicUrl('audio', t.path)}?download=${encodeURIComponent(t.file_name)}` : null,
    onFirstPlay: () => sb.rpc('register_play', { p_slug: slug, p_track: t.id, p_password: pw }),
    onComment: (time) => {
      const row = document.querySelector(`.track[data-track="${t.id}"]`); if (!row) return;
      const box = row.querySelector('.track-comments'); box.hidden = false;
      drawComments(box, node, t, time); box.querySelector('[name=body]').focus();
    },
  }));
  player.play(queue, index).then(() => { if (seekTo != null) setTimeout(() => player.seek(seekTo), 400); });
}

async function save() {
  if (!session) { location.href = `./?auth=signup&next=${encodeURIComponent('s.html#' + slug)}`; return; }
  const { error } = await sb.rpc('save_share', { p_slug: slug, p_password: pw });
  if (error) return toast(errText(error), 'error');
  data.saved = true; toast('Saved to your library', 'ok'); render();
}

function syncPlaying() {
  document.querySelectorAll('.track').forEach((row) => {
    const on = player.current?.id === row.dataset.track;
    row.classList.toggle('now', on);
    const b = row.querySelector('.track-play'); const num = b.querySelector('.track-num')?.outerHTML || '';
    b.innerHTML = (on && player.playing ? icon.pause : icon.play) + num;
  });
  const sv = document.querySelector('.share-visual');
  hero3d?.setSpinning(player.playing && player.current?.projectId === sv?.dataset.id);
  const v = document.querySelector('.share-visual .vinyl');
  if (v) v.classList.toggle('spin', player.playing && player.current?.projectId === v.closest('[data-id]')?.dataset.id);
}

async function boot() {
  setupBanner();
  if (!isConfigured) return showStatus('error', 'This Tracklist site is not connected yet.');
  ({ data: { session } } = await sb.auth.getSession());
  navActions();
  player.addEventListener('state', syncPlaying);
  player.addEventListener('change', syncPlaying);
  window.addEventListener('hashchange', () => { const p = parse(); if (p.s !== slug || !data || data.status !== 'ok') load(); else render(); navActions(); });
  load();
}
boot();
