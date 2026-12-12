import { sb, errText, isConfigured } from './supa.js';
import { modal, toast } from './ui.js';

export function openAuth(mode = 'signup', next = 'app.html') {
  const m = modal({
    title: mode === 'signup' ? 'Create your Tracklist' : 'Welcome back',
    body: `
      <div class="seg auth-seg" role="tablist">
        <button role="tab" data-mode="signup">Sign up</button>
        <button role="tab" data-mode="signin">Sign in</button>
      </div>
      <form class="stack auth-form" novalidate>
        <label class="field" data-only="signup"><span>Producer name</span>
          <input name="username" autocomplete="nickname" maxlength="32" placeholder="e.g. sul0557"></label>
        <label class="field"><span>Email</span>
          <input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>Password</span>
          <input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
        <p class="form-error" role="alert"></p>
        <button class="btn-gradient btn-block" type="submit"><span>Continue</span></button>
        <button class="link-btn" type="button" data-only="signin" data-forgot>Forgot password?</button>
      </form>`,
  });
  const form = m.body.querySelector('form');
  const err = form.querySelector('.form-error');
  const setMode = (md) => {
    mode = md;
    m.root.querySelector('.modal-head h3').textContent = md === 'signup' ? 'Create your Tracklist' : 'Welcome back';
    m.body.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === md)));
    m.body.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== md; });
    form.password.autocomplete = md === 'signup' ? 'new-password' : 'current-password';
    err.textContent = '';
  };
  m.body.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  setMode(mode);

  form.querySelector('[data-forgot]').onclick = async () => {
    if (!form.email.value) { err.textContent = 'Type your email first.'; return; }
    const { error } = await sb.auth.resetPasswordForEmail(form.email.value, { redirectTo: new URL('reset.html', location.href).href });
    if (error) err.textContent = errText(error); else toast('Check your inbox for a reset link', 'ok');
  };

  form.onsubmit = async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!isConfigured) { err.textContent = 'This site is not connected to Supabase yet.'; return; }
    const email = form.email.value.trim(), password = form.password.value;
    if (!email || password.length < 6) { err.textContent = 'Enter your email and a password of at least 6 characters.'; return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      if (mode === 'signup') {
        const username = form.username.value.trim() || email.split('@')[0];
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo: new URL(next, location.href).href } });
        if (error) throw error;
        if (!data.session) {
          m.body.innerHTML = `<div class="stack center"><div class="big-emoji-free">${'✉'}</div>
            <h4>Check your email</h4><p class="muted">We sent a confirmation link to <b></b>. Open it to finish creating your account.</p></div>`;
          m.body.querySelector('b').textContent = email;
          return;
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      location.href = next;
    } catch (ex) {
      err.textContent = errText(ex);
    } finally { btn.disabled = false; }
  };
  return m;
}
