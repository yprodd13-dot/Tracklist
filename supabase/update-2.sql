-- =====================================================================
--  TRACKLIST · update 2
--  Free limit becomes 30 tracks (change it any time in the control room)
--  and the site gets a place to store your text / image / theme changes.
--  Paste into Supabase → SQL Editor → New query → Run. Safe to run again.
-- =====================================================================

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
