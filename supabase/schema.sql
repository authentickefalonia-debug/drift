-- Drift database schema for Supabase.
-- Paste this whole file into Supabase: SQL Editor > New query > Run.

-- 1. Profiles: one row per account. Only the Stripe webhook (service role)
--    or you in the dashboard can change is_premium / is_admin.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  is_premium boolean not null default false,
  is_admin boolean not null default false,
  stripe_customer_id text,
  stripe_payment_intent text,
  premium_since timestamptz,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "read own profile" on public.profiles
  for select to authenticated using (auth.uid() = id);
-- no insert/update/delete policies: users cannot make themselves premium.

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.is_premium() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_premium or p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;

-- 2. Stories. Full text is readable only if the story is free, the reader is
--    premium, the reader wrote it, or the reader is an admin.
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete set null default auth.uid(),
  author_name text not null default 'Anonymous' check (char_length(author_name) between 1 and 40),
  title text not null check (char_length(title) between 2 and 80),
  mood text not null check (mood in ('rain','sea','forest','night','home','travel','fable')),
  body text not null default '' check (char_length(body) <= 30000),
  audio_path text,
  is_free boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  check (char_length(body) >= 300 or audio_path is not null)
);
create index stories_created_idx on public.stories (created_at desc);
alter table public.stories enable row level security;

create policy "read stories" on public.stories for select using (
  (not hidden and (is_free or public.is_premium()))
  or user_id = auth.uid()
  or public.is_admin()
);
create policy "signed-in users add stories" on public.stories
  for insert to authenticated with check (user_id = auth.uid());
create policy "authors and admins edit" on public.stories
  for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy "authors and admins delete" on public.stories
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- Only admins may mark a story free or hidden, or change who wrote it.
create function public.guard_story() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- the SQL editor (no signed-in user), the service role and admins may set anything
  if auth.uid() is null or auth.role() = 'service_role' or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.is_free := false; new.hidden := false; new.user_id := auth.uid();
  else
    new.is_free := old.is_free; new.hidden := old.hidden; new.user_id := old.user_id;
  end if;
  return new;
end $$;
create trigger guard_story before insert or update on public.stories
  for each row execute function public.guard_story();

-- 3. Public catalogue: title, teaser and length of every visible story,
--    so locked stories can still be browsed. Runs with the owner's rights
--    on purpose (the Supabase linter will flag it; that is expected).
create view public.story_cards as
  select id, user_id, author_name, title, mood, is_free, created_at,
         audio_path is not null as has_audio,
         left(body, 220) as excerpt,
         coalesce(array_length(regexp_split_to_array(trim(body), '\s+'), 1), 0) as words
  from public.stories
  where not hidden;
grant select on public.story_cards to anon, authenticated;

-- 4. Audio uploads: private bucket, 50 MB per file, audio only.
--    Files live at <user id>/<file name>. A file can be played only by
--    someone who can read the story it belongs to.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audio', 'audio', false, 52428800,
        array['audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm']);

create policy "upload own audio" on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "play audio of readable stories" on storage.objects for select
  using (bucket_id = 'audio' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.stories s where s.audio_path = name)
  ));
create policy "delete own audio" on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
