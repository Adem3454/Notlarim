-- Neon Console > SQL Editor'de bir kez çalıştır.
-- Ders = en üst düzey grup (parent_id null). Gruplar istediğin kadar iç içe olabilir.
create table if not exists notlarim_owner (
  id int primary key default 1 check (id = 1),
  user_id text not null
);
create table if not exists notlarim_groups (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  parent_id uuid references notlarim_groups(id) on delete cascade,
  name text not null,
  created_at timestamptz default now()
);
create table if not exists notlarim_items (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  group_id uuid not null references notlarim_groups(id) on delete cascade,
  title text not null,
  kind text not null check (kind in ('image','pdf','file')),
  path text not null,
  size_bytes bigint,
  ocr_text text,
  created_at timestamptz default now()
);
create index if not exists notlarim_items_group on notlarim_items (group_id);
