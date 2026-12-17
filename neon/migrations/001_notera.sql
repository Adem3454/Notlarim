-- Notera 001: yalnızca ekler/genişletir, veri silmez. Tekrar çalıştırmak güvenlidir.
begin;
create extension if not exists pg_trgm;

-- Türkçe harf duyarsız arama için sadeleştirme (API de sorguya bunu uygulayacak).
create or replace function notera_fold(t text) returns text
language sql immutable parallel safe as
$$ select lower(translate(coalesce(t,''), 'İIıŞşĞğÜüÖöÇç', 'iiissgguuoocc')) $$;

alter table notlarim_groups
  add column if not exists icon text,
  add column if not exists color text;

alter table notlarim_items
  add column if not exists body text,
  add column if not exists is_favorite boolean not null default false,
  add column if not exists mime_type text,
  add column if not exists source text not null default 'upload' check (source in ('upload','chat')),
  add column if not exists archived boolean not null default true,
  add column if not exists ocr_status text not null default 'none'
    check (ocr_status in ('none','pending','processing','done','failed')),
  add column if not exists ocr_error text,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists deleted_at timestamptz,
  add column if not exists client_id uuid;

alter table notlarim_items alter column path drop not null;
alter table notlarim_items drop constraint if exists notlarim_items_kind_check;
alter table notlarim_items add constraint notlarim_items_kind_check
  check (kind in ('image','pdf','file','note'));
alter table notlarim_items drop constraint if exists notlarim_items_content_check;
alter table notlarim_items add constraint notlarim_items_content_check
  check (case when kind = 'note' then body is not null else path is not null end);

alter table notlarim_items add column if not exists search_text text
  generated always as (notera_fold(title || ' ' || coalesce(body,'') || ' ' || coalesce(ocr_text,''))) stored;

create unique index if not exists notlarim_items_client on notlarim_items (user_id, client_id);
create index if not exists notlarim_items_recent on notlarim_items (user_id, created_at desc);
create index if not exists notlarim_items_search on notlarim_items using gin (search_text gin_trgm_ops);

-- Eski görseller OCR kuyruğuna alınır.
update notlarim_items set ocr_status = 'pending'
  where kind = 'image' and ocr_text is null and ocr_status = 'none';

create table if not exists notlarim_schedule (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  group_id uuid not null references notlarim_groups(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  starts time not null,
  ends time not null check (ends > starts),
  topic text
);
create table if not exists notlarim_study_plans (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  group_id uuid references notlarim_groups(id) on delete set null,
  title text not null,
  due_at timestamptz not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists notlarim_settings (
  user_id text primary key,
  auto_archive boolean not null default true,
  theme text not null default 'light' check (theme in ('light','dark','system')),
  updated_at timestamptz not null default now()
);
commit;
