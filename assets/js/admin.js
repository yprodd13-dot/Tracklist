import { sb, isolatedClient, errText, isConfigured, setupBanner } from './supa.js';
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
  ({ overview, users, admins, welcome: welcomeEditor })[tab]();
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
  $('#pane').innerHTML = `<div class="view-head"><div><p class="eyebrow-serif">accounts</p><h1>Users & Premium</h1></div></div>
    <label class="search glass-inset wide">${icon.search}<input id="q" type="search" placeholder="Search email or name" value="${esc(q)}"></label>
    <div id="ulist"><p class="muted">Loading…</p></div>`;
  let timer; $('#q').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => list(e.target.value), 250); };
  const list = async (query) => {
    const { data, error } = await sb.rpc('admin_list_users', { p_search: query });
    if (error) { $('#ulist').innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
    $('#ulist').innerHTML = data.length ? `<table class="table"><thead><tr><th>Account</th><th>Tracks</th><th>Joined</th><th>Premium</th></tr></thead><tbody>
      ${data.map((u) => `<tr><td><b>${esc(u.username || '')}</b>${u.is_admin ? ' <span class="chip chip-sm">admin</span>' : ''}<br><span class="muted sm">${esc(u.email || '')}</span></td>
        <td>${u.tracks}${u.is_premium ? '' : ' / 40'}</td><td class="muted sm">${timeAgo(u.created_at)}</td>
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
        <h3>Colours</h3>
        <div class="colors">
          <label class="color"><input type="color" data-k="colorA" value="${esc(W.colorA)}"><span>Accent</span></label>
          <label class="color"><input type="color" data-k="colorB" value="${esc(W.colorB)}"><span>Main</span></label>
          <label class="color"><input type="color" data-k="colorInk" value="${esc(W.colorInk)}"><span>Text</span></label>
        </div>
        <h3>3D scene</h3>
        <label class="toggle"><input type="checkbox" data-k="show3d" ${W.show3d ? 'checked' : ''}><span class="toggle-ui"></span><span>Show the 3D blobs</span></label>
        <label class="toggle"><input type="checkbox" data-k="rings" ${W.rings ? 'checked' : ''}><span class="toggle-ui"></span><span>Chrome springs</span></label>
        <label class="field"><span>Number of blobs: <b id="bc">${W.blobCount}</b></span><input type="range" min="0" max="10" data-k="blobCount" value="${W.blobCount}"></label>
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
        ${text('freeText', 'Free plan text')}${text('premiumText', 'Premium plan text')}${text('premiumNote', 'Premium note', true)}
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

setupBanner();
if (!isConfigured) loginView('Connect Supabase in assets/js/config.js first.');
else check();
