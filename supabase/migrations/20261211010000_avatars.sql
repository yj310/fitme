-- 내 아바타 and 입어 보기 (2026-12-11). Images are made with the user's own AI key (Gemini or OpenAI) and kept in
-- the private "closet" bucket under the user's folder, like clothing photos.
--   kind 'avatar': a version of the user's avatar. 'source' says how it was made: from a photo, from body info
--                  only, or by editing an earlier version (parent_id) with a chat message (prompt).
--   kind 'tryon':  the current avatar wearing a saved outfit (outfit_id).
create table if not exists public.avatars (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  kind        text not null check (kind in ('avatar', 'tryon')),
  source      text not null check (source in ('photo', 'body', 'edit', 'tryon')),
  image_path  text not null check (char_length(image_path) <= 200),
  parent_id   uuid references public.avatars (id) on delete set null,
  outfit_id   uuid references public.outfits (id) on delete cascade,
  prompt      text check (prompt is null or char_length(prompt) <= 300),
  is_current  boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists avatars_user_idx on public.avatars (user_id, kind, created_at desc);
create unique index if not exists avatars_one_current on public.avatars (user_id) where is_current;

alter table public.avatars enable row level security;
drop policy if exists avatars_own on public.avatars;
create policy avatars_own on public.avatars
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.avatars from anon;
