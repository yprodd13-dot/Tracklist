# TRACKLIST

The home for your unreleased music. Upload .mp3, .wav and .midi files, organise them into projects and folders, and share private, public or password-protected links.

The site runs on **GitHub Pages**. Accounts, the database and track storage run on **Supabase** (free plan).

---

## Setup (about 15 minutes, one time only)

### 1. Create the Supabase project
1. Go to <https://supabase.com>, sign in, and click **New project**. Name it `tracklist`, pick a region close to you (for example London), set a database password and save it somewhere.
2. When it's ready, open **SQL Editor → New query**, paste everything from `supabase/schema.sql`, and click **Run**. You should see "Success". This creates the tables, the security rules and the two storage buckets (`audio` and `covers`).
3. Go to **Project Settings → API**. Copy the **Project URL** and the **anon public** key.

### 2. Connect the site
Open `assets/js/config.js` and paste in those two values:
```js
export const SUPABASE_URL = 'https://abcdefgh.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
```
The anon key is meant to be public. **Never** paste the `service_role` key anywhere in this repo.

### 3. Put it on GitHub Pages
1. Create a new repo on GitHub, for example `TRACKLIST`.
2. Upload **everything in this folder** to the repo, keeping the folders as they are. Include the `.nojekyll` file.
3. In the repo, go to **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.
4. After a minute the site is live at `https://YOUR-USERNAME.github.io/TRACKLIST/`.

### 4. Tell Supabase your site address
In Supabase, go to **Authentication → URL Configuration**:
- **Site URL:** `https://YOUR-USERNAME.github.io/TRACKLIST/`
- **Redirect URLs:** add `https://YOUR-USERNAME.github.io/TRACKLIST/**`

Do this again if you buy a domain later.

Optional: under **Authentication → Providers → Email**, you can turn off **Confirm email** so new accounts work straight away. If you leave it on, people click a link in their inbox first.

### 5. Make yourself the owner admin
1. Open your site and **sign up** with your own email.
2. In Supabase **SQL Editor**, run this with your email:
```sql
insert into public.admins (user_id, role)
select id, 'owner' from auth.users where email = 'YOUR@EMAIL.COM';
```
3. Open `https://YOUR-USERNAME.github.io/TRACKLIST/control-room.html` and sign in. That's your private admin panel.

From the control room you can:
- see stats for users, tracks, storage and plays
- change any text on the site (click-to-edit), upload your logo, tab icon and images, and set colours and fonts for the whole site
- switch **Premium** on or off for any account
- **create new admin accounts**, or make existing users admins (only the owner can remove admins)
- **edit the welcome page** with a live preview: text, colours, layout (Centered / Glass panel / Split), the 3D blobs and chrome springs, feature cards, steps and pricing

The control room is protected by your admin login. It isn't linked anywhere on the site, and the database checks admin rights on every action.

---

## How it works

| Feature | Details |
|---|---|
| Projects and folders | Create them with the **+** button. Folders hold projects and other folders. Move things by dragging onto a folder or a breadcrumb, or with **Move to…**. |
| Pins | Pin your own projects and folders, and anything saved from other people. |
| Privacy per item | Every project and folder has its own **Private / Public / Password** setting, download switch, link expiry (date or number of plays) and picture. |
| Links | Every item gets its own random 22-character link when it's created, like `s.html#Xk2...`. **Make a new link** kills the old one and moves the audio files to new secret addresses. |
| Folder links | Sharing a folder shares everything inside it. |
| Save to library | Anyone signed in who opens a link can save it. Saved items show up in your Library and under **Saved**. They keep access even if a password changes, until the owner makes the item private. |
| Files | Only .mp3, .wav and .midi, up to 50 MB each. The storage bucket rejects anything else too. |
| Player | Waveform player for mp3/wav, and a piano roll with built-in synth playback for MIDI. Comments show as pins on the waveform. |
| Versions | Replace a track's audio. Older versions stay in the history and can be played or restored. |
| Free limit | 30 tracks per free account by default (change it in the control room under Users & Premium), enforced by the database. Premium (switched on by an admin) is unlimited. |
| Activity | Notifications when someone saves your item, comments, or starts listening (at most one listening alert per item every 30 minutes). |

### Honest limits
- Audio files live in a public bucket under long random addresses that are only handed out after the privacy and password checks pass. Anyone who already copied a file address could keep it, which is why **Make a new link** and switching to **Private** move the files to new addresses.
- "Listen only" hides the download buttons, but streamed audio can always be recorded by a determined listener. That's true of every streaming site.
- Supabase's free plan includes 1 GB of file storage and 50 MB per file. Check **Storage** in the control room.

### Files
```
index.html          welcome page (edited from the control room)
app.html            the library (projects, folders, player)
s.html              share pages (#link)
control-room.html   private admin panel
reset.html          password reset
assets/js/config.js Supabase settings  ← edit this
supabase/schema.sql database setup     ← run this once
```
