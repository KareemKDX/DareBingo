-- =========================================================
-- Bingo / challenge app – database schema
-- Run this whole file in Supabase -> SQL Editor (new database).
-- Upgrading an existing database? Run migration_002_join_codes.sql instead.
-- =========================================================


-- ---------------------------------------------------------
-- 1. CODE GENERATOR (used as default for games.join_code)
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
-- 2. TABLES
-- ---------------------------------------------------------

-- One profile per user (created automatically at signup)
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique not null,
  is_admin boolean not null default false
);

-- A game (e.g. "Kryssningen 2026").
-- join_code is what you share so others can join.
-- created_by is the owner, who manages the game.
create table public.games (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active' check (status in ('active', 'finished')),
  join_code text not null unique default public.generate_join_code(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Who has joined which game.
-- removed_at is set when the owner removes a player. The row is
-- kept so the player can't just join again with the same code.
create table public.game_members (
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (game_id, user_id)
);

-- Challenge cards that belong to a game
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  text text not null,
  points int not null default 1 check (points >= 0),
  created_at timestamptz not null default now()
);

-- A user has completed a challenge
create table public.completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, challenge_id)
);

create index completions_game_id_idx on public.completions (game_id);
create index challenges_game_id_idx on public.challenges (game_id);
create index game_members_user_id_idx on public.game_members (user_id);


-- ---------------------------------------------------------
-- 3. HELPER FUNCTIONS AND TRIGGERS
-- "security definer" lets them read tables without hitting RLS loops.
-- ---------------------------------------------------------

-- Returns true if the logged in user is an admin.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select is_admin from public.profiles where id = auth.uid()),
    false
  );
$$;

-- Returns true if the logged in user is an (active) member of the game.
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

-- Returns true if the logged in user created the game.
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

-- Creates a profile automatically when a new user signs up.
-- The username comes from the signup metadata: { username: '...' }
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_username text;
begin
  new_username := trim(new.raw_user_meta_data ->> 'username');

  -- Fallback if no username was sent: use the part before @ in the email
  if new_username is null or new_username = '' then
    new_username := split_part(new.email, '@', 1);
  end if;

  insert into public.profiles (id, username)
  values (new.id, new_username);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Lets the signup page check if a username is free (even before login).
create or replace function public.username_available(wanted_username text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.profiles
    where lower(username) = lower(trim(wanted_username))
  );
$$;

grant execute on function public.username_available(text) to anon, authenticated;

-- Always use the server time for completions, so nobody can fake
-- an early time to win a tie.
create or replace function public.set_completion_time()
returns trigger
language plpgsql
as $$
begin
  new.created_at := now();
  return new;
end;
$$;

create trigger completions_set_time
  before insert on public.completions
  for each row execute function public.set_completion_time();


-- ---------------------------------------------------------
-- 4. GAME FUNCTIONS (called from the app with supabase.rpc)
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
-- 5. LEADERBOARD VIEW
-- Total points per player and game.
-- reached_at = when the player reached their current score
-- (used to break ties: earliest wins).
-- security_invoker = the view follows the RLS of the tables,
-- so you only see the leaderboard of games you are in.
-- ---------------------------------------------------------

create or replace view public.leaderboard
with (security_invoker = true)
as
select
  c.game_id,
  c.user_id,
  p.username,
  sum(ch.points)::int as total_points,
  max(c.created_at) as reached_at
from public.completions c
join public.challenges ch on ch.id = c.challenge_id
join public.profiles p on p.id = c.user_id
group by c.game_id, c.user_id, p.username;


-- ---------------------------------------------------------
-- 6. ROW LEVEL SECURITY
-- You only see games you are a member of (admins see everything).
-- The creator of a game manages it.
-- ---------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.game_members enable row level security;
alter table public.challenges enable row level security;
alter table public.completions enable row level security;

-- PROFILES: logged in users can read. Nobody can update via the API
-- (so nobody can make themselves admin). Make admins in the SQL Editor.
create policy "Logged in users can read profiles"
  on public.profiles for select
  to authenticated
  using (true);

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

-- Only your own completion, you must be a member, the challenge
-- must belong to the game, and the game must be active.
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


-- ---------------------------------------------------------
-- 7. REALTIME
-- completions: live leaderboard
-- games: players see live when a game is finished/reset
-- (Realtime follows RLS, so you only get events from your games.)
-- ---------------------------------------------------------

alter publication supabase_realtime add table public.completions;
alter publication supabase_realtime add table public.games;
