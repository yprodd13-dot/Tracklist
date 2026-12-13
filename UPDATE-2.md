# Tracklist update 2

## What's new
- **Change any text on the site.** Control room → **Text** → *Edit welcome page* or *Edit library*. Click any text and type what it should say instead.
- **Images & logo.** Upload your own logo, browser tab icon, site background, default cover, 3D record label art and the 5 welcome shelf covers.
- **Theme.** Colours (main, accent, text, background) and fonts for the whole site, with a live preview.
- **Free limit is now 30 tracks.** Change it any time: Control room → **Users & Premium** → *Free plan limit*. Premium stays unlimited.

## How to install (2 steps)
1. **Supabase:** SQL Editor → New query → paste everything from `supabase/update-2.sql` → **Run**.
2. **GitHub:** open your Tracklist repo → **Add file → Upload files** → drag in everything from this update, **keeping the folders** (`assets/...`, `supabase/...`) → **Commit changes**. When GitHub asks, let it replace the old files.

This update does **not** include `assets/js/config.js`, so your Supabase key is untouched.
