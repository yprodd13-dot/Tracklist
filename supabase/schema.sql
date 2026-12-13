-- =====================================================================
--  TRACKLIST · Supabase schema
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Safe to run again: it only creates what is missing / replaces functions.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
--  Helpers
-- ---------------------------------------------------------------------
create or replace function public.new_slug() returns text
language sql volatile set search_path = public, extensions as $$
  select translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/=', '-_');
$$;

-- ---------------------------------------------------------------------
--  Profiles (one per account)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text,
  username    text,
  is_premium  boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, username)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- accounts that existed before this script
insert into public.profiles (id, email, username)
select id, email, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
--  Admins
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users on delete cascade,
  role       text not null default 'admin' check (role in ('owner', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.is_owner_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and role = 'owner');
$$;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select
  using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
-- users may only change their username; premium is set by admins through RPC
revoke update on public.profiles from anon, authenticated;
grant update (username) on public.profiles to authenticated;

drop policy if exists "admins read" on public.admins;
create policy "admins read" on public.admins for select using (public.is_admin());

-- ---------------------------------------------------------------------
--  Items = projects and folders
-- ---------------------------------------------------------------------
create table if not exists public.items (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users on delete cascade,
  parent_id      uuid references public.items (id) on delete cascade,
  kind           text not null check (kind in ('project', 'folder')),
  name           text not null default 'Untitled' check (char_length(name) between 1 and 120),
  description    text not null default '',
  cover_url      text,
  visibility     text not null default 'private' check (visibility in ('private', 'public', 'password')),
  share_slug     text not null unique default public.new_slug(),
  allow_download boolean not null default false,
  expires_at     timestamptz,
  max_plays      int check (max_plays is null or max_plays > 0),
  play_count     int not null default 0,
  pinned         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists items_owner_idx  on public.items (owner_id);
create index if not exists items_parent_idx on public.items (parent_id);
alter table public.items enable row level security;

-- passwords live in their own table that nobody can read directly
create table if not exists public.item_secrets (
  item_id       uuid primary key references public.items (id) on delete cascade,
  password_hash text not null
);
alter table public.item_secrets enable row level security;

create or replace function public.items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.items;
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and coalesce(current_setting('tracklist.system', true), '') <> '1' then
    new.owner_id   := old.owner_id;     -- ownership never changes
    new.share_slug := old.share_slug;   -- only regenerate_slug() changes the link
    new.play_count := old.play_count;   -- only plays change this
  end if;
  if new.parent_id is not null then
    select * into p from public.items where id = new.parent_id;
    if not found or p.kind <> 'folder' or p.owner_id <> new.owner_id then
      raise exception 'Items can only go inside your own folders';
    end if;
    if tg_op = 'UPDATE' and exists (
      with recursive up as (
        select id, parent_id from public.items where id = new.parent_id
        union all
        select i.id, i.parent_id from public.items i join up on i.id = up.parent_id
      ) select 1 from up where id = new.id
    ) then
      raise exception 'A folder cannot go inside itself';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists items_guard on public.items;
create trigger items_guard before insert or update on public.items
  for each row execute function public.items_guard();

drop policy if exists "items owner" on public.items;
create policy "items owner" on public.items for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------------------------------------------------------------------
--  Tracks + versions
-- ---------------------------------------------------------------------
create table if not exists public.tracks (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references public.items (id) on delete cascade,
  owner_id        uuid not null default auth.uid() references auth.users on delete cascade,
  title           text not null check (char_length(title) between 1 and 160),
  position        int not null default 0,
  current_version int not null default 1,
  play_count      int not null default 0,
  created_at      timestamptz not null default now()
);
create index if not exists tracks_item_idx  on public.tracks (item_id);
create index if not exists tracks_owner_idx on public.tracks (owner_id);
alter table public.tracks enable row level security;

create or replace function public.tracks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare it public.items; premium boolean; n int;
begin
  select * into it from public.items where id = new.item_id;
  if not found or it.kind <> 'project' or it.owner_id <> new.owner_id then
    raise exception 'Tracks can only be added to your own projects';
  end if;
  if tg_op = 'INSERT' then
    select coalesce(is_premium, false) into premium from public.profiles where id = new.owner_id;
    select count(*) into n from public.tracks where owner_id = new.owner_id;
    if not coalesce(premium, false) and n >= 40 then
      raise exception 'FREE_LIMIT: free accounts can store up to 40 tracks';
    end if;
  elsif coalesce(current_setting('tracklist.system', true), '') <> '1' then
    new.owner_id   := old.owner_id;
    new.play_count := old.play_count;
  end if;
  return new;
end $$;

drop trigger if exists tracks_guard on public.tracks;
create trigger tracks_guard before insert or update on public.tracks
  for each row execute function public.tracks_guard();

drop policy if exists "tracks owner" on public.tracks;
create policy "tracks owner" on public.tracks for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create table if not exists public.track_versions (
  id           uuid primary key default gen_random_uuid(),
  track_id     uuid not null references public.tracks (id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users on delete cascade,
  version      int not null,
  storage_path text not null,
  file_name    text not null,
  mime         text not null,
  size_bytes   bigint not null default 0,
  created_at   timestamptz not null default now(),
  unique (track_id, version)
);
alter table public.track_versions enable row level security;

drop policy if exists "versions owner" on public.track_versions;
create policy "versions owner" on public.track_versions for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid()
              and exists (select 1 from public.tracks t where t.id = track_id and t.owner_id = auth.uid()));

-- ---------------------------------------------------------------------
--  Comments, saves, notifications, site settings
-- ---------------------------------------------------------------------
create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  track_id    uuid not null references public.tracks (id) on delete cascade,
  author_id   uuid references auth.users on delete set null,
  author_name text not null default 'Guest',
  at_seconds  numeric not null default 0,
  body        text not null check (char_length(body) between 1 and 1000),
  created_at  timestamptz not null default now()
);
alter table public.comments enable row level security;
drop policy if exists "comments owner read" on public.comments;
create policy "comments owner read" on public.comments for select
  using (exists (select 1 from public.tracks t where t.id = track_id and t.owner_id = auth.uid()));
drop policy if exists "comments delete" on public.comments;
create policy "comments delete" on public.comments for delete
  using (author_id = auth.uid()
         or exists (select 1 from public.tracks t where t.id = track_id and t.owner_id = auth.uid()));

create table if not exists public.library_saves (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  item_id    uuid not null references public.items (id) on delete cascade,
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.library_saves enable row level security;
drop policy if exists "saves own read" on public.library_saves;
create policy "saves own read" on public.library_saves for select using (user_id = auth.uid());
drop policy if exists "saves own update" on public.library_saves;
create policy "saves own update" on public.library_saves for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "saves own delete" on public.library_saves;
create policy "saves own delete" on public.library_saves for delete using (user_id = auth.uid());

create table if not exists public.notifications (
  id         bigserial primary key,
  user_id    uuid not null references auth.users on delete cascade,
  kind       text not null,
  message    text not null,
  item_id    uuid references public.items (id) on delete cascade,
  read       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "notifications own" on public.notifications;
create policy "notifications own" on public.notifications for select using (user_id = auth.uid());
drop policy if exists "notifications own update" on public.notifications;
create policy "notifications own update" on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "notifications own delete" on public.notifications;
create policy "notifications own delete" on public.notifications for delete using (user_id = auth.uid());

create table if not exists public.site_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
drop policy if exists "settings read" on public.site_settings;
create policy "settings read" on public.site_settings for select using (true);
drop policy if exists "settings admin write" on public.site_settings;
create policy "settings admin write" on public.site_settings for all
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
--  Sharing logic (internal helpers: not callable from the browser)
-- ---------------------------------------------------------------------
create or replace function public._share_access(p_item public.items, p_password text)
returns text language plpgsql stable security definer set search_path = public, extensions as $$
declare h text;
begin
  if auth.uid() is not null and p_item.owner_id = auth.uid() then return 'ok'; end if;
  if p_item.visibility = 'private' then return 'not_found'; end if;
  if (p_item.expires_at is not null and p_item.expires_at < now())
     or (p_item.max_plays is not null and p_item.play_count >= p_item.max_plays) then
    return 'expired';
  end if;
  if p_item.visibility = 'password' then
    if auth.uid() is not null and exists (
      select 1 from public.library_saves where user_id = auth.uid() and item_id = p_item.id) then
      return 'ok';
    end if;
    select password_hash into h from public.item_secrets where item_id = p_item.id;
    if h is null or p_password is null or extensions.crypt(p_password, h) <> h then
      return 'password';
    end if;
  end if;
  return 'ok';
end $$;

create or replace function public._item_tree(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare it public.items; res jsonb;
begin
  select * into it from public.items where id = p_id;
  if not found then return null; end if;
  res := jsonb_build_object(
    'id', it.id, 'kind', it.kind, 'name', it.name, 'description', it.description,
    'cover_url', it.cover_url, 'play_count', it.play_count, 'created_at', it.created_at);
  if it.kind = 'project' then
    res := res || jsonb_build_object('tracks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'position', t.position, 'play_count', t.play_count,
        'version', t.current_version,
        'path', v.storage_path, 'file_name', v.file_name, 'mime', v.mime, 'size', v.size_bytes,
        'comments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'author_name', c.author_name, 'at_seconds', c.at_seconds,
            'body', c.body, 'created_at', c.created_at) order by c.at_seconds)
          from public.comments c where c.track_id = t.id), '[]'::jsonb)
      ) order by t.position, t.created_at)
      from public.tracks t
      join public.track_versions v on v.track_id = t.id and v.version = t.current_version
      where t.item_id = it.id), '[]'::jsonb));
  else
    res := res || jsonb_build_object('children', coalesce((
      select jsonb_agg(public._item_tree(c.id) order by c.kind, c.name)
      from public.items c where c.parent_id = it.id), '[]'::jsonb));
  end if;
  return res;
end $$;

create or replace function public._track_in_share(p_track uuid, p_root uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive up as (
    select i.id, i.parent_id from public.items i
      join public.tracks t on t.item_id = i.id where t.id = p_track
    union all
    select i.id, i.parent_id from public.items i join up on i.id = up.parent_id
  ) select exists (select 1 from up where id = p_root);
$$;

revoke all on function public._share_access(public.items, text) from public, anon, authenticated;
revoke all on function public._item_tree(uuid) from public, anon, authenticated;
revoke all on function public._track_in_share(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  Sharing RPCs (called from the site)
-- ---------------------------------------------------------------------
create or replace function public.get_share(p_slug text, p_password text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare it public.items; st text; uname text;
begin
  select * into it from public.items where share_slug = p_slug;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  st := public._share_access(it, p_password);
  select username into uname from public.profiles where id = it.owner_id;
  if st = 'password' then
    return jsonb_build_object('status', 'password', 'name', it.name, 'kind', it.kind, 'owner', uname);
  elsif st <> 'ok' then
    return jsonb_build_object('status', st);
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'is_owner', auth.uid() is not null and it.owner_id = auth.uid(),
    'saved', auth.uid() is not null and exists (
       select 1 from public.library_saves where user_id = auth.uid() and item_id = it.id),
    'owner', uname,
    'allow_download', it.allow_download,
    'visibility', it.visibility,
    'expires_at', it.expires_at,
    'tree', public._item_tree(it.id));
end $$;

create or replace function public.save_share(p_slug text, p_password text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare it public.items; uname text;
begin
  if auth.uid() is null then raise exception 'Sign in to save to your library'; end if;
  select * into it from public.items where share_slug = p_slug;
  if not found or public._share_access(it, p_password) <> 'ok' then
    raise exception 'You do not have access to this link';
  end if;
  if it.owner_id = auth.uid() then raise exception 'This is already yours'; end if;
  insert into public.library_saves (user_id, item_id) values (auth.uid(), it.id)
    on conflict do nothing;
  if found then
    select username into uname from public.profiles where id = auth.uid();
    insert into public.notifications (user_id, kind, message, item_id)
    values (it.owner_id, 'save', coalesce(uname, 'Someone') || ' saved "' || it.name || '" to their library', it.id);
  end if;
  return it.id;
end $$;

create or replace function public.list_saved()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', i.id, 'kind', i.kind, 'name', i.name, 'cover_url', i.cover_url,
    'share_slug', i.share_slug, 'pinned', s.pinned, 'saved_at', s.created_at,
    'owner', p.username,
    'available', i.visibility <> 'private'
                 and (i.expires_at is null or i.expires_at > now())
                 and (i.max_plays is null or i.play_count < i.max_plays)
  ) order by s.created_at desc), '[]'::jsonb)
  from public.library_saves s
  join public.items i on i.id = s.item_id
  left join public.profiles p on p.id = i.owner_id
  where s.user_id = auth.uid();
$$;

create or replace function public.register_play(p_slug text, p_track uuid, p_password text default null)
returns void language plpgsql security definer set search_path = public as $$
declare it public.items; t public.tracks;
begin
  select * into it from public.items where share_slug = p_slug;
  if not found or public._share_access(it, p_password) <> 'ok' then return; end if;
  if not public._track_in_share(p_track, it.id) then return; end if;
  if auth.uid() is not null and it.owner_id = auth.uid() then return; end if;
  perform set_config('tracklist.system', '1', true);
  update public.tracks set play_count = play_count + 1 where id = p_track returning * into t;
  update public.items set play_count = play_count + 1 where id = it.id;
  if t.item_id <> it.id then
    update public.items set play_count = play_count + 1 where id = t.item_id;
  end if;
  if not exists (select 1 from public.notifications
                 where user_id = it.owner_id and kind = 'play' and item_id = it.id
                   and created_at > now() - interval '30 minutes') then
    insert into public.notifications (user_id, kind, message, item_id)
    values (it.owner_id, 'play', 'Someone is listening to "' || t.title || '" in "' || it.name || '"', it.id);
  end if;
  perform set_config('tracklist.system', '0', true);
end $$;

create or replace function public.add_comment(p_slug text, p_track uuid, p_at numeric, p_body text,
                                              p_name text default null, p_password text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare it public.items; uname text; cid uuid; ttl text;
begin
  select * into it from public.items where share_slug = p_slug;
  if not found or public._share_access(it, p_password) <> 'ok' then
    raise exception 'You do not have access to this link';
  end if;
  if not public._track_in_share(p_track, it.id) then raise exception 'Track not found'; end if;
  if auth.uid() is not null then select username into uname from public.profiles where id = auth.uid(); end if;
  insert into public.comments (track_id, author_id, author_name, at_seconds, body)
  values (p_track, auth.uid(),
          left(coalesce(uname, nullif(trim(p_name), ''), 'Guest'), 40),
          greatest(coalesce(p_at, 0), 0), left(trim(p_body), 1000))
  returning id into cid;
  if auth.uid() is null or auth.uid() <> it.owner_id then
    select title into ttl from public.tracks where id = p_track;
    insert into public.notifications (user_id, kind, message, item_id)
    values (it.owner_id, 'comment',
            left(coalesce(uname, nullif(trim(p_name), ''), 'Guest'), 40) || ' commented on "' || ttl || '": ' || left(trim(p_body), 80),
            it.id);
  end if;
  return cid;
end $$;

-- owner-side tools
create or replace function public.set_item_password(p_item uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from public.items where id = p_item and owner_id = auth.uid()) then
    raise exception 'Not your item';
  end if;
  if p_password is null or length(p_password) = 0 then
    delete from public.item_secrets where item_id = p_item;
  else
    if length(p_password) < 4 then raise exception 'Password must be at least 4 characters'; end if;
    insert into public.item_secrets (item_id, password_hash)
    values (p_item, extensions.crypt(p_password, extensions.gen_salt('bf')))
    on conflict (item_id) do update set password_hash = excluded.password_hash;
  end if;
end $$;

create or replace function public.item_has_password(p_item uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.item_secrets s join public.items i on i.id = s.item_id
                 where s.item_id = p_item and i.owner_id = auth.uid());
$$;

create or replace function public.regenerate_slug(p_item uuid)
returns text language plpgsql security definer set search_path = public as $$
declare s text := public.new_slug();
begin
  if not exists (select 1 from public.items where id = p_item and owner_id = auth.uid()) then
    raise exception 'Not your item';
  end if;
  perform set_config('tracklist.system', '1', true);
  update public.items set share_slug = s where id = p_item;
  perform set_config('tracklist.system', '0', true);
  return s;
end $$;

create or replace function public.my_usage()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tracks', (select count(*) from public.tracks where owner_id = auth.uid()),
    'bytes',  (select coalesce(sum(size_bytes), 0) from public.track_versions where owner_id = auth.uid()),
    'premium', coalesce((select is_premium from public.profiles where id = auth.uid()), false),
    'limit', 40);
$$;

-- ---------------------------------------------------------------------
--  Admin RPCs
-- ---------------------------------------------------------------------
create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'users',    (select count(*) from public.profiles),
    'premium',  (select count(*) from public.profiles where is_premium),
    'projects', (select count(*) from public.items where kind = 'project'),
    'folders',  (select count(*) from public.items where kind = 'folder'),
    'tracks',   (select count(*) from public.tracks),
    'bytes',    (select coalesce(sum(size_bytes), 0) from public.track_versions),
    'plays',    (select coalesce(sum(play_count), 0) from public.tracks),
    'saves',    (select count(*) from public.library_saves),
    'public_links', (select count(*) from public.items where visibility <> 'private'),
    'new_users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'));
end $$;

create or replace function public.admin_list_users(p_search text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(u order by u->>'created_at' desc) from (
    select jsonb_build_object(
      'id', p.id, 'email', p.email, 'username', p.username, 'is_premium', p.is_premium,
      'created_at', p.created_at,
      'tracks', (select count(*) from public.tracks t where t.owner_id = p.id),
      'is_admin', exists (select 1 from public.admins a where a.user_id = p.id)) as u
    from public.profiles p
    where coalesce(p_search, '') = ''
       or p.email ilike '%' || p_search || '%' or p.username ilike '%' || p_search || '%'
    order by p.created_at desc limit 200) x), '[]'::jsonb);
end $$;

create or replace function public.admin_set_premium(p_user uuid, p_value boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  update public.profiles set is_premium = p_value where id = p_user;
  insert into public.notifications (user_id, kind, message)
  values (p_user, 'premium', case when p_value then 'You now have Tracklist Premium: unlimited tracks.'
                                  else 'Your Premium has ended. Free accounts keep up to 40 tracks.' end);
end $$;

create or replace function public.admin_list_admins()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', a.user_id, 'role', a.role, 'email', p.email, 'username', p.username, 'created_at', a.created_at)
      order by a.role desc, a.created_at)
    from public.admins a left join public.profiles p on p.id = a.user_id), '[]'::jsonb);
end $$;

create or replace function public.admin_grant_admin(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select id into uid from public.profiles where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No account with that email yet'; end if;
  insert into public.admins (user_id, role) values (uid, 'admin') on conflict do nothing;
end $$;

create or replace function public.admin_remove_admin(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner_admin() then raise exception 'Only the owner can remove admins'; end if;
  delete from public.admins where user_id = p_user and role <> 'owner';
end $$;

grant execute on function
  public.get_share(text, text), public.save_share(text, text), public.list_saved(),
  public.register_play(text, uuid, text), public.add_comment(text, uuid, numeric, text, text, text),
  public.set_item_password(uuid, text), public.item_has_password(uuid), public.regenerate_slug(uuid),
  public.my_usage(), public.is_admin(),
  public.admin_stats(), public.admin_list_users(text), public.admin_set_premium(uuid, boolean),
  public.admin_list_admins(), public.admin_grant_admin(text), public.admin_remove_admin(uuid)
to anon, authenticated;

-- ---------------------------------------------------------------------
--  Storage buckets (audio = mp3 / wav / midi only, covers = images)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audio', 'audio', true, 52428800,
        array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/wave','audio/vnd.wave',
              'audio/midi','audio/x-midi','audio/mid'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "tracklist own insert" on storage.objects;
create policy "tracklist own insert" on storage.objects for insert to authenticated
  with check (bucket_id in ('audio', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "tracklist own select" on storage.objects;
create policy "tracklist own select" on storage.objects for select to authenticated
  using (bucket_id in ('audio', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "tracklist own update" on storage.objects;
create policy "tracklist own update" on storage.objects for update to authenticated
  using (bucket_id in ('audio', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "tracklist own delete" on storage.objects;
create policy "tracklist own delete" on storage.objects for delete to authenticated
  using (bucket_id in ('audio', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
--  Default welcome page (edit it later from the admin panel)
-- ---------------------------------------------------------------------
insert into public.site_settings (key, value) values ('welcome', '{}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
--  Update 2: adjustable free limit (30) + site content storage
-- ---------------------------------------------------------------------

insert into public.site_settings (key, value) values ('limits', '{"free_tracks": 30}'::jsonb)
on conflict (key) do nothing;
insert into public.site_settings (key, value) values ('content', '{}'::jsonb)
on conflict (key) do nothing;

create or replace function public.free_track_limit() returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, coalesce((select (value->>'free_tracks')::int from public.site_settings where key = 'limits'), 30));
$$;

create or replace function public.tracks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare it public.items; premium boolean; n int; lim int;
begin
  select * into it from public.items where id = new.item_id;
  if not found or it.kind <> 'project' or it.owner_id <> new.owner_id then
    raise exception 'Tracks can only be added to your own projects';
  end if;
  if tg_op = 'INSERT' then
    select coalesce(is_premium, false) into premium from public.profiles where id = new.owner_id;
    select count(*) into n from public.tracks where owner_id = new.owner_id;
    lim := public.free_track_limit();
    if not coalesce(premium, false) and n >= lim then
      raise exception 'FREE_LIMIT: free accounts can store up to % tracks', lim;
    end if;
  elsif coalesce(current_setting('tracklist.system', true), '') <> '1' then
    new.owner_id   := old.owner_id;
    new.play_count := old.play_count;
  end if;
  return new;
end $$;

create or replace function public.my_usage()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tracks', (select count(*) from public.tracks where owner_id = auth.uid()),
    'bytes',  (select coalesce(sum(size_bytes), 0) from public.track_versions where owner_id = auth.uid()),
    'premium', coalesce((select is_premium from public.profiles where id = auth.uid()), false),
    'limit', public.free_track_limit());
$$;

create or replace function public.admin_set_premium(p_user uuid, p_value boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  update public.profiles set is_premium = p_value where id = p_user;
  insert into public.notifications (user_id, kind, message)
  values (p_user, 'premium', case when p_value then 'You now have Tracklist Premium: unlimited tracks.'
                                  else 'Your Premium has ended. Free accounts keep up to ' || public.free_track_limit() || ' tracks.' end);
end $$;

grant execute on function public.free_track_limit(), public.my_usage() to anon, authenticated;
