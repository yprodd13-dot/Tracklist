import { sb, publicUrl, errText, isConfigured, setupBanner } from './supa.js';
import { FREE_TRACK_LIMIT, MAX_FILE_MB } from './config.js';
import { icon, esc, toast, modal, confirmDialog, promptDialog, popMenu, tilt, fmtBytes, fmtTime, timeAgo, coverStyle, vinylHTML, folderHTML } from './ui.js';
import { player, isMidi } from './player.js';
import { mountVinyl3D } from './vinyl3d.js';
import { initContent } from './content.js';
initContent();

const $ = (s, r = document) => r.querySelector(s);
const st = {
  user: null, profile: null, usage: { tracks: 0, bytes: 0, premium: false, limit: FREE_TRACK_LIMIT },
  items: [], tracks: [], saved: [], notes: [], search: '', sort: 'recent', view: { type: 'root' },
  versions: new Map(), playingItem: null,
};
const byId = (id) => st.items.find((i) => i.id === id);
const children = (pid) => st.items.filter((i) => (i.parent_id || null) === (pid || null));
const tracksOf = (pid) => st.tracks.filter((t) => t.item_id === pid).sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
const shareUrl = (slug) => new URL(`s.html#${slug}`, location.href).href;
const AUDIO_EXT = { mp3: 'audio/mpeg', wav: 'audio/wav', mid: 'audio/midi', midi: 'audio/midi' };

// fill <span data-icon> placeholders
const paintIcons = (root = document) => root.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon[el.dataset.icon] || ''; });

function descendants(id) {
  const out = []; const walk = (pid) => children(pid).forEach((c) => { out.push(c); walk(c.id); });
  walk(id); return out;
}
function ancestors(id) {
  const out = []; let cur = byId(id);
  while (cur?.parent_id) { cur = byId(cur.parent_id); if (cur) out.unshift(cur); }
  return out;
}

// ─────────────────────────────── data
async function loadAll() {
  const uid = st.user.id;
  const [prof, items, tracks, usage, saved, notes] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
    sb.from('items').select('*').eq('owner_id', uid).order('created_at', { ascending: false }),
    sb.from('tracks').select('*').eq('owner_id', uid),
    sb.rpc('my_usage'),
    sb.rpc('list_saved'),
    sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(60),
  ]);
  for (const r of [items, tracks]) if (r.error) throw r.error;
  st.profile = prof.data; st.items = items.data || []; st.tracks = tracks.data || [];
  st.usage = usage.data || st.usage; st.saved = saved.data || []; st.notes = notes.data || [];
}

async function refresh() {
  try { await loadAll(); } catch (e) { toast(errText(e), 'error'); }
  renderChrome(); route();
}

async function loadVersions(trackIds) {
  if (!trackIds.length) return;
  const { data, error } = await sb.from('track_versions').select('*').in('track_id', trackIds).order('version');
  if (error) { toast(errText(error), 'error'); return; }
  trackIds.forEach((id) => st.versions.set(id, []));
  (data || []).forEach((v) => st.versions.get(v.track_id)?.push(v));
}
const currentVersion = (t) => (st.versions.get(t.id) || []).find((v) => v.version === t.current_version);

// ─────────────────────────────── chrome (sidebar, usage)
function renderChrome() {
  const u = st.usage, premium = u.premium;
  const pct = premium ? 100 : Math.min(100, (u.tracks / (u.limit || FREE_TRACK_LIMIT)) * 100);
  $('#usage').innerHTML = premium
    ? `<div class="usage-top"><b>Premium</b><span class="chip chip-premium">${icon.sparkle}Unlimited</span></div>
       <p class="muted sm">${u.tracks} tracks · ${fmtBytes(u.bytes)}</p>`
    : `<div class="usage-top"><b>${u.tracks} / ${u.limit || FREE_TRACK_LIMIT}</b><span class="muted sm">tracks</span></div>
       <div class="meter"><i style="width:${pct}%"></i></div>
       <button class="link-btn" id="goPremium">Get Premium</button>`;
  $('#goPremium')?.addEventListener('click', premiumModal);
  const name = st.profile?.username || st.user.email;
  $('#me').innerHTML = `<span class="avatar">${esc(name[0]?.toUpperCase() || '?')}</span>
    <div class="me-text" data-user><b>${esc(name)}</b><span class="muted sm">${esc(st.user.email)}</span></div>
    <button class="icon-btn" id="meMenu" aria-label="Account menu">${icon.more}</button>`;
  $('#meMenu').onclick = (e) => popMenu(e.currentTarget, [
    { label: 'Change producer name', icon: icon.gear, action: renameProfile },
    { label: 'Sign out', icon: icon.logout, action: async () => { await sb.auth.signOut(); location.href = './'; } },
  ]);
  const unread = st.notes.filter((n) => !n.read).length;
  const b = $('#unreadBadge'); b.hidden = !unread; b.textContent = unread > 9 ? '9+' : unread;
}

async function renameProfile() {
  const v = await promptDialog('Producer name', { label: 'Shown on your share links', value: st.profile?.username || '' });
  if (!v) return;
  const { error } = await sb.from('profiles').update({ username: v.slice(0, 32) }).eq('id', st.user.id);
  if (error) return toast(errText(error), 'error');
  st.profile.username = v.slice(0, 32); renderChrome(); toast('Saved', 'ok');
}

function premiumModal() {
  modal({
    title: 'Tracklist Premium',
    body: `<div class="premium-card">
        <span class="plan-shine"></span>
        <h4>Unlimited everything</h4>
        <p>Free accounts hold up to ${st.usage.limit || FREE_TRACK_LIMIT} tracks. Premium removes the limit on tracks, projects and folders.</p>
      </div>
      <p class="muted">Premium is switched on by the Tracklist team for now. Send us the email on your account (<b>${esc(st.user.email)}</b>) and we will turn it on.</p>`,
  });
}

// ─────────────────────────────── routing
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 'f' && b) return { type: 'folder', id: b };
  if (a === 'p' && b) return { type: 'project', id: b };
  if (['saved', 'pinned', 'activity'].includes(a)) return { type: a };
  return { type: 'root' };
}

function route() {
  st.view = parseHash();
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active',
    a.dataset.nav === st.view.type || (a.dataset.nav === 'root' && ['folder', 'project'].includes(st.view.type))));
  document.body.classList.remove('nav-open');
  const v = st.view;
  if ((v.type === 'folder' || v.type === 'project') && !byId(v.id)) { location.hash = '#/'; return; }
  renderCrumbs();
  if (st.search) return renderSearch();
  if (v.type === 'root') renderRoot();
  else if (v.type === 'folder') renderFolder(byId(v.id));
  else if (v.type === 'project') renderProject(byId(v.id));
  else if (v.type === 'saved') renderSaved();
  else if (v.type === 'pinned') renderPinned();
  else if (v.type === 'activity') renderActivity();
  $('.view').classList.remove('view-in'); void $('.view').offsetWidth; $('.view').classList.add('view-in');
}

function renderCrumbs() {
  const v = st.view; const parts = [{ label: 'Library', href: '#/', drop: 'root' }];
  if (v.type === 'folder' || v.type === 'project') {
    [...ancestors(v.id), byId(v.id)].forEach((it) => parts.push({ user: true, label: it.name, href: `#/${it.kind === 'folder' ? 'f' : 'p'}/${it.id}`, drop: it.kind === 'folder' ? it.id : null }));
  } else if (v.type !== 'root') parts.push({ label: v.type[0].toUpperCase() + v.type.slice(1), href: location.hash });
  $('#crumbs').innerHTML = parts.map((p, i) => `${i ? '<span class="crumb-sep">/</span>' : ''}<a href="${p.href}" class="crumb" ${p.drop ? `data-drop="${p.drop}"` : ''} ${p.user ? 'data-user' : ''} ${i === parts.length - 1 ? 'aria-current="page"' : ''}>${esc(p.label)}</a>`).join('');
  $('#crumbs').querySelectorAll('[data-drop]').forEach(bindDrop);
}

// ─────────────────────────────── sorting / cards
function sorted(list) {
  const l = [...list];
  if (st.sort === 'name') l.sort((a, b) => a.name.localeCompare(b.name));
  else if (st.sort === 'plays') l.sort((a, b) => (b.play_count || 0) - (a.play_count || 0));
  else l.sort((a, b) => (b.updated_at || b.created_at || b.saved_at).localeCompare(a.updated_at || a.created_at || a.saved_at));
  return l.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'folder' ? -1 : 1));
}

const visIcon = (v) => (v === 'public' ? icon.globe : v === 'password' ? icon.key : icon.lock);
const visLabel = (v) => (v === 'public' ? 'Public' : v === 'password' ? 'Password' : 'Private');

function itemMeta(it) {
  if (it.kind === 'folder') { const n = children(it.id).length; return `${n} item${n === 1 ? '' : 's'}`; }
  const n = tracksOf(it.id).length; return `${n} track${n === 1 ? '' : 's'}`;
}

function cardHTML(it) {
  const visual = it.kind === 'folder'
    ? folderHTML(it.cover_url, it.id)
    : vinylHTML(it.cover_url, it.id, { spinning: st.playingItem === it.id });
  return `<article class="card card-${it.kind}" draggable="true" data-id="${it.id}" data-kind="${it.kind}" tabindex="0" aria-label="${esc(it.name)}">
      <div class="card-visual">${visual}</div>
      <div class="card-meta">
        <div class="card-title"><b data-user>${esc(it.name)}</b>${it.pinned ? `<span class="pin-dot" title="Pinned">${icon.pin}</span>` : ''}</div>
        <span class="card-sub"><span class="vis vis-${it.visibility}" title="${visLabel(it.visibility)}">${visIcon(it.visibility)}</span>${itemMeta(it)}</span>
      </div>
      <button class="icon-btn card-more" aria-label="Options for ${esc(it.name)}">${icon.more}</button>
    </article>`;
}

function savedCardHTML(s) {
  const visual = s.kind === 'folder'
    ? folderHTML(s.cover_url, s.item_id)
    : vinylHTML(s.cover_url, s.item_id);
  return `<article class="card card-${s.kind} card-saved ${s.available ? '' : 'unavailable'}" data-saved="${s.item_id}" tabindex="0" aria-label="${esc(s.name)}">
      <div class="card-visual">${visual}</div>
      <div class="card-meta">
        <div class="card-title"><b data-user>${esc(s.name)}</b>${s.pinned ? `<span class="pin-dot">${icon.pin}</span>` : ''}</div>
        <span class="card-sub">${s.available ? `by <span data-user>${esc(s.owner || 'someone')}</span>` : 'No longer shared'}</span>
      </div>
      <button class="icon-btn card-more" aria-label="Options for ${esc(s.name)}">${icon.more}</button>
    </article>`;
}

function grid(items, savedList = []) {
  if (!items.length && !savedList.length) return '';
  return `<div class="grid">${items.map(cardHTML).join('')}${savedList.map(savedCardHTML).join('')}</div>`;
}

function bindCards(root = $('#view')) {
  root.querySelectorAll('.card[data-id]').forEach((el) => {
    const it = byId(el.dataset.id);
    const open = () => { location.hash = `#/${it.kind === 'folder' ? 'f' : 'p'}/${it.id}`; };
    el.addEventListener('click', (e) => { if (!e.target.closest('.card-more')) open(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    el.querySelector('.card-more').onclick = (e) => { e.stopPropagation(); itemMenu(e.currentTarget, it); };
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/tl-item', it.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); document.body.classList.add('is-dragging'); });
    el.addEventListener('dragend', () => { el.classList.remove('dragging'); document.body.classList.remove('is-dragging'); });
    if (it.kind === 'folder') { el.dataset.drop = it.id; bindDrop(el); }
    tilt(el.querySelector('.card-visual > *'), 12);
  });
  root.querySelectorAll('.card[data-saved]').forEach((el) => {
    const s = st.saved.find((x) => x.item_id === el.dataset.saved);
    const open = () => { if (s.available) location.href = shareUrl(s.share_slug); else toast('The owner stopped sharing this', 'error'); };
    el.addEventListener('click', (e) => { if (!e.target.closest('.card-more')) open(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    el.querySelector('.card-more').onclick = (e) => { e.stopPropagation(); savedMenu(e.currentTarget, s); };
    tilt(el.querySelector('.card-visual > *'), 12);
  });
}

function bindDrop(el) {
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/tl-item')) { e.preventDefault(); el.classList.add('drop-over'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop-over'));
  el.addEventListener('drop', async (e) => {
    e.preventDefault(); el.classList.remove('drop-over');
    const id = e.dataTransfer.getData('text/tl-item');
    const target = el.dataset.drop === 'root' ? null : el.dataset.drop;
    if (id) await moveItem(byId(id), target);
  });
}

async function moveItem(it, targetId) {
  if (!it || (it.parent_id || null) === (targetId || null) || it.id === targetId) return;
  if (targetId && descendants(it.id).some((d) => d.id === targetId)) return toast('A folder can’t go inside itself', 'error');
  const { error } = await sb.from('items').update({ parent_id: targetId }).eq('id', it.id);
  if (error) return toast(errText(error), 'error');
  it.parent_id = targetId;
  toast(`Moved to ${targetId ? byId(targetId).name : 'Library'}`, 'ok');
  route();
}

function moveDialog(it) {
  const banned = new Set([it.id, ...descendants(it.id).map((d) => d.id)]);
  const rows = [];
  const walk = (pid, depth) => children(pid).filter((c) => c.kind === 'folder' && !banned.has(c.id)).sort((a, b) => a.name.localeCompare(b.name))
    .forEach((f) => { rows.push(`<button class="tree-row" data-to="${f.id}" style="--depth:${depth}">${icon.folder}<span>${esc(f.name)}</span></button>`); walk(f.id, depth + 1); });
  walk(null, 1);
  const m = modal({
    title: `Move "${it.name}"`,
    body: `<div class="tree"><button class="tree-row" data-to="" style="--depth:0">${icon.layers}<span>Library (top level)</span></button>${rows.join('')}</div>`,
  });
  m.body.querySelectorAll('[data-to]').forEach((b) => (b.onclick = async () => { m.close(); await moveItem(it, b.dataset.to || null); }));
}

function itemMenu(anchor, it) {
  popMenu(anchor, [
    { label: 'Open', icon: it.kind === 'folder' ? icon.folder : icon.disc, action: () => (location.hash = `#/${it.kind === 'folder' ? 'f' : 'p'}/${it.id}`) },
    { label: 'Settings & sharing', icon: icon.gear, action: () => settingsModal(it) },
    { label: 'Copy link', icon: icon.copy, action: () => copyLink(it) },
    { label: it.pinned ? 'Unpin' : 'Pin', icon: icon.pin, action: () => togglePin(it) },
    { label: 'Move to…', icon: icon.move, action: () => moveDialog(it) },
    { label: 'Change picture', icon: icon.image, action: () => pickCover(it) },
    { label: 'Rename', icon: icon.gear, action: () => renameItem(it) },
    '-',
    { label: 'Delete', icon: icon.trash, danger: true, action: () => deleteItem(it) },
  ]);
}

function savedMenu(anchor, s) {
  popMenu(anchor, [
    { label: 'Open', icon: icon.share, action: () => (location.href = shareUrl(s.share_slug)) },
    { label: s.pinned ? 'Unpin' : 'Pin', icon: icon.pin, action: async () => {
      const { error } = await sb.from('library_saves').update({ pinned: !s.pinned }).eq('item_id', s.item_id).eq('user_id', st.user.id);
      if (error) return toast(errText(error), 'error'); s.pinned = !s.pinned; route(); } },
    '-',
    { label: 'Remove from library', icon: icon.trash, danger: true, action: async () => {
      const { error } = await sb.from('library_saves').delete().eq('item_id', s.item_id).eq('user_id', st.user.id);
      if (error) return toast(errText(error), 'error'); st.saved = st.saved.filter((x) => x !== s); route(); } },
  ]);
}

async function togglePin(it) {
  const { error } = await sb.from('items').update({ pinned: !it.pinned }).eq('id', it.id);
  if (error) return toast(errText(error), 'error');
  it.pinned = !it.pinned; toast(it.pinned ? 'Pinned' : 'Unpinned', 'ok'); route();
}

async function renameItem(it) {
  const v = await promptDialog(`Rename ${it.kind}`, { label: 'Name', value: it.name });
  if (!v || v === it.name) return;
  const { error } = await sb.from('items').update({ name: v }).eq('id', it.id);
  if (error) return toast(errText(error), 'error');
  it.name = v; route();
}

async function copyLink(it) {
  await navigator.clipboard.writeText(shareUrl(it.share_slug)).catch(() => {});
  toast(it.visibility === 'private' ? 'Link copied. It’s private, so only you can open it until you share it.' : 'Link copied', 'ok', 4200);
}

// ─────────────────────────────── views
function empty(title, text, withCreate = true) {
  return `<div class="empty glass">
      <div class="empty-art" aria-hidden="true"><div class="vinyl spin sm"><div class="vinyl-disc"><div class="vinyl-label"></div></div></div></div>
      <h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
      ${withCreate ? `<div class="empty-actions"><button class="btn-gradient" data-new="project"><span>New project</span></button><button class="btn-ghost" data-new="folder">New folder</button></div>` : ''}
    </div>`;
}
function bindNewButtons() {
  $('#view').querySelectorAll('[data-new]').forEach((b) => (b.onclick = () => createItem(b.dataset.new)));
}

function renderRoot() {
  const roots = sorted(children(null));
  const pinnedOwn = st.items.filter((i) => i.pinned), pinnedSaved = st.saved.filter((s) => s.pinned);
  const savedRest = st.saved.filter((s) => !s.pinned);
  const name = st.profile?.username || '';
  $('#view').innerHTML = `
    <div class="view-head"><div><p class="eyebrow-serif">welcome back${name ? `<span data-user>, ${esc(name)}</span>` : ''}</p><h1>Your library</h1></div>
      <div class="view-actions"><button class="btn-gradient" data-new="project"><span>New project</span></button><button class="btn-ghost" data-new="folder">${icon.folder}New folder</button></div></div>
    ${pinnedOwn.length || pinnedSaved.length ? `<h2 class="row-title">${icon.pin}Pinned</h2>${grid(sorted(pinnedOwn), pinnedSaved)}` : ''}
    <h2 class="row-title">${icon.layers}Projects & folders</h2>
    ${roots.length ? grid(roots) : empty('Nothing here yet', 'Hit + to make your first project or folder. Projects hold tracks, folders hold projects and other folders.')}
    ${savedRest.length ? `<h2 class="row-title">${icon.star}Saved from others</h2>${grid([], savedRest)}` : ''}`;
  bindCards(); bindNewButtons();
}

function itemHeader(it) {
  const visual = it.kind === 'folder'
    ? folderHTML(it.cover_url, it.id, 'lg')
    : vinylHTML(it.cover_url, it.id, { spinning: st.playingItem === it.id, size: 'lg' });
  const exp = it.expires_at ? ` · link expires ${new Date(it.expires_at).toLocaleDateString()}` : '';
  return `<div class="item-hero glass">
      <button class="hero-visual" data-act="cover" aria-label="Change picture">${visual}<span class="hero-visual-tip">${icon.image}Change picture</span></button>
      <div class="item-hero-text">
        <p class="eyebrow-serif">${it.kind}</p>
        <h1 data-user>${esc(it.name)}</h1>
        ${it.description ? `<p class="muted" data-user>${esc(it.description)}</p>` : ''}
        <div class="chips">
          <button class="chip vis-chip vis-${it.visibility}" data-act="settings">${visIcon(it.visibility)}${visLabel(it.visibility)}</button>
          <span class="chip">${it.allow_download ? icon.download + 'Downloads on' : icon.lock + 'Listen only'}</span>
          <span class="chip">${icon.play}${it.play_count || 0} plays${exp}</span>
        </div>
        <div class="item-actions">
          ${it.kind === 'project' ? `<button class="btn-gradient" data-act="playall"><span>${icon.play}Play all</span></button>
             <button class="btn-ghost" data-act="upload">${icon.upload}Add tracks</button>` :
            `<button class="btn-gradient" data-new="project"><span>New project here</span></button>
             <button class="btn-ghost" data-new="folder">${icon.folder}New folder</button>`}
          <button class="btn-ghost" data-act="share">${icon.share}Share</button>
          <button class="icon-btn" data-act="more" aria-label="More options">${icon.more}</button>
        </div>
      </div>
    </div>`;
}

function bindHeader(it) {
  const v = $('#view');
  v.querySelector('[data-act=cover]').onclick = () => pickCover(it);
  v.querySelector('[data-act=settings]').onclick = () => settingsModal(it);
  v.querySelector('[data-act=share]').onclick = () => settingsModal(it, true);
  v.querySelector('[data-act=more]').onclick = (e) => itemMenu(e.currentTarget, it);
  v.querySelector('[data-act=playall]')?.addEventListener('click', () => playProject(it, 0));
  v.querySelector('[data-act=upload]')?.addEventListener('click', () => $('#trackInput').click());
  tilt(v.querySelector('.hero-visual > *'), 10);
  bindNewButtons();
  st.hero3d = null;
  if (it.kind === 'project') {
    const box = v.querySelector('.hero-visual');
    mountVinyl3D(box, { cover: it.cover_url, labelText: it.name.slice(0, 12).toUpperCase() }).then((h) => {
      if (!h) return;
      if (!box.isConnected) { h.destroy(); return; }
      st.hero3d = h; h.setSpinning(player.playing && st.playingItem === it.id);
    });
  }
}

function renderFolder(it) {
  const kids = sorted(children(it.id));
  $('#view').innerHTML = itemHeader(it) + (kids.length ? grid(kids) : empty('Empty folder', 'Make a project or folder here, or drag existing ones onto this folder’s name above.'));
  bindHeader(it); bindCards();
}

async function renderProject(it) {
  const list = tracksOf(it.id);
  await loadVersions(list.filter((t) => !st.versions.has(t.id)).map((t) => t.id));
  if (parseHash().id !== it.id) return;
  $('#view').innerHTML = itemHeader(it) + `
    <div class="dropzone glass-inset" id="dropzone" tabindex="0" role="button" aria-label="Upload tracks">
      ${icon.upload}<div><b>Drop .mp3, .wav or .midi here</b><span class="muted sm">or click to choose files · up to ${MAX_FILE_MB} MB each</span></div>
    </div>
    <div class="upload-list" id="uploadList"></div>
    <ol class="tracklist" id="tracklist">${list.map((t, i) => trackRow(t, i)).join('') || ''}</ol>
    ${list.length ? '' : '<p class="muted center pad">No tracks yet. Your first upload shows up here.</p>'}`;
  bindHeader(it);
  const dz = $('#dropzone');
  dz.onclick = () => $('#trackInput').click();
  dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#trackInput').click(); } };
  dz.ondragover = (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); dz.classList.add('over'); } };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); uploadTracks(it, [...e.dataTransfer.files]); };
  bindTrackRows(it);
}

function trackRow(t, i) {
  const v = currentVersion(t);
  const nowPlaying = player.current?.id === t.id;
  const midi = v && isMidi(v);
  return `<li class="track ${nowPlaying ? 'now' : ''}" data-track="${t.id}" draggable="true">
      <button class="track-play" aria-label="Play ${esc(t.title)}">${nowPlaying && player.playing ? icon.pause : icon.play}<span class="track-num">${i + 1}</span></button>
      <div class="track-main"><b class="track-title" data-user>${esc(t.title)}</b>
        <span class="muted sm">${midi ? `${icon.piano}MIDI` : (v ? (v.mime.includes('wav') ? 'WAV' : 'MP3') : '…')} · ${v ? fmtBytes(v.size_bytes) : ''}</span></div>
      <span class="chip chip-sm">v${t.current_version}</span>
      <span class="track-plays muted sm">${icon.play}${t.play_count || 0}</span>
      <button class="icon-btn" data-tact="comments" aria-label="Comments">${icon.chat}</button>
      <button class="icon-btn" data-tact="more" aria-label="Track options">${icon.more}</button>
    </li>`;
}

function bindTrackRows(it) {
  const list = $('#tracklist'); if (!list) return;
  const tracks = tracksOf(it.id);
  list.querySelectorAll('.track').forEach((row) => {
    const t = tracks.find((x) => x.id === row.dataset.track);
    row.querySelector('.track-play').onclick = () => {
      if (player.current?.id === t.id) player.toggle(); else playProject(it, tracks.indexOf(t));
    };
    row.querySelector('[data-tact=comments]').onclick = () => commentsModal(it, t);
    row.querySelector('[data-tact=more]').onclick = (e) => popMenu(e.currentTarget, [
      { label: 'Rename', icon: icon.gear, action: () => renameTrack(t) },
      { label: 'Replace audio (new version)', icon: icon.upload, action: () => pickVersion(it, t) },
      { label: 'Version history', icon: icon.history, action: () => versionsModal(it, t) },
      { label: 'Download', icon: icon.download, action: () => { const v = currentVersion(t); if (v) location.href = publicUrl('audio', v.storage_path) + `?download=${encodeURIComponent(v.file_name)}`; } },
      '-',
      { label: 'Delete track', icon: icon.trash, danger: true, action: () => deleteTrack(it, t) },
    ]);
    // reorder by drag
    row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/tl-track', t.id); row.classList.add('dragging'); });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/tl-track')) { e.preventDefault(); row.classList.add('drop-line'); } });
    row.addEventListener('dragleave', () => row.classList.remove('drop-line'));
    row.addEventListener('drop', async (e) => {
      row.classList.remove('drop-line');
      const from = e.dataTransfer.getData('text/tl-track'); if (!from || from === t.id) return;
      e.preventDefault();
      const order = tracks.filter((x) => x.id !== from); order.splice(order.indexOf(t), 0, tracks.find((x) => x.id === from));
      order.forEach((x, i) => (x.position = i));
      renderProject(it);
      const results = await Promise.all(order.map((x) => sb.from('tracks').update({ position: x.position }).eq('id', x.id)));
      if (results.some((r) => r.error)) toast('Could not save the new order', 'error');
    });
  });
}

function renderSaved() {
  const list = st.saved;
  $('#view').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">from other producers</p><h1>Saved</h1></div></div>
    ${list.length ? grid([], list) : empty('Nothing saved yet', 'When someone sends you a Tracklist link, hit "Save to library" and it lands here.', false)}`;
  bindCards();
}

function renderPinned() {
  const own = sorted(st.items.filter((i) => i.pinned)), saved = st.saved.filter((s) => s.pinned);
  $('#view').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">always on top</p><h1>Pinned</h1></div></div>
    ${own.length || saved.length ? grid(own, saved) : empty('No pins yet', 'Open the menu on any project or folder and choose Pin.', false)}`;
  bindCards();
}

function renderSearch() {
  const q = st.search.toLowerCase();
  const own = sorted(st.items.filter((i) => i.name.toLowerCase().includes(q)));
  const saved = st.saved.filter((s) => s.name.toLowerCase().includes(q));
  const tr = st.tracks.filter((t) => t.title.toLowerCase().includes(q)).slice(0, 20);
  $('#view').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">search</p><h1 data-user>“${esc(st.search)}”</h1></div></div>
    ${grid(own, saved) || ''}
    ${tr.length ? `<h2 class="row-title">${icon.disc}Tracks</h2><ul class="search-tracks">${tr.map((t) => `<li><a href="#/p/${t.item_id}">${icon.play}<b data-user>${esc(t.title)}</b><span class="muted sm">in <span data-user>${esc(byId(t.item_id)?.name || '')}</span></span></a></li>`).join('')}</ul>` : ''}
    ${!own.length && !saved.length && !tr.length ? '<p class="muted pad">No matches.</p>' : ''}`;
  bindCards();
  $('#view').querySelectorAll('.search-tracks a').forEach((a) => a.addEventListener('click', () => { st.search = ''; $('#search').value = ''; }));
}

async function renderActivity() {
  $('#view').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">plays, saves and comments</p><h1>Activity</h1></div>
    ${st.notes.length ? '<button class="btn-ghost" id="clearNotes">Clear all</button>' : ''}</div>
    ${st.notes.length ? `<ul class="activity">${st.notes.map((n) => `
      <li class="note glass ${n.read ? '' : 'unread'}"><span class="note-ic">${icon[n.kind === 'save' ? 'star' : n.kind === 'comment' ? 'chat' : n.kind === 'premium' ? 'sparkle' : 'play']}</span>
        <div><p data-user>${esc(n.message)}</p><span class="muted sm">${timeAgo(n.created_at)}</span></div>
        ${n.item_id && byId(n.item_id) ? `<a class="btn-ghost sm" href="#/${byId(n.item_id).kind === 'folder' ? 'f' : 'p'}/${n.item_id}">Open</a>` : ''}</li>`).join('')}</ul>`
      : empty('All quiet', 'When people play, save or comment on your shared links, it shows up here.', false)}`;
  $('#clearNotes')?.addEventListener('click', async () => {
    await sb.from('notifications').delete().eq('user_id', st.user.id); st.notes = []; renderChrome(); renderActivity();
  });
  const unread = st.notes.filter((n) => !n.read);
  if (unread.length) {
    await sb.from('notifications').update({ read: true }).eq('user_id', st.user.id).eq('read', false);
    st.notes.forEach((n) => (n.read = true)); renderChrome();
  }
}

// ─────────────────────────────── create / delete
async function createItem(kind) {
  const v = st.view;
  let parent = null;
  if (v.type === 'folder') parent = v.id;
  if (v.type === 'project') parent = byId(v.id)?.parent_id || null;
  const name = await promptDialog(kind === 'folder' ? 'New folder' : 'New project', { label: 'Name', placeholder: kind === 'folder' ? 'e.g. drill pack' : 'e.g. late night ideas', okText: 'Create' });
  if (!name) return;
  const { data, error } = await sb.from('items').insert({ kind, name, parent_id: parent }).select().single();
  if (error) return toast(errText(error), 'error');
  st.items.unshift(data);
  toast(`${kind === 'folder' ? 'Folder' : 'Project'} created with its own private link`, 'ok');
  location.hash = `#/${kind === 'folder' ? 'f' : 'p'}/${data.id}`;
  if (parseHash().id === data.id) route();
}

async function collectPaths(itemIds) {
  const tids = st.tracks.filter((t) => itemIds.includes(t.item_id)).map((t) => t.id);
  if (!tids.length) return [];
  const { data } = await sb.from('track_versions').select('storage_path').in('track_id', tids);
  return (data || []).map((r) => r.storage_path);
}
async function removeStorage(bucket, paths) {
  for (let i = 0; i < paths.length; i += 100) await sb.storage.from(bucket).remove(paths.slice(i, i + 100));
}
const coverPath = (url) => (url && url.includes('/object/public/covers/') ? decodeURIComponent(url.split('/object/public/covers/')[1]) : null);

async function deleteItem(it) {
  const desc = descendants(it.id);
  const extra = it.kind === 'folder' && desc.length ? ` and the ${desc.length} item${desc.length === 1 ? '' : 's'} inside it` : '';
  const ok = await confirmDialog(`Delete "${it.name}"?`, `This deletes the ${it.kind}${extra}, all tracks and the share link. It can’t be undone.`, { okText: 'Delete', danger: true });
  if (!ok) return;
  const all = [it, ...desc];
  const paths = await collectPaths(all.map((x) => x.id));
  const covers = all.map((x) => coverPath(x.cover_url)).filter(Boolean);
  const { error } = await sb.from('items').delete().eq('id', it.id);
  if (error) return toast(errText(error), 'error');
  await removeStorage('audio', paths); await removeStorage('covers', covers);
  const gone = new Set(all.map((x) => x.id));
  st.items = st.items.filter((x) => !gone.has(x.id));
  st.tracks = st.tracks.filter((t) => !gone.has(t.item_id));
  toast('Deleted', 'ok');
  if (gone.has(parseHash().id)) location.hash = it.parent_id ? `#/f/${it.parent_id}` : '#/';
  else route();
  refreshUsage();
}

async function refreshUsage() { const { data } = await sb.rpc('my_usage'); if (data) { st.usage = data; renderChrome(); } }

// ─────────────────────────────── covers
let coverTarget = null;
function pickCover(it) { coverTarget = it; $('#coverInput').value = ''; $('#coverInput').click(); }
async function uploadCover(file) {
  const it = coverTarget; if (!it || !file) return;
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return toast('Use a PNG, JPG, WEBP or GIF', 'error');
  if (file.size > 5 * 1024 * 1024) return toast('Pictures can be up to 5 MB', 'error');
  toast('Uploading picture…');
  const ext = file.name.split('.').pop().toLowerCase().replace(/[^a-z]/g, '') || 'jpg';
  const path = `${st.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('covers').upload(path, file, { contentType: file.type, upsert: false });
  if (error) return toast(errText(error), 'error');
  const old = coverPath(it.cover_url);
  const url = publicUrl('covers', path);
  const r = await sb.from('items').update({ cover_url: url }).eq('id', it.id);
  if (r.error) return toast(errText(r.error), 'error');
  if (old) sb.storage.from('covers').remove([old]);
  it.cover_url = url; toast('Picture updated', 'ok'); route();
}

// ─────────────────────────────── tracks
function audioMime(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  return AUDIO_EXT[ext] || null;
}
const safeName = (n) => n.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').slice(-120) || 'track';

async function uploadOne(file, onRow) {
  const mime = audioMime(file);
  if (!mime) throw new Error('Only .mp3, .wav and .midi files are allowed.');
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`That file is over ${MAX_FILE_MB} MB.`);
  const path = `${st.user.id}/${crypto.randomUUID()}/${safeName(file.name)}`;
  onRow?.('Uploading');
  const { error } = await sb.storage.from('audio').upload(path, file, { contentType: mime, upsert: false, cacheControl: '31536000' });
  if (error) throw error;
  return { path, mime };
}

async function uploadTracks(it, files) {
  files = files.filter(Boolean);
  if (!files.length) return;
  const left = st.usage.premium ? Infinity : (st.usage.limit || FREE_TRACK_LIMIT) - st.usage.tracks;
  if (left <= 0) return premiumModal();
  if (files.length > left) { toast(`Only ${left} more track${left === 1 ? '' : 's'} fit on the free plan. Uploading the first ${left}.`, 'error', 5000); files = files.slice(0, left); }
  const box = $('#uploadList');
  let pos = tracksOf(it.id).length;
  for (const file of files) {
    const row = document.createElement('div');
    row.className = 'upload-row glass-inset';
    row.innerHTML = `<span class="spinner"></span><b data-user>${esc(file.name)}</b><span class="muted sm">Checking</span>`;
    box?.appendChild(row);
    const status = (s) => { row.querySelector('.muted').textContent = s; };
    let trackId = null;
    try {
      if (!audioMime(file)) throw new Error('Only .mp3, .wav and .midi files are allowed.');
      if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`Over ${MAX_FILE_MB} MB.`);
      const title = file.name.replace(/\.(mp3|wav|midi?)$/i, '').slice(0, 160) || 'Untitled';
      const { data: t, error } = await sb.from('tracks').insert({ item_id: it.id, title, position: pos++ }).select().single();
      if (error) throw error;
      trackId = t.id;
      const up = await uploadOne(file, status);
      const v = await sb.from('track_versions').insert({ track_id: t.id, version: 1, storage_path: up.path, file_name: file.name.slice(0, 200), mime: up.mime, size_bytes: file.size }).select().single();
      if (v.error) { await sb.storage.from('audio').remove([up.path]); throw v.error; }
      st.tracks.push(t); st.versions.set(t.id, [v.data]);
      row.remove();
    } catch (e) {
      if (trackId) await sb.from('tracks').delete().eq('id', trackId);
      row.classList.add('failed'); row.querySelector('.spinner').remove(); status(errText(e));
      if (String(e.message || '').includes('FREE_LIMIT')) { premiumModal(); break; }
    }
  }
  await refreshUsage();
  if (parseHash().id === it.id) { const keep = [...(box?.querySelectorAll('.failed') || [])]; await renderProject(it); keep.forEach((k) => $('#uploadList')?.appendChild(k)); }
}

let versionTarget = null;
function pickVersion(it, t) { versionTarget = { it, t }; $('#versionInput').value = ''; $('#versionInput').click(); }
async function uploadVersion(file) {
  const { it, t } = versionTarget || {}; if (!t || !file) return;
  toast('Uploading new version…');
  try {
    const up = await uploadOne(file);
    const n = Math.max(0, ...(st.versions.get(t.id) || []).map((v) => v.version)) + 1;
    const v = await sb.from('track_versions').insert({ track_id: t.id, version: n, storage_path: up.path, file_name: file.name.slice(0, 200), mime: up.mime, size_bytes: file.size }).select().single();
    if (v.error) { await sb.storage.from('audio').remove([up.path]); throw v.error; }
    const u = await sb.from('tracks').update({ current_version: n }).eq('id', t.id);
    if (u.error) throw u.error;
    st.versions.get(t.id)?.push(v.data); t.current_version = n;
    toast(`Now on v${n}. Older versions are kept in the history.`, 'ok', 4000);
    refreshUsage(); if (parseHash().id === it.id) renderProject(it);
  } catch (e) { toast(errText(e), 'error'); }
}

async function renameTrack(t) {
  const v = await promptDialog('Rename track', { label: 'Title', value: t.title });
  if (!v || v === t.title) return;
  const { error } = await sb.from('tracks').update({ title: v.slice(0, 160) }).eq('id', t.id);
  if (error) return toast(errText(error), 'error');
  t.title = v.slice(0, 160); route();
}

async function deleteTrack(it, t) {
  if (!(await confirmDialog(`Delete "${t.title}"?`, 'All versions and comments of this track are deleted.', { okText: 'Delete', danger: true }))) return;
  const paths = (st.versions.get(t.id) || []).map((v) => v.storage_path);
  const { error } = await sb.from('tracks').delete().eq('id', t.id);
  if (error) return toast(errText(error), 'error');
  await removeStorage('audio', paths);
  st.tracks = st.tracks.filter((x) => x.id !== t.id);
  if (player.current?.id === t.id) player.close();
  refreshUsage(); renderProject(it);
}

function versionsModal(it, t) {
  const draw = (m) => {
    const vs = [...(st.versions.get(t.id) || [])].sort((a, b) => b.version - a.version);
    m.body.innerHTML = `<ul class="versions">${vs.map((v) => `
      <li class="${v.version === t.current_version ? 'current' : ''}">
        <span class="chip chip-sm">v${v.version}</span>
        <div><b data-user>${esc(v.file_name)}</b><span class="muted sm">${fmtBytes(v.size_bytes)} · ${timeAgo(v.created_at)}</span></div>
        <button class="icon-btn" data-play="${v.id}" aria-label="Play v${v.version}">${icon.play}</button>
        ${v.version === t.current_version ? '<span class="chip chip-sm chip-on">Current</span>' : `<button class="btn-ghost sm" data-use="${v.id}">Use this</button><button class="icon-btn" data-del="${v.id}" aria-label="Delete v${v.version}">${icon.trash}</button>`}
      </li>`).join('')}</ul>
      <div class="modal-actions"><button class="btn-gradient" data-new><span>${icon.upload}Upload a new version</span></button></div>`;
    m.body.querySelector('[data-new]').onclick = () => { m.close(); pickVersion(it, t); };
    m.body.querySelectorAll('[data-play]').forEach((b) => (b.onclick = () => {
      const v = vs.find((x) => x.id === b.dataset.play);
      player.play([{ id: `${t.id}:v${v.version}`, title: `${t.title} (v${v.version})`, subtitle: it.name, url: publicUrl('audio', v.storage_path), mime: v.mime, file_name: v.file_name, cover: it.cover_url, seed: it.id }], 0);
    }));
    m.body.querySelectorAll('[data-use]').forEach((b) => (b.onclick = async () => {
      const v = vs.find((x) => x.id === b.dataset.use);
      const { error } = await sb.from('tracks').update({ current_version: v.version }).eq('id', t.id);
      if (error) return toast(errText(error), 'error');
      t.current_version = v.version; draw(m); renderProject(it);
    }));
    m.body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      const v = vs.find((x) => x.id === b.dataset.del);
      const { error } = await sb.from('track_versions').delete().eq('id', v.id);
      if (error) return toast(errText(error), 'error');
      await sb.storage.from('audio').remove([v.storage_path]);
      st.versions.set(t.id, (st.versions.get(t.id) || []).filter((x) => x.id !== v.id)); draw(m); refreshUsage();
    }));
  };
  const m = modal({ title: `Versions of "${t.title}"`, body: '' }); draw(m);
}

async function commentsModal(it, t, atTime = null) {
  const m = modal({ title: `Comments on "${t.title}"`, body: '<p class="muted">Loading…</p>' });
  const load = async () => {
    const { data, error } = await sb.from('comments').select('*').eq('track_id', t.id).order('at_seconds');
    if (error) { m.body.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
    player.setComments(t.id, data);
    m.body.innerHTML = `
      ${data.length ? `<ul class="comments">${data.map((c) => `<li><button class="chip chip-sm" data-seek="${c.at_seconds}">${fmtTime(c.at_seconds)}</button>
          <div data-user><b>${esc(c.author_name)}</b><p>${esc(c.body)}</p><span class="muted sm">${timeAgo(c.created_at)}</span></div>
          <button class="icon-btn" data-del="${c.id}" aria-label="Delete comment">${icon.trash}</button></li>`).join('')}</ul>`
        : '<p class="muted">No comments yet. Share the link and listeners can leave notes at exact moments.</p>'}
      <form class="comment-form"><input class="time-input" name="at" value="${fmtTime(atTime ?? (player.current?.id === t.id ? player.time() : 0))}" aria-label="Time">
        <input name="body" placeholder="Add a note at this time" maxlength="1000" required><button class="btn-solid">Post</button></form>`;
    m.body.querySelectorAll('[data-seek]').forEach((b) => (b.onclick = () => { if (player.current?.id === t.id) player.seek(Number(b.dataset.seek)); else playProject(it, tracksOf(it.id).indexOf(t), Number(b.dataset.seek)); }));
    m.body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await sb.from('comments').delete().eq('id', b.dataset.del); load(); }));
    m.body.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const [mm, ss] = e.target.at.value.split(':').map(Number);
      const at = (mm || 0) * 60 + (ss || 0);
      const { error: err } = await sb.rpc('add_comment', { p_slug: it.share_slug, p_track: t.id, p_at: at, p_body: e.target.body.value });
      if (err) return toast(errText(err), 'error');
      load();
    };
  };
  load();
}

function playProject(it, index = 0, seekTo = null) {
  const list = tracksOf(it.id).filter((t) => currentVersion(t));
  if (!list.length) return toast('Upload a track first', 'error');
  const queue = list.map((t) => {
    const v = currentVersion(t);
    return {
      id: t.id, title: t.title, subtitle: it.name, url: publicUrl('audio', v.storage_path), mime: v.mime, file_name: v.file_name,
      cover: it.cover_url, seed: it.id, itemId: it.id, comments: [],
      downloadUrl: publicUrl('audio', v.storage_path) + `?download=${encodeURIComponent(v.file_name)}`,
      onComment: () => commentsModal(it, t, player.time()),
    };
  });
  player.play(queue, Math.max(0, index)).then(() => { if (seekTo != null) setTimeout(() => player.seek(seekTo), 400); });
  sb.from('comments').select('track_id, author_name, at_seconds, body').in('track_id', list.map((t) => t.id))
    .then(({ data }) => list.forEach((t) => player.setComments(t.id, (data || []).filter((c) => c.track_id === t.id))));
}

// ─────────────────────────────── settings & sharing
async function rotateFiles(it) {
  // Give every audio file inside this item a new secret address, so old copied file URLs stop working.
  const ids = [it.id, ...descendants(it.id).map((d) => d.id)];
  const tids = st.tracks.filter((t) => ids.includes(t.item_id)).map((t) => t.id);
  if (!tids.length) return;
  const { data } = await sb.from('track_versions').select('id, storage_path, file_name').in('track_id', tids);
  for (const v of data || []) {
    const np = `${st.user.id}/${crypto.randomUUID()}/${safeName(v.file_name)}`;
    const mv = await sb.storage.from('audio').move(v.storage_path, np);
    if (mv.error) continue;
    await sb.from('track_versions').update({ storage_path: np }).eq('id', v.id);
  }
  st.versions.clear();
}

async function settingsModal(it, focusShare = false) {
  const hasPw = it.visibility === 'password' ? (await sb.rpc('item_has_password', { p_item: it.id })).data : false;
  const expVal = it.expires_at ? new Date(new Date(it.expires_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  const m = modal({
    title: `${it.kind === 'folder' ? 'Folder' : 'Project'} settings`, wide: true,
    body: `<form class="settings">
      <div class="settings-grid">
        <div class="stack">
          <label class="field"><span>Name</span><input name="name" value="${esc(it.name)}" maxlength="120" required></label>
          <label class="field"><span>Description</span><textarea name="description" rows="3" maxlength="500" placeholder="Optional">${esc(it.description)}</textarea></label>
          <div class="field"><span>Picture</span>
            <div class="cover-row"><div class="cover-thumb" style="${coverStyle(it.cover_url, it.id)}"></div>
              <button type="button" class="btn-ghost sm" data-cover>${icon.image}Change</button>
              ${it.cover_url ? `<button type="button" class="link-btn" data-uncover>Remove</button>` : ''}</div></div>
        </div>
        <div class="stack share-col" id="shareCol">
          <div class="field"><span>Who can open the link</span>
            <div class="seg vis-seg" role="radiogroup">
              ${['private', 'public', 'password'].map((v) => `<label><input type="radio" name="visibility" value="${v}" ${it.visibility === v ? 'checked' : ''}><span>${visIcon(v)}${visLabel(v)}</span></label>`).join('')}
            </div>
            <p class="muted sm vis-help"></p></div>
          <label class="field pw-field"><span>Password ${hasPw ? '(leave empty to keep the current one)' : ''}</span>
            <input name="password" type="text" autocomplete="off" placeholder="${hasPw ? '••••••' : 'At least 4 characters'}" minlength="4"></label>
          <label class="toggle"><input type="checkbox" name="allow_download" ${it.allow_download ? 'checked' : ''}><span class="toggle-ui"></span><span>Let people download the files</span></label>
          <div class="two">
            <label class="field"><span>Link expires</span>
              <select name="expiry"><option value="keep">${it.expires_at ? 'Keep current date' : 'Never'}</option><option value="never">Never</option><option value="1">In 24 hours</option><option value="7">In 7 days</option><option value="30">In 30 days</option><option value="custom">Pick a date…</option></select></label>
            <label class="field"><span>Max plays</span><input name="max_plays" type="number" min="1" placeholder="Unlimited" value="${it.max_plays || ''}"></label>
          </div>
          <label class="field custom-date" hidden><span>Expiry date</span><input name="expires_custom" type="datetime-local" value="${expVal}"></label>
          <div class="field"><span>Share link</span>
            <div class="link-box glass-inset"><input readonly value="${esc(shareUrl(it.share_slug))}" aria-label="Share link"><button type="button" class="icon-btn" data-copy aria-label="Copy link">${icon.copy}</button></div>
            <button type="button" class="link-btn" data-regen>${icon.refresh} Make a new link (the old one stops working)</button></div>
        </div>
      </div>
      <p class="form-error" role="alert"></p>
      <div class="modal-actions spread"><button type="button" class="btn-danger-ghost" data-delete>${icon.trash}Delete ${it.kind}</button>
        <div><button type="button" class="btn-ghost" data-cancel>Cancel</button><button class="btn-gradient"><span>Save</span></button></div></div>
    </form>`,
  });
  const f = m.body.querySelector('form');
  const help = { private: 'Only you can open it.', public: 'Anyone with the link can listen.', password: 'People need the link and the password.' };
  const sync = () => {
    const v = f.visibility.value;
    f.querySelector('.vis-help').textContent = help[v] + (it.kind === 'folder' ? ' Everything inside the folder is included.' : '');
    f.querySelector('.pw-field').hidden = v !== 'password';
    f.querySelector('.custom-date').hidden = f.expiry.value !== 'custom';
  };
  f.addEventListener('change', sync); sync();
  if (focusShare) setTimeout(() => m.body.querySelector('#shareCol').scrollIntoView({ block: 'nearest' }), 50);
  f.querySelector('[data-cancel]').onclick = m.close;
  f.querySelector('[data-cover]').onclick = () => { m.close(); pickCover(it); };
  f.querySelector('[data-uncover]')?.addEventListener('click', async () => {
    const old = coverPath(it.cover_url);
    await sb.from('items').update({ cover_url: null }).eq('id', it.id);
    if (old) sb.storage.from('covers').remove([old]);
    it.cover_url = null; m.close(); route();
  });
  f.querySelector('[data-copy]').onclick = () => copyLink(it);
  f.querySelector('[data-delete]').onclick = () => { m.close(); deleteItem(it); };
  f.querySelector('[data-regen]').onclick = async () => {
    if (!(await confirmDialog('Make a new link?', 'The current link stops working straight away. Anyone who saved it keeps access from their library.', { okText: 'New link' }))) return;
    const { data, error } = await sb.rpc('regenerate_slug', { p_item: it.id });
    if (error) return toast(errText(error), 'error');
    it.share_slug = data;
    toast('Securing files…');
    await rotateFiles(it);
    f.querySelector('.link-box input').value = shareUrl(data);
    toast('New link ready', 'ok');
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const err = f.querySelector('.form-error'); err.textContent = '';
    const vis = f.visibility.value, pw = f.password.value;
    if (vis === 'password' && !pw && !hasPw) { err.textContent = 'Set a password for this link.'; return; }
    if (vis === 'password' && pw && pw.length < 4) { err.textContent = 'Passwords need at least 4 characters.'; return; }
    let expires_at = it.expires_at;
    const ex = f.expiry.value;
    if (ex === 'never') expires_at = null;
    else if (['1', '7', '30'].includes(ex)) expires_at = new Date(Date.now() + Number(ex) * 86400000).toISOString();
    else if (ex === 'custom') {
      if (!f.expires_custom.value) { err.textContent = 'Pick an expiry date.'; return; }
      expires_at = new Date(f.expires_custom.value).toISOString();
    }
    const patch = {
      name: f.elements.namedItem('name').value.trim() || it.name, description: f.description.value.trim(), visibility: vis,
      allow_download: f.allow_download.checked, expires_at, max_plays: f.max_plays.value ? Math.max(1, parseInt(f.max_plays.value, 10)) : null,
    };
    const btn = f.querySelector('.btn-gradient'); btn.disabled = true;
    try {
      if (vis === 'password' && pw) { const r = await sb.rpc('set_item_password', { p_item: it.id, p_password: pw }); if (r.error) throw r.error; }
      if (vis !== 'password' && it.visibility === 'password') await sb.rpc('set_item_password', { p_item: it.id, p_password: null });
      const { data, error } = await sb.from('items').update(patch).eq('id', it.id).select().single();
      if (error) throw error;
      const wasShared = it.visibility !== 'private';
      Object.assign(it, data);
      m.close();
      if (wasShared && vis === 'private') { toast('Made private. Securing files…'); await rotateFiles(it); }
      toast('Saved', 'ok'); route();
    } catch (ex2) { err.textContent = errText(ex2); } finally { btn.disabled = false; }
  };
}

// ─────────────────────────────── boot
async function boot() {
  setupBanner(); paintIcons();
  if (!isConfigured) { $('#view').innerHTML = empty('Almost there', 'Connect Supabase in assets/js/config.js to start using Tracklist.', false); return; }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.href = `./?auth=signin&next=${encodeURIComponent('app.html' + location.hash)}`; return; }
  st.user = session.user;
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.href = './'; });

  $('#view').innerHTML = '<div class="loading-view"><div class="vinyl spin"><div class="vinyl-disc"><div class="vinyl-label"></div></div></div></div>';
  try { await loadAll(); } catch (e) { toast(errText(e), 'error'); }
  renderChrome(); route();

  window.addEventListener('hashchange', route);
  window.addEventListener('focus', () => { sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(60).then(({ data }) => { if (data) { st.notes = data; renderChrome(); } }); });
  $('#search').addEventListener('input', (e) => { st.search = e.target.value.trim(); route(); });
  $('#sort').addEventListener('change', (e) => { st.sort = e.target.value; route(); });
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  $('#fab').onclick = (e) => {
    $('#fab').classList.add('open');
    const menu = popMenu(e.currentTarget, [
      { label: 'New project', icon: icon.disc, action: () => createItem('project') },
      { label: 'New folder', icon: icon.folder, action: () => createItem('folder') },
      st.view.type === 'project' ? { label: 'Upload tracks here', icon: icon.upload, action: () => $('#trackInput').click() } : null,
    ]);
    menu.classList.add('fab-menu');
    new MutationObserver((_, o) => { if (!menu.isConnected) { $('#fab').classList.remove('open'); o.disconnect(); } }).observe(document.body, { childList: true });
  };
  $('#coverInput').addEventListener('change', (e) => uploadCover(e.target.files[0]));
  $('#trackInput').addEventListener('change', (e) => { const it = byId(parseHash().id); if (it?.kind === 'project') uploadTracks(it, [...e.target.files]); e.target.value = ''; });
  $('#versionInput').addEventListener('change', (e) => uploadVersion(e.target.files[0]));

  player.addEventListener('change', (e) => { st.playingItem = e.detail?.itemId || null; syncPlaying(); });
  player.addEventListener('state', syncPlaying);
}

function syncPlaying() {
  st.hero3d?.setSpinning(player.playing && st.playingItem === parseHash().id);
  document.querySelectorAll('.card[data-id] .vinyl, .item-hero .vinyl').forEach((v) => {
    const id = v.closest('[data-id]')?.dataset.id || parseHash().id;
    v.classList.toggle('spin', player.playing && st.playingItem === id);
  });
  document.querySelectorAll('.track').forEach((row) => {
    const on = player.current?.id === row.dataset.track;
    row.classList.toggle('now', on);
    const b = row.querySelector('.track-play');
    const num = b.querySelector('.track-num')?.outerHTML || '';
    b.innerHTML = (on && player.playing ? icon.pause : icon.play) + num;
  });
}

boot();
