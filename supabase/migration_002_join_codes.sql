-- =========================================================
-- Migration 002: join codes, game owners and private games
--
-- Run this ONCE in Supabase -> SQL Editor on a database that
-- already has the old schema. (A brand new database only needs
-- schema.sql, which already contains all of this.)
--
-- After this:
--  * Anyone logged in can create a game (via create_game()).
--  * Every game gets a code, e.g. "K7MX4Q". You join with the code.
--  * You only see games you are a member of (admins see everything).
--  * The creator manages their own game and can remove players.
-- =========================================================

begin;

-- ---------------------------------------------------------
-- 1. Code generator
-- 32 characters without look-alikes (no 0/O, no 1/I).
-- 32 divides 256 evenly, so "byte % 32" gives every character
-- the same chance. The bytes come from gen_random_uuid(), which
-- is cryptographically random (bytes 0-5 are fully random).
-- ---------------------------------------------------------
create or replace function public.generate_join_code()
returns text
language plpgsql
volatile
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  random_bytes bytea := uuid_send(gen_random_uuid());
  code text := '';
  i int;
begin
  for i in 0..5 loop
    code := code || substr(alphabet, 1 + (get_byte(random_bytes, i) % 32), 1);
  end loop;
  return code;
end;
$$;


-- ---------------------------------------------------------
-- 2. New columns on games
-- ---------------------------------------------------------
alter table public.games
  add column join_code text default public.generate_join_code(),
  add column created_by uuid references public.profiles (id) on delete set null;

-- Give all existing games a code
update public.games set join_code = public.generate_join_code() where join_code is null;

alter table public.games alter column join_code set not null;
alter table public.games add constraint games_join_code_key unique (join_code);


-- ---------------------------------------------------------
-- 3. Members table
-- removed_at is set when the owner removes a player. The row is
-- kept so the player can't just join again with the same code.
-- ---------------------------------------------------------
create table public.game_members (
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (game_id, user_id)
);

create index game_members_user_id_idx on public.game_members (user_id);

-- Existing players keep access to the games they have played in
insert into public.game_members (game_id, user_id, joined_at)
select game_id, user_id, min(created_at)
from public.completions
group by game_id, user_id
on conflict do nothing;


-- ---------------------------------------------------------
-- 4. Helper functions
-- ---------------------------------------------------------
create or replace function public.is_game_member(target_game uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.game_members
    where game_id = target_game
      and user_id = auth.uid()
      and removed_at is null
  );
$$;

create or replace function public.is_game_owner(target_game uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.games
    where id = target_game
      and created_by = auth.uid()
  );
$$;


-- ---------------------------------------------------------
-- 5. RPC functions (called from the app with supabase.rpc)
-- ---------------------------------------------------------

-- Create a game. The code is made by the database, never by the app.
create or replace function public.create_game(game_name text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_name text := trim(game_name);
  new_game public.games;
  attempt int := 0;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;
  if clean_name is null or clean_name = '' then
    raise exception 'name_required';
  end if;
  if length(clean_name) > 80 then
    raise exception 'name_too_long';
  end if;

  -- Try again if the random code happens to be taken already
  loop
    begin
      insert into public.games (name, status, created_by)
      values (clean_name, 'active', auth.uid())
      returning * into new_game;
      exit;
    exception when unique_violation then
      attempt := attempt + 1;
      if attempt >= 10 then
        raise;
      end if;
    end;
  end loop;

  -- The creator is a member of their own game
  insert into public.game_members (game_id, user_id)
  values (new_game.id, auth.uid());

  return json_build_object('id', new_game.id, 'join_code', new_game.join_code);
end;
$$;

-- Join a game with its code. Returns the game id.
-- Has to be a function: you can't read a game before you are a member.
create or replace function public.join_game(wanted_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_code text := upper(regexp_replace(coalesce(wanted_code, ''), '[^A-Za-z0-9]', '', 'g'));
  target_game uuid;
  member_row public.game_members;
begin
  if auth.uid() is null then
    raise exception 'not_logged_in';
  end if;

  select id into target_game from public.games where join_code = clean_code;

  if target_game is null then
    raise exception 'invalid_code';
  end if;

  select * into member_row
  from public.game_members
  where game_id = target_game and user_id = auth.uid();

  if found then
    if member_row.removed_at is not null then
      raise exception 'removed_from_game';
    end if;
    return target_game; -- already a member
  end if;

  insert into public.game_members (game_id, user_id)
  values (target_game, auth.uid());

  return target_game;
end;
$$;

-- The owner (or an admin) removes a player. Their points are deleted.
create or replace function public.remove_player(target_game uuid, target_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_game_owner(target_game) or public.is_admin()) then
    raise exception 'not_allowed';
  end if;

  if exists (select 1 from public.games where id = target_game and created_by = target_user) then
    raise exception 'cannot_remove_owner';
  end if;

  update public.game_members
  set removed_at = now()
  where game_id = target_game and user_id = target_user and removed_at is null;

  if not found then
    raise exception 'not_member';
  end if;

  delete from public.completions
  where game_id = target_game and user_id = target_user;
end;
$$;

-- The owner (or an admin) lets a removed player back in.
create or replace function public.restore_player(target_game uuid, target_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_game_owner(target_game) or public.is_admin()) then
    raise exception 'not_allowed';
  end if;

  update public.game_members
  set removed_at = null
  where game_id = target_game and user_id = target_user;
end;
$$;

grant execute on function public.create_game(text) to authenticated;
grant execute on function public.join_game(text) to authenticated;
grant execute on function public.remove_player(uuid, uuid) to authenticated;
grant execute on function public.restore_player(uuid, uuid) to authenticated;


-- ---------------------------------------------------------
-- 6. Row Level Security – replace the old "everyone sees all" rules
-- ---------------------------------------------------------
drop policy if exists "Logged in users can read games" on public.games;
drop policy if exists "Admins can create games" on public.games;
drop policy if exists "Admins can update games" on public.games;
drop policy if exists "Admins can delete games" on public.games;
drop policy if exists "Logged in users can read challenges" on public.challenges;
drop policy if exists "Admins can create challenges" on public.challenges;
drop policy if exists "Admins can update challenges" on public.challenges;
drop policy if exists "Admins can delete challenges" on public.challenges;
drop policy if exists "Logged in users can read completions" on public.completions;
drop policy if exists "Users can complete challenges in active games" on public.completions;
drop policy if exists "Users can undo their own completions in active games" on public.completions;
drop policy if exists "Admins can delete any completion" on public.completions;

alter table public.game_members enable row level security;

-- GAMES (no insert policy: games are only created through create_game)
create policy "Members can read their games"
  on public.games for select
  to authenticated
  using (public.is_game_member(id) or created_by = auth.uid() or public.is_admin());

create policy "Owners can update their games"
  on public.games for update
  to authenticated
  using (public.is_game_owner(id) or public.is_admin())
  with check (public.is_game_owner(id) or public.is_admin());

create policy "Owners can delete their games"
  on public.games for delete
  to authenticated
  using (public.is_game_owner(id) or public.is_admin());

-- Only name and status may be changed from the app
-- (so nobody can change the code or take over a game).
revoke update on public.games from anon, authenticated;
grant update (name, status) on public.games to authenticated;

-- GAME MEMBERS (written only through the functions above)
create policy "Members can see who is in their games"
  on public.game_members for select
  to authenticated
  using (public.is_game_member(game_id) or public.is_admin());

-- CHALLENGES
create policy "Members can read challenges"
  on public.challenges for select
  to authenticated
  using (public.is_game_member(game_id) or public.is_game_owner(game_id) or public.is_admin());

create policy "Owners can create challenges"
  on public.challenges for insert
  to authenticated
  with check (public.is_game_owner(game_id) or public.is_admin());

create policy "Owners can update challenges"
  on public.challenges for update
  to authenticated
  using (public.is_game_owner(game_id) or public.is_admin())
  with check (public.is_game_owner(game_id) or public.is_admin());

create policy "Owners can delete challenges"
  on public.challenges for delete
  to authenticated
  using (public.is_game_owner(game_id) or public.is_admin());

-- COMPLETIONS
create policy "Members can read completions"
  on public.completions for select
  to authenticated
  using (public.is_game_member(game_id) or public.is_game_owner(game_id) or public.is_admin());

create policy "Members can complete challenges in active games"
  on public.completions for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.is_game_member(game_id)
    and exists (
      select 1
      from public.challenges ch
      join public.games g on g.id = ch.game_id
      where ch.id = challenge_id
        and ch.game_id = completions.game_id
        and g.status = 'active'
    )
  );

create policy "Members can undo their own completions in active games"
  on public.completions for delete
  to authenticated
  using (
    auth.uid() = user_id
    and public.is_game_member(game_id)
    and exists (
      select 1 from public.games g
      where g.id = game_id
        and g.status = 'active'
    )
  );

-- Used by "Resetta spel"
create policy "Owners can delete any completion in their games"
  on public.completions for delete
  to authenticated
  using (public.is_game_owner(game_id) or public.is_admin());

commit;
