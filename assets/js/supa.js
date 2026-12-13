import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const isConfigured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.startsWith('YOUR-');

export const sb = createClient(
  isConfigured ? SUPABASE_URL : 'https://example.supabase.co',
  isConfigured ? SUPABASE_ANON_KEY : 'public-anon-key',
  { auth: { persistSession: true, autoRefreshToken: true } }
);

// A throwaway client for creating other accounts (admin panel) without
// signing the current admin out.
export function isolatedClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: 'tl-isolated' },
  });
}

export function publicUrl(bucket, path) {
  if (!path) return '';
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function currentUser() {
  const { data } = await sb.auth.getSession();
  return data.session?.user ?? null;
}

export function errText(e) {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e || 'Something went wrong');
  if (m.includes('FREE_LIMIT')) return `Free accounts can store up to ${(m.match(/up to (\d+)/) || [])[1] || 30} tracks. Premium removes the limit.`;
  if (m.includes('Invalid login')) return 'Wrong email or password.';
  if (m.includes('mime type') || m.includes('invalid_mime')) return 'Only .mp3, .wav and .midi files are allowed.';
  if (m.includes('exceeded the maximum allowed size') || m.includes('Payload too large')) return 'That file is too big (50 MB max).';
  return m.replace(/^.*?:\s(?=[A-Z])/, '');
}

export function setupBanner() {
  if (isConfigured) return;
  const b = document.createElement('div');
  b.className = 'setup-banner';
  b.innerHTML = 'Tracklist isn’t connected yet. Add your Supabase URL and key in <code>assets/js/config.js</code> (see README).';
  document.body.prepend(b);
}
