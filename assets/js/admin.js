import { sb, isolatedClient, errText, isConfigured, setupBanner, publicUrl } from './supa.js';
import { initContent, refreshContent, saveContent, getContent, FONT_CHOICES } from './content.js';
initContent({ texts: false });
import { mergeWelcome } from './defaults.js';
import { icon, esc, toast, fmtBytes, timeAgo, confirmDialog } from './ui.js';

const $ = (s, r = document) => r.querySelector(s);
let me = null, myRole = 'admin', tab = 'overview', welcome = mergeWelcome();

function loginView(msg = '') {
  $('#admin').innerHTML = `<form class="gate glass admin-login" id="login">
      <span class="gate-lock">${icon.lock}</span>
      <p class="eyebrow-serif">staff only</p><h1>Control room</h1>
      <label class="field"><span>Admin email</span><input name="email" type="email" autocomplete="username" required></label>
      <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
      <p class="form-error" role="alert">${esc(msg)}</p>
      <button class="btn-gradient btn-block"><span>Enter</span></button></form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: e.target.email.value.trim(), password: e.target.password.value });
    if (error) return loginView(errText(error));
    check();
  };
}

async function check() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginView();
  const { data: isAdmin } = await sb.rpc('is_admin');
  if (!isAdmin) { await sb.auth.signOut(); return loginView('That account is not an admin.'); }
  me = session.user;
  const { data: admins } = await sb.rpc('admin_list_admins');
  myRole = (admins || []).find((a) => a.user_id === me.id)?.role || 'admin';
  shell();
}

function shell() {
  $('#admin').innerHTML = `<div class="admin-wrap">
    <aside class="sidebar glass">
      <a class="brand" href="./"><span class="brand-mark"></span><span class="brand-word">TRACKLIST</span></a>
      <p class="eyebrow-serif admin-tag">control room</p>
      <nav class="side-nav">
        <a href="#" data-tab="overview">${icon.layers}Overview</a>
        <a href="#" data-tab="users">${icon.star}Users & Premium</a>
        <a href="#" data-tab="admins">${icon.key}Admins</a>
        <a href="#" data-tab="welcome">${icon.sparkle}Welcome page</a>
        <a href="#" data-tab="texts">${icon.chat}Text</a>
        <a href="#" data-tab="images">${icon.image}Images & logo</a>
        <a href="#" data-tab="theme">${icon.layers}Theme</a>
      </nav>
      <div class="me"><span class="avatar">${esc(me.email[0].toUpperCase())}</span><div class="me-text"><b>${myRole === 'owner' ? 'Owner' : 'Admin'}</b><span class="muted sm">${esc(me.email)}</span></div>
        <button class="icon-btn" id="out" aria-label="Sign out">${icon.logout}</button></div>
    </aside>
    <main class="main"><section class="view" id="pane"></section></main></div>`;
  document.querySelectorAll('[data-tab]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); tab = a.dataset.tab; draw(); }));
  $('#out').onclick = async () => { await sb.auth.signOut(); loginView(); };
  draw();
}

function draw() {
  document.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  ({ overview, users, admins, welcome: welcomeEditor, texts: textsTab, images: imagesTab, theme: themeTab })[tab]();
}

async function overview() {
  $('#pane').innerHTML = '<p class="muted">Loading…</p>';
  const { data: s, error } = await sb.rpc('admin_stats');
  if (error) { $('#pane').innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
  const tiles = [
    ['Users', s.users, `${s.new_users_7d} new this week`], ['Premium', s.premium, 'accounts'],
    ['Tracks', s.tracks, 'uploaded'], ['Storage', fmtBytes(s.bytes), 'of audio'],
    ['Plays', s.plays, 'on shared links'], ['Saves', s.saves, 'to libraries'],
    ['Projects', s.projects, `${s.folders} folders`], ['Shared links', s.public_links, 'public or password'],
  ];
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">at a glance</p><h1>Overview</h1></div>
      <button class="btn-ghost" id="reload">${icon.refresh}Refresh</button></div>
    <div class="stat-grid">${tiles.map(([k, v, sub]) => `<div class="stat glass"><span class="muted sm">${k}</span><b>${esc(String(v))}</b><span class="muted sm">${sub}</span></div>`).join('')}</div>
    <p class="muted sm pad">Supabase's free plan includes 1 GB of file storage. Keep an eye on the Storage number.</p>`;
  $('#reload').onclick = overview;
}

async function users(q = '') {
  const { data: lim } = await sb.from('site_settings').select('value').eq('key', 'limits').maybeSingle();
  const limit = lim?.value?.free_tracks || 30;
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">accounts</p><h1>Users & Premium</h1></div></div>
    <form class="limit-box glass" id="limitForm"><div><b>Free plan limit</b><span class="muted sm">How many tracks a free account can upload. Premium is always unlimited.</span></div>
      <input type="number" name="n" min="1" max="100000" value="${limit}" aria-label="Free track limit"><span class="muted sm">tracks</span><button class="btn-gradient"><span>Save</span></button></form>
    <label class="search glass-inset wide">${icon.search}<input id="q" type="search" placeholder="Search email or name" value="${esc(q)}"></label>
    <div id="ulist"><p class="muted">Loading…</p></div>`;
  $('#limitForm').onsubmit = async (e) => {
    e.preventDefault();
    const n = Math.max(1, parseInt(e.target.n.value, 10) || 30);
    const { error } = await sb.from('site_settings').upsert({ key: 'limits', value: { free_tracks: n }, updated_at: new Date().toISOString() });
    if (error) return toast(errText(error), 'error');
    toast(`Free accounts can now upload ${n} tracks`, 'ok');
  };
  let timer; $('#q').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => list(e.target.value), 250); };
  const list = async (query) => {
    const { data, error } = await sb.rpc('admin_list_users', { p_search: query });
    if (error) { $('#ulist').innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
    $('#ulist').innerHTML = data.length ? `<table class="table"><thead><tr><th>Account</th><th>Tracks</th><th>Joined</th><th>Premium</th></tr></thead><tbody>
      ${data.map((u) => `<tr><td><b>${esc(u.username || '')}</b>${u.is_admin ? ' <span class="chip chip-sm">admin</span>' : ''}<br><span class="muted sm">${esc(u.email || '')}</span></td>
        <td>${u.tracks}${u.is_premium ? '' : ' / ' + limit}</td><td class="muted sm">${timeAgo(u.created_at)}</td>
        <td><label class="toggle"><input type="checkbox" data-prem="${u.id}" ${u.is_premium ? 'checked' : ''}><span class="toggle-ui"></span></label></td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">No accounts match.</p>';
    $('#ulist').querySelectorAll('[data-prem]').forEach((c) => (c.onchange = async () => {
      const { error: e2 } = await sb.rpc('admin_set_premium', { p_user: c.dataset.prem, p_value: c.checked });
      if (e2) { c.checked = !c.checked; return toast(errText(e2), 'error'); }
      toast(c.checked ? 'Premium switched on' : 'Premium switched off', 'ok');
    }));
  };
  list(q);
}

async function admins() {
  const { data, error } = await sb.rpc('admin_list_admins');
  if (error) { $('#pane').innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">who can open this room</p><h1>Admins</h1></div></div>
    <ul class="admin-list">${data.map((a) => `<li class="glass"><span class="avatar">${esc((a.email || '?')[0].toUpperCase())}</span>
      <div><b>${esc(a.username || a.email)}</b><span class="muted sm">${esc(a.email || '')}</span></div>
      <span class="chip chip-sm ${a.role === 'owner' ? 'chip-premium' : ''}">${a.role}</span>
      ${myRole === 'owner' && a.role !== 'owner' ? `<button class="icon-btn" data-rm="${a.user_id}" aria-label="Remove admin">${icon.trash}</button>` : ''}</li>`).join('')}</ul>
    <div class="admin-forms">
      <form class="glass stack" id="newAdmin"><h3>Create a new admin account</h3>
        <p class="muted sm">Makes a brand new account and gives it access to this room.</p>
        <label class="field"><span>Email</span><input name="email" type="email" required></label>
        <label class="field"><span>Password</span><input name="password" type="text" minlength="8" required placeholder="At least 8 characters"></label>
        <label class="field"><span>Name</span><input name="username" maxlength="32" placeholder="Optional"></label>
        <button class="btn-gradient"><span>Create admin</span></button></form>
      <form class="glass stack" id="grant"><h3>Make an existing user an admin</h3>
        <p class="muted sm">They already have a Tracklist account.</p>
        <label class="field"><span>Their email</span><input name="email" type="email" required></label>
        <button class="btn-ghost">Grant access</button></form>
    </div>`;
  $('#pane').querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDialog('Remove this admin?', 'Their account stays, they just lose access to the control room.', { okText: 'Remove', danger: true }))) return;
    const { error: e2 } = await sb.rpc('admin_remove_admin', { p_user: b.dataset.rm });
    if (e2) return toast(errText(e2), 'error'); admins();
  }));
  $('#grant').onsubmit = async (e) => {
    e.preventDefault();
    const { error: e2 } = await sb.rpc('admin_grant_admin', { p_email: e.target.email.value });
    if (e2) return toast(errText(e2), 'error'); toast('Admin added', 'ok'); admins();
  };
  $('#newAdmin').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target; const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const email = f.email.value.trim();
      const iso = isolatedClient();
      const { data: d, error: e1 } = await iso.auth.signUp({ email, password: f.password.value, options: { data: { username: f.username.value.trim() || email.split('@')[0] } } });
      if (e1) throw e1;
      if (d.user && Array.isArray(d.user.identities) && d.user.identities.length === 0) throw new Error('That email already has an account. Use "Make an existing user an admin".');
      const { error: e2 } = await sb.rpc('admin_grant_admin', { p_email: email });
      if (e2) throw e2;
      toast(d.session ? 'Admin account created' : 'Admin created. They need to confirm their email before signing in.', 'ok', 5000);
      admins();
    } catch (ex) { toast(errText(ex), 'error', 5000); } finally { btn.disabled = false; }
  };
}

// ── Welcome page editor with live preview ───────────────────
async function welcomeEditor() {
  const { data } = await sb.from('site_settings').select('value').eq('key', 'welcome').maybeSingle();
  welcome = mergeWelcome(data?.value);
  const W = welcome;
  const text = (k, label, area = false) => `<label class="field"><span>${label}</span>${area
    ? `<textarea data-k="${k}" rows="3">${esc(W[k])}</textarea>` : `<input data-k="${k}" value="${esc(W[k])}">`}</label>`;
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">before people sign up</p><h1>Welcome page</h1></div>
      <div class="view-actions"><button class="btn-ghost" id="reset">Reset to default</button><button class="btn-gradient" id="saveW"><span>Publish changes</span></button></div></div>
    <div class="editor">
      <form class="editor-form glass" id="wform">
        <h3>Layout</h3>
        <div class="seg" role="radiogroup">${[['split', 'Split'], ['center', 'Centered'], ['panel', 'Glass panel']].map(([v, l]) => `<label><input type="radio" name="layout" value="${v}" ${W.layout === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <p class="muted sm">Colours, fonts and images for the whole site are in the Theme and Images tabs.</p>
        <h3>3D scene</h3>
        <label class="toggle"><input type="checkbox" data-k="show3d" ${W.show3d ? 'checked' : ''}><span class="toggle-ui"></span><span>Show the 3D blobs</span></label>
        <label class="toggle"><input type="checkbox" data-k="rings" ${W.rings ? 'checked' : ''}><span class="toggle-ui"></span><span>Chrome springs</span></label>
        <label class="field"><span>Number of blobs: <b id="bc">${W.blobCount}</b></span><input type="range" min="0" max="10" data-k="blobCount" value="${W.blobCount}"></label>
        <label class="field"><span>Text on the 3D record label (empty = the big wordmark)</span><input data-k="labelText" maxlength="12" value="${esc(W.labelText || '')}"></label>
        <h3>Hero</h3>
        ${text('announcement', 'Announcement bar (leave empty to hide)')}
        ${text('tagline', 'Small italic line')}
        ${text('title', 'Big wordmark')}
        ${text('subtitle', 'Intro text', true)}
        <div class="two">${text('ctaPrimary', 'Main button')}${text('ctaSecondary', 'Second button')}</div>
        <h3>Sections</h3>
        ${text('showcaseTitle', '3D showcase title')}${text('showcaseText', '3D showcase text', true)}
        ${text('featuresTitle', 'Features title')}
        <div id="featList"></div>
        <button type="button" class="link-btn" id="addFeat">${icon.plus} Add a feature card</button>
        ${text('stepsTitle', 'How it works title')}
        <div id="stepList"></div>
        <h3>Pricing & footer</h3>
        <div class="two">${text('freeTitle', 'Free plan name')}${text('premiumTitle', 'Premium plan name')}</div>
        ${text('freeText', 'Free plan text ({limit} shows the track limit)')}${text('premiumText', 'Premium plan text')}${text('premiumNote', 'Premium note', true)}
        ${text('footerText', 'Footer text')}
      </form>
      <div class="preview glass"><div class="preview-bar"><span></span><span></span><span></span><em>Live preview</em></div>
        <iframe id="pv" src="index.html?preview=1" title="Welcome page preview"></iframe></div>
    </div>`;

  const iconChoices = ['folder', 'key', 'play', 'download', 'chat', 'history', 'sparkle', 'star', 'layers', 'piano', 'share', 'pin'];
  const lists = () => {
    $('#featList').innerHTML = W.features.map((f, i) => `<div class="repeat glass-inset">
        <div class="two"><label class="field"><span>Icon</span><select data-f="${i}" data-p="icon">${iconChoices.map((c) => `<option ${f.icon === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label class="field"><span>Title</span><input data-f="${i}" data-p="title" value="${esc(f.title)}"></label></div>
        <label class="field"><span>Text</span><textarea data-f="${i}" data-p="text" rows="2">${esc(f.text)}</textarea></label>
        <button type="button" class="link-btn danger" data-rmf="${i}">Remove</button></div>`).join('');
    $('#stepList').innerHTML = W.steps.map((s, i) => `<div class="repeat glass-inset"><span class="chip chip-sm">Step ${i + 1}</span>
        <label class="field"><span>Title</span><input data-s="${i}" data-p="title" value="${esc(s.title)}"></label>
        <label class="field"><span>Text</span><textarea data-s="${i}" data-p="text" rows="2">${esc(s.text)}</textarea></label></div>`).join('');
    $('#featList').querySelectorAll('[data-rmf]').forEach((b) => (b.onclick = () => { W.features.splice(Number(b.dataset.rmf), 1); lists(); push(); }));
  };
  lists();

  const pv = $('#pv');
  const push = () => pv.contentWindow?.postMessage({ type: 'tl-welcome', settings: W }, location.origin);
  window.onmessage = (e) => { if (e.origin === location.origin && e.data?.type === 'tl-welcome-ready') push(); };
  pv.addEventListener('load', () => setTimeout(push, 300));

  const form = $('#wform');
  const onEdit = (e) => {
    const el = e.target;
    if (el.name === 'layout') W.layout = el.value;
    else if (el.dataset.k) {
      const k = el.dataset.k;
      W[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
      if (k === 'blobCount') $('#bc').textContent = el.value;
    } else if (el.dataset.f) W.features[Number(el.dataset.f)][el.dataset.p] = el.value;
    else if (el.dataset.s) W.steps[Number(el.dataset.s)][el.dataset.p] = el.value;
    push();
  };
  form.addEventListener('input', onEdit); form.addEventListener('change', onEdit);
  $('#addFeat').onclick = () => { W.features.push({ icon: 'sparkle', title: 'New feature', text: 'Describe it here.' }); lists(); push(); };
  $('#saveW').onclick = async () => {
    const { error } = await sb.from('site_settings').upsert({ key: 'welcome', value: W, updated_at: new Date().toISOString() });
    if (error) return toast(errText(error), 'error');
    toast('Welcome page published', 'ok');
  };
  $('#reset').onclick = async () => {
    if (!(await confirmDialog('Reset the welcome page?', 'Everything goes back to the original text, colours and layout, and goes live straight away.', { okText: 'Reset' }))) return;
    await sb.from('site_settings').upsert({ key: 'welcome', value: {}, updated_at: new Date().toISOString() });
    toast('Reset to default', 'ok'); welcomeEditor();
  };
}

// ── Text tab ─────────────────────────────────────────────────
async function textsTab() {
  const C = await refreshContent();
  const entries = Object.entries(C.texts || {});
  const base = new URL('./', location.href).href;
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">every word on the site</p><h1>Text</h1></div></div>
    <div class="edit-launch glass">
      <div><h3>Click-to-edit</h3><p class="muted">Opens the page in edit mode. Click any text, button, menu item or message and type what it should say instead. It changes everywhere that text appears.</p></div>
      <div class="view-actions">
        <a class="btn-gradient" target="_blank" href="${base}index.html?tl-edit=1"><span>Edit welcome page</span></a>
        <a class="btn-ghost" target="_blank" href="${base}app.html?tl-edit=1">Edit library</a>
      </div>
      <p class="muted sm">For share pages, open any share link and add <code>?tl-edit=1</code> before the <code>#</code>, like <code>s.html?tl-edit=1#abc…</code>. Names of projects, tracks, comments and users belong to people, so they can't be changed this way.</p>
    </div>
    <h2 class="row-title">${icon.chat}Your changes (${entries.length})</h2>
    <form class="add-text glass" id="addText">
      <label class="field"><span>Original text (exactly as it shows)</span><input name="from" required placeholder="e.g. New project"></label>
      <label class="field"><span>Show instead</span><input name="to" required placeholder="e.g. New beat"></label>
      <button class="btn-gradient"><span>Add</span></button>
    </form>
    ${entries.length ? `<table class="table text-table"><thead><tr><th>Original</th><th>Shows as</th><th></th></tr></thead><tbody>
      ${entries.map(([k, v], i) => `<tr><td class="muted">${esc(k)}</td><td><input class="inline-input" data-i="${i}" value="${esc(v)}"></td>
        <td><button class="icon-btn" data-del="${i}" aria-label="Undo this change">${icon.trash}</button></td></tr>`).join('')}
    </tbody></table>
    <button class="link-btn danger" id="resetTexts">Undo all text changes</button>` : '<p class="muted pad">No text changed yet.</p>'}`;
  const save = async (texts, msg) => { try { await saveContent({ ...getContent(), texts }); toast(msg, 'ok'); textsTab(); } catch (e) { toast(errText(e), 'error'); } };
  $('#addText').onsubmit = (e) => {
    e.preventDefault();
    const from = e.target.from.value.replace(/\s+/g, ' ').trim(), to = e.target.to.value.trim();
    if (!from || !to) return;
    save({ ...(getContent().texts || {}), [from]: to }, 'Text changed');
  };
  $('#pane').querySelectorAll('[data-i]').forEach((inp) => inp.addEventListener('change', () => {
    const [k] = entries[Number(inp.dataset.i)]; const t = { ...(getContent().texts || {}) };
    if (inp.value.trim()) t[k] = inp.value.trim(); else delete t[k];
    save(t, 'Saved');
  }));
  $('#pane').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    const [k] = entries[Number(b.dataset.del)]; const t = { ...(getContent().texts || {}) }; delete t[k]; save(t, 'Back to the original');
  }));
  $('#resetTexts')?.addEventListener('click', async () => {
    if (await confirmDialog('Undo all text changes?', 'Every piece of text goes back to the original wording.', { okText: 'Undo all', danger: true })) save({}, 'All text reset');
  });
}

// ── Images tab ───────────────────────────────────────────────
const SLOTS = [
  ['logo', 'Logo', 'Replaces the spinning disc next to the name in every menu bar. Square works best.'],
  ['favicon', 'Browser tab icon', 'The little icon in the browser tab. Square PNG, 64 px or bigger.'],
  ['background', 'Site background', 'Optional picture behind every page. Leave empty for the colour gradient.'],
  ['defaultCover', 'Default cover', 'Used on projects and folders that have no picture of their own.'],
  ['recordLabel', '3D record label', 'Artwork printed on the spinning record on the welcome page.'],
  ['showcase1', 'Welcome shelf 1', 'Cover for the first example on the 3D shelf.'],
  ['showcase2', 'Welcome shelf 2', ''], ['showcase3', 'Welcome shelf 3', ''], ['showcase4', 'Welcome shelf 4', ''], ['showcase5', 'Welcome shelf 5', ''],
];
async function imagesTab() {
  const C = await refreshContent();
  const a = C.assets || {};
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">logo, icons and pictures</p><h1>Images & logo</h1></div></div>
    <div class="asset-grid">${SLOTS.map(([k, label, help]) => `
      <div class="asset glass">
        <div class="asset-preview ${a[k] ? '' : 'empty'}" style="${a[k] ? `background-image:url('${esc(a[k])}')` : ''}">${a[k] ? '' : icon.image}</div>
        <div class="asset-text"><b>${esc(label)}</b>${help ? `<span class="muted sm">${esc(help)}</span>` : ''}</div>
        <div class="asset-actions"><button class="btn-ghost sm" data-up="${k}">${icon.upload}${a[k] ? 'Replace' : 'Upload'}</button>
          ${a[k] ? `<button class="link-btn danger" data-rm="${k}">Remove</button>` : ''}</div>
      </div>`).join('')}</div>
    <input type="file" id="assetFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>`;
  let slot = null;
  const file = $('#assetFile');
  $('#pane').querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => { slot = b.dataset.up; file.value = ''; file.click(); }));
  file.onchange = async () => {
    const f = file.files[0]; if (!f || !slot) return;
    if (f.size > 5 * 1024 * 1024) return toast('Images can be up to 5 MB', 'error');
    toast('Uploading…');
    const ext = (f.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z]/g, '');
    const path = `${me.id}/site/${slot}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error } = await sb.storage.from('covers').upload(path, f, { contentType: f.type });
    if (error) return toast(errText(error), 'error');
    try { await saveContent({ ...getContent(), assets: { ...(getContent().assets || {}), [slot]: publicUrl('covers', path) } }); toast('Image updated', 'ok'); imagesTab(); }
    catch (e) { toast(errText(e), 'error'); }
  };
  $('#pane').querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
    const assets = { ...(getContent().assets || {}) }; delete assets[b.dataset.rm];
    try { await saveContent({ ...getContent(), assets }); toast('Removed', 'ok'); imagesTab(); } catch (e) { toast(errText(e), 'error'); }
  }));
}

// ── Theme tab ────────────────────────────────────────────────
const THEME_DEFAULTS = { colorB: '#FF2E7E', colorA: '#FF9A62', colorInk: '#18131C', bg1: '#F3F0F4', bg2: '#DEDAE2', fontDisplay: 'Unbounded', fontBody: 'Manrope' };
async function themeTab() {
  const C = await refreshContent();
  const T = { ...THEME_DEFAULTS, ...(C.theme || {}) };
  const sel = (k, list) => `<select data-t="${k}">${list.map((f) => `<option ${T[k] === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>`;
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">colours and fonts everywhere</p><h1>Theme</h1></div>
      <div class="view-actions"><button class="btn-ghost" id="resetTheme">Reset</button><button class="btn-gradient" id="saveTheme"><span>Publish theme</span></button></div></div>
    <div class="theme-grid">
      <form class="glass stack theme-form" id="themeForm">
        <h3>Colours</h3>
        <div class="colors">
          ${[['colorB', 'Main'], ['colorA', 'Accent'], ['colorInk', 'Text'], ['bg1', 'Background top'], ['bg2', 'Background bottom']].map(([k, l]) => `<label class="color"><input type="color" data-t="${k}" value="${esc(T[k])}"><span>${l}</span></label>`).join('')}
        </div>
        <h3>Fonts</h3>
        <label class="field"><span>Headings and big wordmark</span>${sel('fontDisplay', FONT_CHOICES.display)}</label>
        <label class="field"><span>Body text and buttons</span>${sel('fontBody', FONT_CHOICES.body)}</label>
      </form>
      <div class="theme-preview glass" id="themePreview">
        <p class="eyebrow-serif">preview</p>
        <h2 class="tp-head">TRACKLIST</h2>
        <p class="muted">Upload beats, stems and ideas, then share them with one link.</p>
        <div class="view-actions"><span class="btn-gradient"><span>Start free</span></span><span class="btn-ghost">Secondary</span><span class="chip">${icon.key}Password</span></div>
        <div class="meter"><i style="width:60%"></i></div>
      </div>
    </div>`;
  const form = $('#themeForm');
  const live = () => {
    form.querySelectorAll('[data-t]').forEach((el) => { T[el.dataset.t] = el.value; });
    const pv = $('#themePreview').style;
    pv.setProperty('--a', T.colorA); pv.setProperty('--b', T.colorB); pv.setProperty('--ink', T.colorInk);
    pv.setProperty('--f-display', `'${T.fontDisplay.replace(/\s*\(.*\)$/, '')}', sans-serif`); pv.setProperty('--f-body', `'${T.fontBody}', sans-serif`);
    pv.background = `linear-gradient(170deg, ${T.bg1}, ${T.bg2})`; pv.color = T.colorInk;
    [T.fontDisplay, T.fontBody].forEach((f) => {
      const fam = f.replace(/\s*\(.*\)$/, ''); const id = 'tl-font-' + fam.replace(/\W+/g, '-');
      if (!document.getElementById(id)) document.head.appendChild(Object.assign(document.createElement('link'), { id, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam)}:wght@400;600;700;800;900&display=swap` }));
    });
  };
  form.addEventListener('input', live); form.addEventListener('change', live); live();
  $('#saveTheme').onclick = async () => {
    const theme = {}; Object.keys(THEME_DEFAULTS).forEach((k) => { if (T[k] !== THEME_DEFAULTS[k]) theme[k] = T[k]; });
    try { await saveContent({ ...getContent(), theme }); toast('Theme published to the whole site', 'ok'); } catch (e) { toast(errText(e), 'error'); }
  };
  $('#resetTheme').onclick = async () => {
    if (!(await confirmDialog('Reset the theme?', 'Colours and fonts go back to the original pink, peach and chrome look.', { okText: 'Reset' }))) return;
    try { await saveContent({ ...getContent(), theme: {} }); toast('Theme reset', 'ok'); themeTab(); } catch (e) { toast(errText(e), 'error'); }
  };
}

setupBanner();
if (!isConfigured) loginView('Connect Supabase in assets/js/config.js first.');
else check();
