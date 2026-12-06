-- =========================================================
-- Marque-page : base de données Supabase
-- À coller tel quel dans Supabase > SQL Editor > New query > Run
-- =========================================================

-- Profils (nom de partage + visibilité)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9-]{3,30}$'),
  display_name text,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

-- Livres (collection + envies)
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  isbn text,
  title text not null,
  authors text,
  cover_url text,
  kind text not null default 'livre' check (kind in ('manga', 'livre')),
  series text,
  volume int,
  status text not null default 'owned' check (status in ('owned', 'wish')),
  reading text not null default 'to_read' check (reading in ('to_read', 'reading', 'read')),
  current_page int not null default 0,
  page_count int,
  note text,
  last_read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists books_user_idx on public.books(user_id);

-- Infos par série (nombre de tomes parus)
create table if not exists public.series_meta (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  total_volumes int,
  primary key (user_id, name)
);

-- ---------- Sécurité : chacun ne modifie que ses données ----------
alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.series_meta enable row level security;

drop policy if exists "profil lu par soi" on public.profiles;
drop policy if exists "profil public lisible" on public.profiles;
drop policy if exists "profil cree par soi" on public.profiles;
drop policy if exists "profil modifie par soi" on public.profiles;
create policy "profil lu par soi" on public.profiles for select using (auth.uid() = id);
create policy "profil public lisible" on public.profiles for select using (is_public);
create policy "profil cree par soi" on public.profiles for insert with check (auth.uid() = id);
create policy "profil modifie par soi" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "livres du proprietaire" on public.books;
drop policy if exists "livres partages lisibles" on public.books;
create policy "livres du proprietaire" on public.books for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "livres partages lisibles" on public.books for select
  using (exists (select 1 from public.profiles p where p.id = books.user_id and p.is_public));

drop policy if exists "series du proprietaire" on public.series_meta;
drop policy if exists "series partagees lisibles" on public.series_meta;
create policy "series du proprietaire" on public.series_meta for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "series partagees lisibles" on public.series_meta for select
  using (exists (select 1 from public.profiles p where p.id = series_meta.user_id and p.is_public));

grant select on public.profiles, public.books, public.series_meta to anon;
grant select, insert, update, delete on public.profiles, public.books, public.series_meta to authenticated;

-- ---------- Profil créé automatiquement à l'inscription ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();
