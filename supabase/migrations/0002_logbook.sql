-- Slice 2: logbook posts, photos/videos, translations, comments, reactions.

-- ---------------------------------------------------------------------------
-- Posts. Written by crew, in any language. visibility 'crew' = private note.
-- ---------------------------------------------------------------------------
create table public.posts (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null default '',
  lang        text,                       -- detected source language (de/fr/en/…)
  geom        geography (point, 4326),    -- where it was written (last track point or photo GPS)
  visibility  text not null default 'all' check (visibility in ('all', 'crew')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index posts_created_at_idx on public.posts (created_at desc);

create table public.post_translations (
  post_id  uuid not null references public.posts (id) on delete cascade,
  locale   text not null check (locale in ('de', 'fr', 'en')),
  body     text not null,
  primary key (post_id, locale)
);

-- ---------------------------------------------------------------------------
-- Media in the private 'media' storage bucket. path = original file,
-- preview_path = smaller JPEG made on the phone before upload (photos only).
-- ---------------------------------------------------------------------------
create table public.media (
  id            uuid primary key default gen_random_uuid(),
  post_id       uuid not null references public.posts (id) on delete cascade,
  kind          text not null check (kind in ('photo', 'video')),
  path          text not null,
  preview_path  text,
  width         int,
  height        int,
  taken_at      timestamptz,
  geom          geography (point, 4326),
  sort          int not null default 0,
  created_at    timestamptz not null default now()
);
create index media_post_idx on public.media (post_id, sort);

-- ---------------------------------------------------------------------------
-- Followers interact: comments (any language, auto-translated) and reactions.
-- ---------------------------------------------------------------------------
create table public.comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (length(body) between 1 and 4000),
  lang        text,
  translations jsonb not null default '{}'::jsonb,  -- {"de": "...", "fr": "..."}
  created_at  timestamptz not null default now()
);
create index comments_post_idx on public.comments (post_id, created_at);

create table public.reactions (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  emoji      text not null check (emoji in ('❤️', '⛵', '👏', '😂', '😮')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, emoji)
);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
create function public.can_see_post(p_post uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts
    where id = p_post and (visibility = 'all' and public.is_member() or public.is_crew())
  );
$$;

alter table public.posts enable row level security;
create policy "read posts" on public.posts for select
  using ((visibility = 'all' and public.is_member()) or public.is_crew());
create policy "crew write posts" on public.posts for insert
  with check (public.is_crew() and author_id = auth.uid());
create policy "crew edit posts" on public.posts for update using (public.is_crew());
create policy "crew delete posts" on public.posts for delete using (public.is_crew());

alter table public.post_translations enable row level security;
create policy "read translations" on public.post_translations for select using (public.can_see_post(post_id));
-- written by the server with the secret key only

alter table public.media enable row level security;
create policy "read media" on public.media for select using (public.can_see_post(post_id));
create policy "crew add media" on public.media for insert with check (public.is_crew());
create policy "crew delete media" on public.media for delete using (public.is_crew());

alter table public.comments enable row level security;
create policy "read comments" on public.comments for select using (public.can_see_post(post_id));
create policy "members comment" on public.comments for insert
  with check (author_id = auth.uid() and public.can_see_post(post_id));
create policy "delete own comment or crew" on public.comments for delete
  using (author_id = auth.uid() or public.is_crew());

alter table public.reactions enable row level security;
create policy "read reactions" on public.reactions for select using (public.can_see_post(post_id));
create policy "react" on public.reactions for insert
  with check (user_id = auth.uid() and public.can_see_post(post_id));
create policy "unreact" on public.reactions for delete using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Storage: private bucket; crew upload, members read (via signed URLs).
-- Paths: <post_id>/<file>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 524288000)  -- 500 MB per file (short videos)
on conflict (id) do nothing;

-- Files of crew-only posts stay crew-only: the first path segment is the post id.
create function public.can_see_media_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.can_see_post(split_part(p_name, '/', 1)::uuid);
exception when invalid_text_representation then
  return public.is_crew();
end;
$$;

create policy "members read media files" on storage.objects for select
  using (bucket_id = 'media' and public.can_see_media_file(name));
create policy "crew upload media files" on storage.objects for insert
  with check (bucket_id = 'media' and public.is_crew());
create policy "crew delete media files" on storage.objects for delete
  using (bucket_id = 'media' and public.is_crew());

-- Latest unflagged track point, used to place a post on the map.
create function public.latest_position()
returns table (lat double precision, lon double precision, recorded_at timestamptz)
language sql stable as $$
  select st_y(geom::geometry), st_x(geom::geometry), recorded_at
  from public.positions where not flagged
  order by recorded_at desc limit 1;
$$;
grant execute on function public.latest_position() to authenticated;
