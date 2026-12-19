-- Notera 002 (v2): yalnızca ekler/genişletir, veri silmez. Tekrar çalıştırmak güvenlidir. 001'den sonra çalıştırılır.
begin;

-- Sesli notlar için 'audio' türü.
alter table notlarim_items drop constraint if exists notlarim_items_kind_check;
alter table notlarim_items add constraint notlarim_items_kind_check
  check (kind in ('image','pdf','file','note','audio'));

-- PDF sayfa işaretleri ("Sayfa 14 – önemli soru").
create table if not exists notlarim_pdf_marks (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  item_id uuid not null references notlarim_items(id) on delete cascade,
  page integer not null check (page >= 1),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists notlarim_pdf_marks_item on notlarim_pdf_marks (user_id, item_id, page);

-- Konu ilerleme durumu: todo = Çalışılacak, review = Tekrar Edilecek, done = Tamam.
alter table notlarim_groups add column if not exists status text not null default 'todo';
alter table notlarim_groups drop constraint if exists notlarim_groups_status_check;
alter table notlarim_groups add constraint notlarim_groups_status_check check (status in ('todo','review','done'));

-- Vize/final tarihleri.
create table if not exists notlarim_exams (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  group_id uuid references notlarim_groups(id) on delete set null,
  title text not null,
  kind text not null default 'diger' check (kind in ('vize','final','diger')),
  exam_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists notlarim_exams_user on notlarim_exams (user_id, exam_at);

commit;
